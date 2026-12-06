"""Local speech-to-text worker for Vellum's voice input.

Runs inside its own venv (sherpa-onnx + numpy) and keeps SenseVoice-Small loaded, so each request costs only the
recognition itself (about 0.06 s for a 5 s clip on an M4). serve_vellum.py starts it once and talks to it over
stdin/stdout, one JSON object per line:

  -> {"wav": "/path/clip.wav"}
  <- {"ok": true, "text": "...", "lang": "zh", "ms": 61}

With a second argument (a Whisper large-v3-turbo MLX folder) it can also refine a finished piece:

  -> {"wav": "/path/clip.wav", "refine": {"lang": "zh", "prompt": "以下是普通话的句子，可能提到 Vellum、Copilot。"}}
  <- {"ok": true, "text": "...", "ms": 900}

SenseVoice is fast but has no word list, so English product names said inside Chinese come out wrong ("copi" for
Copilot). Whisper takes the board's own words as its prompt and gets them right, at about a second per piece, so it
only runs on finished pieces after a pause. It is loaded on its first use.

Audio never leaves the Mac.
"""
import json
import sys
import threading
import time
import wave
from pathlib import Path

import numpy as np
import sherpa_onnx


def load(model_dir: Path):
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(model_dir / "model.int8.onnx"),
        tokens=str(model_dir / "tokens.txt"),
        use_itn=True,          # punctuation and numbers written as digits
        num_threads=4,
        language="auto",
    )


def read_wav(path: str):
    with wave.open(path, "rb") as w:
        rate, ch, width = w.getframerate(), w.getnchannels(), w.getsampwidth()
        data = w.readframes(w.getnframes())
    if width != 2:
        raise ValueError("16-bit PCM WAV expected")
    a = np.frombuffer(data, dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        a = a.reshape(-1, ch).mean(axis=1)
    return a, rate


_whisper = None
_out = threading.Lock()  # the warm-up thread and the answers share stdout


_whisper_ready = threading.Event()


def warm(whisper_dir: Path):
    """Load Whisper in the background as soon as the worker starts (about 45 s the first time after install), so no
    piece ever waits for it; the server is told with an unasked {"warm": true} line and only then refines."""
    global _whisper
    try:
        import mlx_whisper  # Apple silicon only; the server installs it there
        mlx_whisper.transcribe(np.zeros(16000, dtype=np.float32), path_or_hf_repo=str(whisper_dir), language="en",
                               temperature=0.0, condition_on_previous_text=False, verbose=None)
        _whisper = mlx_whisper
        with _out:
            print(json.dumps({"warm": True}), flush=True)
    except Exception as e:
        with _out:
            print(json.dumps({"warm": False, "error": str(e)[:200]}), flush=True)
    finally:
        _whisper_ready.set()


def refine(wav: str, opts: dict, whisper_dir: Path):
    _whisper_ready.wait(120)
    if _whisper is None:
        raise RuntimeError("whisper did not load")
    samples, rate = read_wav(wav)  # samples, not the path: reading a path needs the ffmpeg command, often missing
    if rate != 16000:
        raise ValueError("16 kHz expected")
    lang = opts.get("lang") if opts.get("lang") in ("zh", "en", "ja", "ko", "yue") else None
    r = _whisper.transcribe(samples, path_or_hf_repo=str(whisper_dir), language="zh" if lang == "yue" else lang,
                            initial_prompt=(opts.get("prompt") or None), temperature=0.0,
                            condition_on_previous_text=False, no_speech_threshold=0.6, verbose=None)
    return "".join(seg.get("text", "") for seg in r.get("segments", [])).strip() or (r.get("text") or "").strip()


def main():
    model_dir = Path(sys.argv[1])
    whisper_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    rec = load(model_dir)
    print(json.dumps({"ok": True, "ready": True}), flush=True)
    if whisper_dir:
        threading.Thread(target=warm, args=(whisper_dir,), daemon=True).start()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            if req.get("refine") is not None:
                if not whisper_dir:
                    raise RuntimeError("refine not installed")
                t = time.perf_counter()
                text = refine(req["wav"], req["refine"], whisper_dir)
                with _out:
                    print(json.dumps({"ok": True, "text": text, "ms": round((time.perf_counter() - t) * 1000)}, ensure_ascii=False), flush=True)
                continue
            samples, rate = read_wav(req["wav"])
            t = time.perf_counter()
            stream = rec.create_stream()
            stream.accept_waveform(rate, samples)
            rec.decode_stream(stream)
            r = stream.result
            out = {"ok": True, "text": r.text.strip(), "lang": (getattr(r, "lang", "") or "").strip("<|>"),
                   "ms": round((time.perf_counter() - t) * 1000)}
        except Exception as e:  # one bad clip must not stop the worker
            out = {"ok": False, "error": str(e)[:200]}
        with _out:
            print(json.dumps(out, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
