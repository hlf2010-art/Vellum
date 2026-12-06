"""Local speech-to-text worker for Vellum's voice input.

Runs inside its own venv (sherpa-onnx + numpy) and keeps SenseVoice-Small loaded, so each request costs only the
recognition itself (about 0.06 s for a 5 s clip on an M4). serve_vellum.py starts it once and talks to it over
stdin/stdout, one JSON object per line:

  -> {"wav": "/path/clip.wav", "lang": "auto"|"zh"|"en"}
  <- {"ok": true, "text": "...", "lang": "zh", "ms": 61}

Audio never leaves the Mac.
"""
import json
import sys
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


def main():
    model_dir = Path(sys.argv[1])
    rec = load(model_dir)
    print(json.dumps({"ok": True, "ready": True}), flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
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
        print(json.dumps(out, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
