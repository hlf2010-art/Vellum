#!/usr/bin/env python3
"""Static and cutout HTTP server for the bundled Vellum app (macOS, and Windows through studio/windows-app)."""
import argparse
import atexit
import contextlib
import html as html_lib
import ipaddress
import json
import os
import re
import signal
import socket
import subprocess
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

APP_DIR = Path(__file__).resolve().parents[2]
CUTOUT = APP_DIR / "studio" / "cutout" / "foreground.swift"
cutout_slot = threading.Lock()

# Local model launcher: lets the page's Start button open the bundled local model service.
STUDIO_PORT = 59631
STUDIO_SCRIPT = Path(os.environ.get("VELLUM_STUDIO_SCRIPT") or (APP_DIR / "Start Local Model.command"))
studio_lock = threading.Lock()
studio_proc = None


def port_in_use(port: int) -> bool:
    with contextlib.suppress(OSError), socket.create_connection(("127.0.0.1", port), timeout=0.3):
        return True
    return False


def launch_studio() -> dict:
    """Start the local model once; never with arguments from the request."""
    global studio_proc
    if not STUDIO_SCRIPT.is_file():
        return {"ok": False, "error": "missing"}
    with studio_lock:
        if port_in_use(STUDIO_PORT) or (studio_proc and studio_proc.poll() is None):
            return {"ok": True, "started": False}
        studio_proc = subprocess.Popen(
            [sys.executable, str(STUDIO_SCRIPT), "--serve"],
            cwd=str(STUDIO_SCRIPT.parent),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env={**os.environ, "PYTHONUNBUFFERED": "1"},
        )
        return {"ok": True, "started": True}


def stop_launched_studio():
    proc = studio_proc
    if proc and proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            proc.kill()


# Local speech-to-text for voice input. SenseVoice-Small (int8, 239 MB) runs in voice_worker.py inside its own venv,
# so the app's Python needs nothing extra. It is set up the first time someone presses a mic (packages, then the model,
# verified by SHA-256), stays loaded while it is used and lets go of its memory after VOICE_IDLE_S. Audio never leaves
# the Mac: the page posts a 16 kHz WAV here and gets text back. Measured on a Mac mini M4: 0.06 s for a 5 s clip.
VOICE_DIR = Path(os.environ.get("VELLUM_VOICE_DIR") or (
    Path.home() / "Library" / "Caches" / "InfiniteCanvas" / "voice" if sys.platform == "darwin" else Path.home() / ".cache" / "vellum-voice"))
VOICE_WORKER = Path(os.environ.get("VELLUM_VOICE_WORKER") or Path(__file__).with_name("voice_worker.py"))
VOICE_REPO = "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17"
VOICE_HOSTS = tuple((os.environ.get("VELLUM_VOICE_HOSTS") or "https://huggingface.co https://hf-mirror.com").split())  # the mirror answers where the first one is slow or blocked
VOICE_FILES = {
    "model.int8.onnx": ("c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51", 239233841),
    "tokens.txt": ("f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc", 315894),
}
# Refinement: SenseVoice has no word list, so English names said inside Chinese come out wrong ("copi" for Copilot,
# "m版" for Mac 版). After a pause, Whisper large-v3-turbo (MLX, Apple silicon) re-hears the finished piece with the
# board's own words as its prompt, about a second each (Mars, 2026-12-06: "多等1秒，问题不大"). It is fetched in the
# background once SenseVoice works, so the first mic press never waits for it; until then pieces land unrefined.
REFINE_REPO = "mlx-community/whisper-large-v3-turbo"
REFINE_FILES = {
    "config.json": ("b34fc29e4e11e0a25e812775dd67f4dd16fc2c8eb43d28ae25ff7d660ecb6379", 268),
    "weights.safetensors": ("951ed3fc1203e6a62467abb2144a96ce7eafca8fa77e3704fdb8635ff3e7f8a6", 1613977612),
}
# what Whisper says over silence or music, never kept unless SenseVoice heard it too
REFINE_JUNK = ("谢谢大家", "谢谢观看", "感谢观看", "字幕", "订阅", "Thank you", "Thanks for watching", "Subscribe", "請不吝", "点赞")
T2S = dict(zip("為們個這說對會時來國學發樣還過現義認絕實麼沒當裡後問題這種與從裏將應該經開關係點擊體驗產品設計們價錢據數議網頁輸語聲錄稿線場區處買賣週",
               "为们个这说对会时来国学发样还过现义认绝实么没当里后问题这种与从里将应该经开关系点击体验产品设计们价钱据数议网页输语声录稿线场区处买卖周"))
_CJK = re.compile(r"[\u3400-\u9fff]")


def refine_units(text):
    """Chinese characters count one each, other words one each: "copi和的部分" and "Copilot和Critic的部分" are close."""
    return len(_CJK.findall(text)) + len(re.findall(r"[A-Za-z0-9]+", text))


def refine_pick(base, refined, lang=""):
    """Whisper's text when it is a better hearing of the same words; otherwise what SenseVoice heard."""
    refined = (refined or "").strip()
    if lang in ("zh", "yue"):
        refined = "".join(T2S.get(ch, ch) for ch in refined)
    if not refined:
        return base
    low_b, low_r = base.lower(), refined.lower()
    if any(j.lower() in low_r and j.lower() not in low_b for j in REFINE_JUNK):
        return base
    a, b = refine_units(base), refine_units(refined)
    if a and not (0.6 * a - 2 <= b <= 1.7 * a + 3):
        return base
    if lang in ("zh", "yue") and len(_CJK.findall(base)) >= 4 and len(_CJK.findall(refined)) < len(_CJK.findall(base)) * 0.5:
        return base  # it answered in another language
    if lang in ("zh", "yue"):
        return refine_merge(base, refine_fullwidth(refined))
    return refined


def refine_fullwidth(text):
    """Whisper writes Chinese with half-width , ? ! : ; — written the Chinese way when they follow a Chinese character."""
    text = re.sub(r"(?<!\d)\s*,\s*|\s*,\s*(?!\d)", "，", text)  # 1,000 keeps its comma
    for a, b in (("?", "？"), ("!", "！"), (";", "；")):
        text = re.sub(r"\s*" + re.escape(a) + r"\s*", b, text)
    text = re.sub(r"(?<=[\u3400-\u9fff])\s*:\s*", "：", text)
    return re.sub(r"(?<=[\u3400-\u9fffA-Za-z])\.(?=\s*[\u3400-\u9fff]|\s*$)", "。", text).strip()


def refine_merge(base, refined):
    """In Chinese, keep what SenseVoice heard and take from Whisper only the English words and numbers it heard
    better ("copi和的" → "Copilot和Critic的", "m版" → "Mac版"). Whisper adds words that were never said when a piece
    is cut mid-word, and changes Chinese it heard less well ("上线" → "上显"): those changes are left out."""
    import difflib
    tok = lambda t: re.findall(r"[A-Za-z0-9][A-Za-z0-9.+'-]*|\s+|.", t)  # an English word is one piece, not letters
    ta, tb = tok(base), tok(refined)
    latin = re.compile(r"[A-Za-z0-9]")
    out = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, ta, tb, autojunk=False).get_opcodes():
        a, b = "".join(ta[i1:i2]), "".join(tb[j1:j2])
        if op == "equal":
            out.append(a)
            continue
        took = bool(latin.search(b)) and len(_CJK.findall(a)) <= 3 and len(_CJK.findall(b)) <= len(_CJK.findall(a)) + 1 \
            and not re.search(r"[，。？！、；：,.?!;:]", a + b.replace(".", "", b.count(".") if re.search(r"[A-Za-z]\.[A-Za-z]", b) else 0))
        if op == "replace" and re.fullmatch(r"\s*[a-z]{1,4}\s*", a) and re.fullmatch(r"[\u3400-\u9fff]{1,2}", b.strip()):
            took = True  # a Chinese word SenseVoice heard as English ("的" as "the")
        if op == "insert" and not re.fullmatch(r"\s*[A-Za-z][A-Za-z0-9.+'-]+\s*", b):
            took = False  # only a whole name SenseVoice dropped may be added, never words or a stray letter
        out.append(b if took else a)
    merged = "".join(out)
    # a word taken from Whisper keeps its own spacing; Chinese around it needs none
    return re.sub(r"(?<=[\u3400-\u9fff])\s+(?=[A-Za-z0-9])|(?<=[A-Za-z0-9])\s+(?=[\u3400-\u9fff])", "", merged).strip()


def refine_prompt(lang, terms):
    words = [t for t in dict.fromkeys(re.findall(r"[A-Za-z][A-Za-z0-9.+-]{1,30}", " ".join(terms)))][:40]
    if lang in ("zh", "yue"):
        return "以下是普通话的句子。" + ("可能提到 " + "、".join(words) + "。" if words else "")
    return ("This may mention " + ", ".join(words) + ".") if words else ""


VOICE_MAX_BYTES = 4_000_000   # about two minutes of 16 kHz mono
VOICE_IDLE_S = 600


class VoiceEngine:
    def __init__(self):
        self.lock = threading.Lock()        # one recognition at a time
        self.state_lock = threading.Lock()
        self.state, self.stage, self.progress, self.error = "missing", "", 0.0, ""
        self.proc, self.lines, self.last_used = None, None, 0.0
        self.setup_thread = None
        self.refine_state, self.refine_progress = ("missing" if self.refine_supported() else "unsupported"), 0.0

    @property
    def model_dir(self):
        return VOICE_DIR / "sensevoice-int8"

    @property
    def refine_dir(self):
        return VOICE_DIR / "whisper-turbo"

    @staticmethod
    def refine_supported():
        if os.environ.get("VELLUM_VOICE_REFINE"):
            return os.environ["VELLUM_VOICE_REFINE"] == "1"
        import platform
        return sys.platform == "darwin" and platform.machine() == "arm64"

    def refine_ok(self):
        return self.refine_supported() and (self.refine_dir / ".vellum-ok").is_file() and \
            all((self.refine_dir / n).is_file() and (self.refine_dir / n).stat().st_size == size for n, (_, size) in REFINE_FILES.items())

    def python(self):
        if os.environ.get("VELLUM_VOICE_PYTHON"):
            return Path(os.environ["VELLUM_VOICE_PYTHON"])
        venv = VOICE_DIR / "venv"
        return venv / ("Scripts/python.exe" if os.name == "nt" else "bin/python")

    def packages_ok(self):
        return bool(os.environ.get("VELLUM_VOICE_PYTHON")) or (VOICE_DIR / "venv" / ".vellum-ok").is_file() and self.python().is_file()

    def model_ok(self):
        return all((self.model_dir / name).is_file() and (self.model_dir / name).stat().st_size == size for name, (_, size) in VOICE_FILES.items())

    def status(self):
        with self.state_lock:
            if self.state == "missing" and self.packages_ok() and self.model_ok():
                self.state = "installed"
            if self.refine_state == "missing" and self.refine_ok():
                self.refine_state = "installed"
            refine = "ready" if self.refine_state == "installed" and self.state == "ready" and self.worker_refines and self.worker_warm else \
                "installed" if self.refine_state == "installed" else self.refine_state
            return {"available": VOICE_WORKER.is_file(), "state": self.state, "stage": self.stage,
                    "progress": round(self.progress, 3), "error": self.error, "refine": refine, "refineProgress": round(self.refine_progress, 3)}

    worker_refines = False

    @property
    def worker_warm(self):
        proc = self.proc
        return bool(proc and proc.poll() is None and getattr(proc, "warm", False))

    def prepare(self):
        """Install what is missing and load the model, in the background. Safe to call on every mic press."""
        with self.state_lock:
            if self.state in ("ready", "preparing") or not VOICE_WORKER.is_file():
                return
            self.state, self.error = "preparing", ""
            self.setup_thread = threading.Thread(target=self._setup, daemon=True)
            self.setup_thread.start()

    def _set(self, stage, progress=0.0):
        with self.state_lock:
            self.stage, self.progress = stage, progress

    def _setup(self):
        try:
            if not self.packages_ok():
                self._set("packages")
                self._install_packages()
            if not self.model_ok():
                self._set("model")
                self._download_model()
            self._set("loading")
            self._start_worker()
            with self.state_lock:
                self.state, self.stage, self.progress = "ready", "", 1.0
        except Exception as exc:  # shown to the person as one plain line by the page
            with self.state_lock:
                self.state, self.error = "error", (str(exc) or exc.__class__.__name__)[:200]
            return
        with self.state_lock:
            if self.refine_state in ("missing", "error") and self.refine_ok():
                self.refine_state = "installed"
            go = self.refine_state in ("missing", "error")
            if go:
                self.refine_state = "preparing"
        if go:
            threading.Thread(target=self._setup_refine, daemon=True).start()

    def _setup_refine(self):
        """Fetch Whisper in the background, then restart the worker with it between two pieces."""
        try:
            if not self.refine_ok():
                if not os.environ.get("VELLUM_VOICE_PYTHON"):
                    # without torch (635 MB): only mlx-whisper's model conversion script uses it
                    pip = [str(self.python()), "-m", "pip", "install", "--disable-pip-version-check", "-q"]
                    for args in (["--no-deps", "mlx-whisper==0.4.3"], ["mlx>=0.11", "numba", "numpy", "tqdm", "more-itertools", "tiktoken", "huggingface_hub", "scipy"]):
                        r = subprocess.run(pip + args, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=1200)
                        if r.returncode:
                            raise RuntimeError("package install failed")

                def progress(stage, frac):
                    with self.state_lock:
                        self.refine_progress = frac
                self._fetch(REFINE_REPO, REFINE_FILES, self.refine_dir, progress, "refine")
                (self.refine_dir / ".vellum-ok").write_text("mlx-whisper\n")
            with self.state_lock:
                self.refine_state, self.refine_progress = "installed", 1.0
            with self.lock:
                if self.proc and self.proc.poll() is None and not self.worker_refines:
                    self._start_worker()
        except Exception:
            with self.state_lock:
                self.refine_state = "error"  # dictation keeps working unrefined; tried again on the next setup

    def _install_packages(self):
        venv = VOICE_DIR / "venv"
        base = next((p for p in ("/opt/homebrew/bin/python3", "/usr/local/bin/python3") if sys.platform == "darwin" and Path(p).is_file()), sys.executable)
        VOICE_DIR.mkdir(parents=True, exist_ok=True)
        if not self.python().is_file():
            subprocess.run([base, "-m", "venv", str(venv)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)
        pip = [str(self.python()), "-m", "pip", "install", "--disable-pip-version-check", "-q"]
        r = subprocess.run(pip + ["sherpa-onnx>=1.10", "numpy"], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=900)
        if r.returncode:
            tail = (r.stderr.decode("utf-8", "replace").strip().splitlines() or [""])[-1]
            raise RuntimeError(("package install failed: " + tail)[:200])
        (venv / ".vellum-ok").write_text("sherpa-onnx numpy\n")

    def _download_model(self):
        self._fetch(VOICE_REPO, VOICE_FILES, self.model_dir, self._set, "model")

    def _fetch(self, repo, files, folder, progress, stage):
        import hashlib
        folder.mkdir(parents=True, exist_ok=True)
        total = sum(size for _, size in files.values())
        done = sum(size for name, (_, size) in files.items() if (folder / name).is_file() and (folder / name).stat().st_size == size)
        for name, (sha, size) in files.items():
            dest = folder / name
            if dest.is_file() and dest.stat().st_size == size:
                continue
            last = None
            for host in VOICE_HOSTS:
                part = dest.with_name(name + ".part")
                try:
                    h, got = hashlib.sha256(), 0
                    req = Request(f"{host}/{repo}/resolve/main/{name}", headers={"User-Agent": "Vellum"})
                    with urlopen(req, timeout=30) as r, open(part, "wb") as f:
                        while True:
                            chunk = r.read(1 << 20)
                            if not chunk:
                                break
                            f.write(chunk)
                            h.update(chunk)
                            got += len(chunk)
                            progress(stage, (done + got) / total)
                    if got != size or h.hexdigest() != sha:
                        raise RuntimeError("model download did not verify")
                    part.replace(dest)  # a half-downloaded model never has a real name
                    done += size
                    last = None
                    break
                except Exception as exc:
                    last = exc
                    with contextlib.suppress(OSError):
                        part.unlink()
            if last:
                raise RuntimeError(f"model download failed: {last}")

    def _start_worker(self):
        import queue
        self._stop_worker()
        refines = self.refine_ok()
        proc = subprocess.Popen([str(self.python()), str(VOICE_WORKER), str(self.model_dir)] + ([str(self.refine_dir)] if refines else []), stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", bufsize=1)
        lines = queue.Queue()

        proc.warm = False

        def pump():
            for line in proc.stdout:
                if line.startswith('{"warm"'):  # Whisper finished loading in the worker's background
                    with contextlib.suppress(ValueError):
                        proc.warm = bool(json.loads(line).get("warm"))
                    continue
                lines.put(line)
            lines.put(None)
        threading.Thread(target=pump, daemon=True).start()
        try:
            first = lines.get(timeout=90)
        except queue.Empty:
            first = None
        if not first or not json.loads(first).get("ready"):
            proc.kill()
            raise RuntimeError("speech model did not load")
        self.proc, self.lines, self.last_used, self.worker_refines = proc, lines, time.monotonic(), refines
        threading.Thread(target=self._idle_watch, args=(proc,), daemon=True).start()

    def _idle_watch(self, proc):
        while proc.poll() is None and self.proc is proc:
            time.sleep(15)
            if time.monotonic() - self.last_used > VOICE_IDLE_S and self.lock.acquire(False):
                try:
                    if self.proc is proc:
                        self._stop_worker()
                        with self.state_lock:
                            self.state = "installed"
                finally:
                    self.lock.release()
                return

    def _stop_worker(self):
        proc, self.proc = self.proc, None
        if proc and proc.poll() is None:
            with contextlib.suppress(OSError):
                proc.stdin.close()
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                proc.kill()

    def refine(self, wav: bytes, base: str, lang: str, terms):
        """Whisper's hearing of a finished piece, kept only when it is the same words heard better."""
        if not (self.worker_refines and self.worker_warm):
            return 409, {"ok": False, "error": "refine_not_ready"}
        if _CJK.search(base):
            lang = "zh"  # a piece that starts in English but has Chinese in it is Chinese with English names
        code, out = self.transcribe(wav, {"refine": {"lang": lang, "prompt": refine_prompt(lang, terms)}}, timeout=60)
        if code != 200:
            return 200, {"ok": True, "text": base, "refined": False, "error": out.get("error", "")}
        text = refine_pick(base, out.get("text", ""), lang)
        return 200, {"ok": True, "text": text, "refined": text != base, "heard": out.get("text", ""), "ms": out.get("ms")}

    def transcribe(self, wav: bytes, extra=None, timeout=30):
        import queue
        import tempfile
        if self.state != "ready" or not self.proc or self.proc.poll() is not None:
            with self.state_lock:
                if self.state == "ready":
                    self.state = "installed"
            self.prepare()
            return 503, {"ok": False, **self.status()}
        with self.lock:
            fd, path = tempfile.mkstemp(suffix=".wav", prefix="vellum-voice-")
            try:
                with os.fdopen(fd, "wb") as f:
                    f.write(wav)
                self.last_used = time.monotonic()
                self.proc.stdin.write(json.dumps({"wav": path, **(extra or {})}, ensure_ascii=False) + "\n")
                self.proc.stdin.flush()
                line = self.lines.get(timeout=timeout)
                if line is None:
                    raise RuntimeError("worker stopped")
                out = json.loads(line)
                return (200 if out.get("ok") else 422), out
            except (OSError, ValueError, RuntimeError, queue.Empty):
                self._stop_worker()
                with self.state_lock:
                    self.state = "installed"
                return 503, {"ok": False, "error": "recognition_failed"}
            finally:
                self.last_used = time.monotonic()
                with contextlib.suppress(OSError):
                    os.unlink(path)


voice = VoiceEngine()


# Automatic board backups. Vellum keeps a board in the browser's (or the app's) own storage, and clearing site data
# or moving between the browser and the Mac app loses it. The page posts a full .vellum.json bundle here (the same
# file Export Board downloads, so Import Board restores it) and the server keeps a thinned history of them in a plain
# folder that is easy to find. It is in the home folder, not Documents, so macOS does not ask for permission.
BACKUP_MAX_BYTES = 250_000_000
BACKUP_RECENT = 10        # always keep the newest few
BACKUP_DAILY_DAYS = 30    # and the last backup of each day for this long
BACKUP_STAMP = re.compile(r"^(\d{4})-(\d{2})-(\d{2})_(\d{6})\.vellum\.json$")


def backup_root():
    return Path(os.environ.get("VELLUM_BACKUP_DIR") or (Path.home() / "Vellum Backups"))


def backup_slug(title):
    slug = re.sub(r"[^\w\-]+", "-", str(title or ""), flags=re.UNICODE).strip("-_")[:40]
    return slug or "board"


def prune_backups(folder, now=None):
    """Keep the newest BACKUP_RECENT files, plus the last file of each day for BACKUP_DAILY_DAYS days. Returns how many were removed."""
    now = now or time.localtime()
    today = time.mktime(now) // 86400
    files = sorted((f for f in folder.iterdir() if BACKUP_STAMP.match(f.name)), key=lambda f: f.name, reverse=True)
    keep = set(files[:BACKUP_RECENT])
    seen_days = set()
    for f in files:  # newest first, so the first one seen for a day is that day's last backup
        m = BACKUP_STAMP.match(f.name)
        day = m.group(1) + m.group(2) + m.group(3)
        if day in seen_days:
            continue
        seen_days.add(day)
        try:
            age = today - time.mktime(time.strptime(day, "%Y%m%d")) // 86400
        except ValueError:
            continue
        if age <= BACKUP_DAILY_DAYS:
            keep.add(f)
    removed = 0
    for f in files:
        if f not in keep:
            with contextlib.suppress(OSError):
                f.unlink()
                removed += 1
    return removed


def save_backup(board_id, title, body, now=None):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", board_id or ""):
        return {"ok": False, "error": "bad_board"}
    if not body.lstrip().startswith(b"{") or b'"vellum-board.v1"' not in body[:400]:
        return {"ok": False, "error": "not_a_board"}
    folder = backup_root() / f"{backup_slug(title)}-{board_id}"
    try:
        folder.mkdir(parents=True, exist_ok=True)
        name = time.strftime("%Y-%m-%d_%H%M%S", now or time.localtime()) + ".vellum.json"
        tmp = folder / (name + ".part")
        tmp.write_bytes(body)
        tmp.replace(folder / name)  # a half-written backup never has a real name
        removed = prune_backups(folder, now)
        home = str(Path.home())
        shown = str(folder).replace(home, "~", 1) if str(folder).startswith(home + os.sep) else str(folder)
        return {"ok": True, "file": name, "dir": str(folder), "display": shown, "kept": sum(1 for f in folder.iterdir() if BACKUP_STAMP.match(f.name)), "removed": removed}
    except OSError:
        return {"ok": False, "error": "write_failed"}


class VellumHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP_DIR), **kwargs)

    def cutout_allowed(self):
        origin = self.headers.get("Origin", "")
        host = self.headers.get("Host", "").split(":")[0]
        return host in ("127.0.0.1", "localhost") and (
            origin == ""  # never "null": any website's sandboxed iframe sends it
            or (urlsplit(origin).scheme in ("http", "https") and urlsplit(origin).hostname in ("localhost", "127.0.0.1"))
        )

    def same_origin(self):
        origin = self.headers.get("Origin", "")
        host = self.headers.get("Host", "")
        return bool(origin) and urlsplit(origin).netloc == host and host.split(":")[0] in ("127.0.0.1", "localhost")

    def send_json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if self.path != "/cutout" or not self.cutout_allowed():
            return self.send_error(403)
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        if self.path == "/launch/studio-ai":
            # Custom header + exact same origin: other sites can't trigger this (their preflight is refused).
            if not self.same_origin() or self.headers.get("X-Studio-Client") != "canvas":
                return self.send_error(403)
            try:
                return self.send_json(200, launch_studio())
            except OSError:
                return self.send_json(503, {"ok": False, "error": "spawn_failed"})
        if self.path in ("/voice/prepare", "/voice/transcribe", "/voice/refine"):
            # Only this page may use the microphone service (custom header + exact same origin).
            if not self.same_origin() or self.headers.get("X-Studio-Client") != "canvas":
                return self.send_error(403)
            if self.path == "/voice/prepare":
                voice.prepare()
                return self.send_json(200, {"ok": True, **voice.status()})
            try:
                size = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                size = 0
            if not 44 < size <= VOICE_MAX_BYTES:
                return self.send_json(413 if size > VOICE_MAX_BYTES else 400, {"ok": False, "error": "bad_audio"})
            body = self.rfile.read(size)
            if body[:4] != b"RIFF" or body[8:12] != b"WAVE":
                return self.send_json(400, {"ok": False, "error": "bad_audio"})
            if self.path == "/voice/refine":
                hdr = lambda k: unquote(self.headers.get(k, ""))[:2000]
                code, out = voice.refine(body, hdr("X-Voice-Base"), hdr("X-Voice-Lang")[:8], hdr("X-Voice-Terms").split(","))
            else:
                code, out = voice.transcribe(body)
            return self.send_json(code, out)
        if self.path == "/backup/board":
            # Only this page may write here (custom header + exact same origin), and only into the backup folder.
            if not self.same_origin() or self.headers.get("X-Studio-Client") != "canvas":
                return self.send_error(403)
            try:
                size = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self.send_json(400, {"ok": False, "error": "bad_request"})
            if not 0 < size <= BACKUP_MAX_BYTES:
                return self.send_json(413 if size > 0 else 400, {"ok": False, "error": "too_large" if size > 0 else "bad_request"})
            body = self.rfile.read(size)
            return self.send_json(200, save_backup(self.headers.get("X-Vellum-Board", ""), unquote(self.headers.get("X-Vellum-Title", "")), body))
        if self.path == "/notion/database":
            # The page's Notion token is posted here, so only this page may call it (custom header + same origin).
            if not self.same_origin() or self.headers.get("X-Studio-Client") != "canvas":
                return self.send_error(403)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 16_000:
                    raise ValueError
                body = json.loads(self.rfile.read(size))
                if not isinstance(body, dict):
                    raise ValueError
            except (ValueError, json.JSONDecodeError):
                return self.send_json(400, {"ok": False, "error": "bad_request"})
            return self.send_json(200, notion_database(str(body.get("ref") or ""), str(body.get("token") or "")))
        if self.path != "/cutout" or not self.cutout_allowed() or self.headers.get("X-Studio-Client") != "canvas":
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.send_error(400)
        if not 0 < size <= 48_000_000:
            return self.send_error(413)
        if not CUTOUT.is_file() or sys.platform != "darwin":  # cutout uses Apple's Vision framework
            return self.send_error(404)
        if not cutout_slot.acquire(False):
            return self.send_error(429)
        try:
            result = subprocess.run(
                ["/usr/bin/swift", str(CUTOUT)],
                input=self.rfile.read(size),
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                timeout=90,
            )
            if result.returncode or not result.stdout.startswith(b"\x89PNG"):
                return self.send_error(422)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(result.stdout)))
            self.end_headers()
            self.wfile.write(result.stdout)
        except (OSError, subprocess.TimeoutExpired):
            self.send_error(503)
        finally:
            cutout_slot.release()

    def do_GET(self):
        parsed = urlsplit(self.path)
        req_path = unquote(parsed.path)
        if req_path in ("/", "/index.html"):
            self.path = "/Vellum-Lumen.html"
        elif req_path == "/app-health":
            body = b'{"ok":true}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        elif req_path == "/launch/studio-ai":
            return self.send_json(200, {"available": STUDIO_SCRIPT.is_file()})
        elif req_path == "/voice/status":
            return self.send_json(200, voice.status())
        elif req_path == "/fetch-data":
            # Raw CSV/TSV/JSON for the page's "table from an address" (sites that block cross-origin reads).
            if not self.cutout_allowed():
                return self.send_error(403)
            qs = parse_qs(parsed.query)
            return self.send_json(200, fetch_data((qs.get("url") or [""])[0].strip()))
        elif req_path == "/fetch-link":
            if not self.cutout_allowed():
                return self.send_error(403)
            qs = parse_qs(parsed.query)
            raw_url = (qs.get("url") or [""])[0].strip()
            payload = json.dumps(fetch_link_summary(raw_url), ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        super().do_GET()

    def end_headers(self):
        if self.path == "/cutout" and self.cutout_allowed():
            self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "http://127.0.0.1")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Studio-Client")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format, *args):
        pass


def _is_public_host(host: str) -> bool:
    if not host or host.lower() in ("localhost", "ip6-localhost"):
        return False
    try:
        infos = socket.getaddrinfo(host, None)
        for info in infos:
            ip = ipaddress.ip_address(info[4][0].split("%")[0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                return False
        return bool(infos)
    except OSError:
        return False


DATA_MAX_BYTES = 8_000_000


class _PublicRedirects(HTTPRedirectHandler):
    """Follow redirects only to public hosts, so a public address can't bounce the fetch into the local network."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if target.scheme.lower() not in ("http", "https") or not target.hostname or not _is_public_host(target.hostname):
            raise ValueError("redirect_to_private_url")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_data(raw_url: str) -> dict:
    try:
        u = urlsplit(raw_url)
        if u.scheme.lower() not in ("http", "https") or not u.hostname or not _is_public_host(u.hostname):
            return {"ok": False, "error": "invalid_or_private_url"}
        req = Request(raw_url, headers={"User-Agent": "Vellum/1.0 (+table import)", "Accept": "text/csv,text/tab-separated-values,application/json,text/plain;q=0.9,*/*;q=0.5"})
        with build_opener(_PublicRedirects()).open(req, timeout=12) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "html" in ctype:
                return {"ok": False, "error": "web_page_not_data"}
            raw = resp.read(DATA_MAX_BYTES + 1)
        if len(raw) > DATA_MAX_BYTES:
            return {"ok": False, "error": "too_large"}
        charset = re.search(r"charset=([\w-]+)", ctype)
        text = raw.decode(charset.group(1) if charset else "utf-8", errors="replace")
        return {"ok": True, "text": text, "type": ctype}
    except ValueError as exc:
        return {"ok": False, "error": str(exc)[:80] or "invalid"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:120]}


# Notion database -> table rows, through Notion's REST API with the integration token saved in MCP Sources.
NOTION_API = os.environ.get("VELLUM_NOTION_API", "https://api.notion.com").rstrip("/")
NOTION_MAX_ROWS = 500


def notion_db_id(ref: str):
    """Database id from an id or a notion.so link (the id is in the path; ?v= is the view, not the database)."""
    ref = (ref or "").strip()
    path = urlsplit(ref).path if "://" in ref else re.split(r"[?#]", ref)[0]  # the ?v= view id is never the database
    hits = re.findall(r"[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}", path, re.I)
    if not hits:
        return None
    h = hits[-1].replace("-", "").lower()
    return f"{h[:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:]}"


def _notion_call(path, token, body=None):
    req = Request(f"{NOTION_API}/v1/{path}", data=json.dumps(body).encode() if body is not None else None,
                  method="POST" if body is not None else "GET",
                  headers={"Authorization": f"Bearer {token}", "Notion-Version": "2022-06-28",
                           "Content-Type": "application/json", "User-Agent": "Vellum/1.0 (+table import)"})
    try:
        with build_opener(_NoRedirects()).open(req, timeout=15) as resp:  # never forward the token elsewhere
            return json.loads(resp.read(DATA_MAX_BYTES))
    except HTTPError as err:
        try:
            info = json.loads(err.read(4000) or b"{}")
        except ValueError:
            info = {}
        code, msg = info.get("code", ""), str(info.get("message", ""))
        if err.code == 401:
            raise ValueError("bad_token")
        if err.code in (403, 404) or code in ("object_not_found", "restricted_resource"):
            raise ValueError("not_shared")
        if "is a page" in msg:
            raise ValueError("is_page")
        if err.code == 429:
            raise ValueError("rate_limited")
        raise ValueError(msg[:120] or f"HTTP {err.code}")


class _NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("unexpected_redirect")


def _rt(items):
    return "".join(x.get("plain_text", "") for x in (items or []) if isinstance(x, dict))


def _ndate(v):
    def one(x):
        x = str(x or "")
        return x[:10] + (" " + x[11:16] if len(x) > 10 and x[11:16] != "00:00" else "")
    if isinstance(v, str):
        return one(v)
    if not isinstance(v, dict) or not v.get("start"):
        return ""
    return one(v["start"]) + (" → " + one(v["end"]) if v.get("end") else "")


def _nnum(n):
    if n is None:
        return ""
    return str(int(n)) if isinstance(n, float) and n.is_integer() else str(n)


CURRENCY = {"dollar": "$", "euro": "€", "pound": "£", "yen": "¥", "yuan": "¥", "won": "₩", "rupee": "₹", "franc": "CHF ",
            "canadian_dollar": "CA$", "australian_dollar": "A$", "hong_kong_dollar": "HK$", "singapore_dollar": "S$"}


def _nfmt(n, fmt):
    """A number the way Notion shows it, so percent and currency columns are recognised as such."""
    if n is None:
        return ""
    if fmt == "percent":
        return _nnum(round(n * 100, 6)) + "%"
    if fmt == "number_with_commas":
        return f"{n:,}".rstrip("0").rstrip(".") if isinstance(n, float) else f"{n:,}"
    sym = CURRENCY.get(fmt or "")
    if sym:
        return ("-" if n < 0 else "") + sym + f"{abs(n):,.2f}".removesuffix(".00")
    return _nnum(n)


def notion_cell(p, fmt=None) -> str:
    """One property value as the text a person would read in Notion."""
    if not isinstance(p, dict):
        return ""
    t = p.get("type")
    v = p.get(t)
    if t in ("title", "rich_text"):
        return _rt(v)
    if t == "number":
        return _nfmt(v, fmt)
    if t in ("select", "status"):
        return (v or {}).get("name", "")
    if t == "multi_select":
        return ", ".join(o.get("name", "") for o in v or [])
    if t == "date":
        return _ndate(v)
    if t in ("created_time", "last_edited_time"):
        return _ndate(v)
    if t == "checkbox":
        return "Yes" if v else "No"
    if t in ("people",):
        return ", ".join(x.get("name", "") for x in v or [] if x.get("name"))
    if t in ("created_by", "last_edited_by"):
        return (v or {}).get("name", "")
    if t in ("url", "email", "phone_number"):
        return v or ""
    if t == "files":
        return ", ".join(f.get("name", "") for f in v or [])
    if t == "relation":
        return str(len(v)) if v else ""
    if t == "unique_id":
        return f"{(v or {}).get('prefix') + '-' if (v or {}).get('prefix') else ''}{(v or {}).get('number', '')}"
    if t == "formula":
        ft = (v or {}).get("type")
        fv = (v or {}).get(ft)
        return ("Yes" if fv else "No") if ft == "boolean" else _ndate(fv) if ft == "date" else _nnum(fv) if ft == "number" else str(fv or "")
    if t == "rollup":
        rt = (v or {}).get("type")
        if rt == "number":
            return _nnum(v.get("number"))
        if rt == "date":
            return _ndate(v.get("date"))
        if rt == "array":
            return ", ".join(x for x in (notion_cell(i) for i in v.get("array") or []) if x)
    return ""


def notion_database(ref: str, token: str) -> dict:
    db = notion_db_id(ref)
    if not db:
        return {"ok": False, "error": "no_id"}
    if not token.strip():
        return {"ok": False, "error": "no_token"}
    try:
        meta = _notion_call(f"databases/{db}", token.strip())
        props = meta.get("properties") or {}
        # Title column first. Notion's API doesn't give the view's column order, so the rest keep the API's order.
        names = sorted(props, key=lambda k: props[k].get("type") != "title")
        fmts = [((props[n].get("number") or {}).get("format") if props[n].get("type") == "number" else None) for n in names]
        rows, cursor, more = [], None, False
        started = time.monotonic()
        while len(rows) < NOTION_MAX_ROWS:
            if time.monotonic() - started > 30:  # stay well inside the page's wait; show what arrived
                more = True
                break
            page = _notion_call(f"databases/{db}/query", token.strip(),
                                {"page_size": 100, **({"start_cursor": cursor} if cursor else {})})
            for r in page.get("results") or []:
                rp = r.get("properties") or {}
                rows.append([notion_cell(rp.get(n), f) for n, f in zip(names, fmts)])
            cursor = page.get("next_cursor")
            if not page.get("has_more") or not cursor:
                break
        else:
            more = True
        if len(rows) > NOTION_MAX_ROWS:
            rows, more = rows[:NOTION_MAX_ROWS], True
        # Columns empty in every row add nothing to read (the title column always stays).
        keep = [i for i, n in enumerate(names) if i == 0 or any(r[i] for r in rows)]
        return {"ok": True, "id": db, "title": _rt(meta.get("title")) or "Notion database", "url": meta.get("url", ""),
                "columns": [names[i] for i in keep], "rows": [[r[i] for i in keep] for r in rows], "more": more}
    except ValueError as exc:
        return {"ok": False, "error": str(exc)[:80]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:120] or "failed"}


def fetch_link_summary(raw_url: str) -> dict:
    try:
        u = urlsplit(raw_url)
        if u.scheme.lower() not in ("http", "https") or not u.hostname or not _is_public_host(u.hostname):
            return {"ok": False, "error": "invalid_or_private_url"}
        req = Request(raw_url, headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36", "Accept": "text/html,application/xhtml+xml"})
        with build_opener(_PublicRedirects()).open(req, timeout=6) as resp:  # every hop must stay public
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "html" not in ctype and "text" not in ctype:
                return {"ok": False, "error": "non_html"}
            raw = resp.read(524288)
        text = raw.decode("utf-8", errors="replace")
        def meta(prop):
            m = re.search(rf'<meta[^>]+(?:name|property)=["\']{prop}["\'][^>]+content=["\']([^"\']+)["\']', text, re.I)
            if not m:
                m = re.search(rf'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:name|property)=["\']{prop}["\']', text, re.I)
            return html_lib.unescape(m.group(1)).strip() if m else ""
        tm = re.search(r"<title[^>]*>(.*?)</title>", text, re.I | re.S)
        title = meta("og:title") or (html_lib.unescape(re.sub(r"\s+", " ", tm.group(1))).strip() if tm else "")
        desc = meta("og:description") or meta("description")
        cleaned = re.sub(r"<(script|style|noscript|svg|nav|footer|header)[^>]*>[\s\S]*?</\1>", " ", text, flags=re.I)
        cleaned = re.sub(r"<[^>]+>", " ", cleaned)
        cleaned = html_lib.unescape(re.sub(r"\s+", " ", cleaned)).strip()
        return {"ok": True, "title": title[:160], "description": desc[:400], "excerpt": cleaned[:2200]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:120]}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8791)
    args = parser.parse_args()
    os.chdir(APP_DIR)
    atexit.register(stop_launched_studio)
    atexit.register(voice._stop_worker)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))  # run atexit when the app quits us
    server = ThreadingHTTPServer(("127.0.0.1", args.port), VellumHandler)
    print(f"Vellum UI ready at http://127.0.0.1:{args.port}/Vellum-Lumen.html", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
