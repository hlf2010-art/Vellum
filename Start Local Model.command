#!/usr/bin/env python3
"""Local model: loopback model service for Vellum. Double-click the .command copy on macOS: it starts the service and opens Vellum."""
import atexit
import base64
import contextlib
import hashlib
import html as html_lib
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import signal
import shutil
import socket
import subprocess
import sys
import threading
import time
import tempfile
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener, urlopen

_LOCAL_OPENER = build_opener(ProxyHandler({}))


def local_urlopen(target, timeout=5):
    return _LOCAL_OPENER.open(target, timeout=timeout)

PORT = 59631
IS_WINDOWS = sys.platform == "win32"
# Windows keeps big downloads in the per-user app data folder; the Mac path stays where it always was.
_WIN_DATA = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local")) / "Vellum"
MODEL_DIR = (_WIN_DATA / "models") if IS_WINDOWS else (Path.home() / "Library/Caches/InfiniteCanvas/models")
# On Windows there is no Homebrew: llama.cpp's own release build is fetched (after the person agrees), checked against
# this digest, and unpacked here. The Vulkan build runs on NVIDIA, AMD and Intel GPUs and falls back to the CPU.
WIN_RUNTIME_DIR = _WIN_DATA / "runtime" / "llama.cpp"
WIN_RUNTIME = {
    "url": "https://github.com/ggml-org/llama.cpp/releases/download/b12000/llama-b12000-bin-win-vulkan-x64.zip",
    "sha256": "7377042036a1db75639316459accc336e8fd4b772b27ae35f7ce19a66226a95d",
    "size": 37490081,
}
ACTIVE_FILE = MODEL_DIR / "active_model.txt"
MLX_VENV = Path.home() / "Library/Caches/InfiniteCanvas/mlx-vlm-venv"
MLX_PYTHON = MLX_VENV / "bin/python"
def default_model_id():
    """Qwen3-VL 8B where there is room for it (16 GB of memory or more), else 4B. In Vellum's model eval the 8B
    model was clearly better (about 71% of Claude Sonnet against about 60% for 4B) and fast enough on an Apple
    silicon Mac mini. A model the person picked is remembered and wins over this default."""
    try:
        if sys.platform == "darwin":
            mem = int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True, timeout=3).stdout.strip())
        elif sys.platform == "win32":
            import ctypes

            class MemoryStatus(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
            status = MemoryStatus(dwLength=ctypes.sizeof(MemoryStatus))
            if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                raise OSError("GlobalMemoryStatusEx failed")
            mem = status.ullTotalPhys
        else:
            mem = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (OSError, ValueError, AttributeError, subprocess.SubprocessError):
        return "qwen3-vl-4b"
    return "qwen3-vl-8b" if mem >= 15.5e9 else "qwen3-vl-4b"


DEFAULT_MODEL_ID = default_model_id()

# Vellum's two stances (Vellum-Lumen.html, STANCE_TEMP): "fact" answers only from sources, cold; "create"
# invents freely, warm. Without a stance, JSON stays at 0.35 and prose at 0.65 as before.
STANCE_TEMPERATURE = {"fact": {"text": 0.15, "json": 0.15}, "create": {"text": 0.9, "json": 0.7}}


def sampling_temperature(stance, is_json):
    return STANCE_TEMPERATURE.get(stance, {}).get("json" if is_json else "text", 0.35 if is_json else 0.65)
MODELS = {
    "qwen3-vl-4b": {
        "id": "qwen3-vl-4b",
        "label": "Qwen3-VL 4B",
        "model": "Qwen3-VL-4B-Instruct",
        "tier": "Fast",
        "vision": True,
        "base": "https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/1cd86afb9a95c410a6038ab3b40d8b578c892266/",
        "files": [
            {"name": "Qwen3VL-4B-Instruct-Q4_K_M.gguf", "sha256": "66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a", "size": 2497281664},
            {"name": "mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf", "sha256": "30ba2c7dd3127a4561b6cba9d13d0f711c91bdb38742e2f56d73c8cb596bd06d", "size": 453974304},
        ],
    },
    "qwen3-vl-8b": {
        "id": "qwen3-vl-8b",
        "label": "Qwen3-VL 8B",
        "model": "Qwen3-VL-8B-Instruct",
        "tier": "Quality",
        "vision": True,
        "base": "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/f982a07559d4a2f6c8744d840bf6fccab30eea96/",
        "files": [
            {"name": "Qwen3VL-8B-Instruct-Q4_K_M.gguf", "sha256": "67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2", "size": 5027784800},
            {"name": "mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf", "sha256": "c6ba85508d82f42590e6eb77d5340369ab6fecf107a7561d809523d8aa5f3bfd", "size": 752289728},
        ],
    },
    # Same size, but it thinks before every answer: slower, for comparing thinking on and off (tests/model-eval.cjs).
    "qwen3-vl-8b-thinking": {
        "id": "qwen3-vl-8b-thinking",
        "label": "Qwen3-VL 8B Thinking",
        "model": "Qwen3-VL-8B-Thinking",
        "tier": "Thinking",
        "vision": True,
        "thinking": True,
        "base": "https://huggingface.co/Qwen/Qwen3-VL-8B-Thinking-GGUF/resolve/bca5838231f8cc1303cf8810afffcfbdc41bc75a/",
        "files": [
            {"name": "Qwen3VL-8B-Thinking-Q4_K_M.gguf", "sha256": "9e54ca761ab1eb0e8bf9eddae356fd3535b910b3bf3e38e10c914f42cf8751cb", "size": 5027784704},
            {"name": "mmproj-Qwen3VL-8B-Thinking-Q8_0.gguf", "sha256": "c6aebeb17ab596dda1976629ea4ed1bdb94d506fd198630eb8567ae11cfb4684", "size": 752289728},
        ],
    },

}
# Qwen3.5 9B (multimodal, MLX 4-bit) runs on mlx-vlm instead of llama-server. It is listed only on a Mac that already
# has mlx-vlm installed in MLX_VENV, since there is no one-click install for that runtime yet.
if MLX_PYTHON.is_file():
    MODELS["qwen3.5-9b-mlx-4bit"] = {
        "id": "qwen3.5-9b-mlx-4bit",
        "label": "Qwen3.5 9B MLX 4bit",
        "model": "Qwen3.5-9B",
        "tier": "MLX",
        "vision": True,
        "runtime": "mlx-vlm",
        "hf_id": "mlx-community/Qwen3.5-9B-4bit",
        "local_dir": "Qwen3.5-9B-4bit",
        "bytes": 5977073303,
        "files": [],
    }
# The page a double-click opens (and / serves): Vellum. The older Infinite Canvas Studio page is used only
# when this copy of the launcher has no Vellum beside it (or one folder up, as in the app bundle).
SITE_NAMES = ("Vellum-Lumen.html", "Infinite Canvas - Studio.html")


def _find_site():
    here = Path(__file__).resolve().parent
    for name in SITE_NAMES:
        for folder in (here, here.parent):
            if (folder / name).is_file():
                return folder / name
    return here / SITE_NAMES[0]


SITE = _find_site()
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
# ports Vellum's page is served from (the Mac and Windows apps, the dev page server); VELLUM_PAGE_PORTS adds more, comma-separated
PAGE_PORTS = {8791, 8792} | {int(x) for x in os.environ.get("VELLUM_PAGE_PORTS", "").split(",") if x.strip().isdigit()}
ENGINE = None
DL_PROC = None
READY = threading.Event()
MODEL_KEY = secrets.token_urlsafe(32)
MODEL_PORT = 0
START_ERROR = ""
PROGRESS_TEXT = ""
SWITCH_GEN = 0
MODEL_LOCK = threading.Lock()
MODEL_THREAD = None
if not IS_WINDOWS:  # ":" would corrupt a Windows PATH, and there is no Homebrew there
    os.environ["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", "")


def find_llama_server():
    if IS_WINDOWS:
        bundled = WIN_RUNTIME_DIR / "llama-server.exe"
        if bundled.is_file():
            return str(bundled)
    return shutil.which("llama-server")


def install_windows_runtime():
    """Fetch llama.cpp's Windows build, check its digest, unpack it. Only reached after the person agreed."""
    global PROGRESS_TEXT
    WIN_RUNTIME_DIR.parent.mkdir(parents=True, exist_ok=True)
    part = WIN_RUNTIME_DIR.parent / "llama.cpp.zip.part"
    PROGRESS_TEXT = "Downloading llama.cpp…"
    subprocess.run(["curl", "-fsSL", "--retry", "3", "-o", str(part), WIN_RUNTIME["url"]], check=True, timeout=900,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    h = hashlib.sha256()
    with part.open("rb") as src:
        for block in iter(lambda: src.read(8 << 20), b""):
            h.update(block)
    if h.hexdigest() != WIN_RUNTIME["sha256"]:
        part.unlink(missing_ok=True)
        raise ValueError("llama.cpp download incomplete. Retry to download it again.")
    PROGRESS_TEXT = "Unpacking llama.cpp…"
    staging = WIN_RUNTIME_DIR.with_name("llama.cpp.new")
    shutil.rmtree(staging, ignore_errors=True)
    with zipfile.ZipFile(part) as z:
        root = staging.resolve()
        for name in z.namelist():  # never write outside the runtime folder
            if not (root / name).resolve().is_relative_to(root):
                raise ValueError("Unexpected file in the llama.cpp download")
        z.extractall(staging)
    found = next(staging.rglob("llama-server.exe"), None)
    if not found:
        raise RuntimeError("The llama.cpp download has no llama-server.exe")
    shutil.rmtree(WIN_RUNTIME_DIR, ignore_errors=True)
    found.parent.replace(WIN_RUNTIME_DIR)  # the folder holding llama-server.exe and its DLLs
    shutil.rmtree(staging, ignore_errors=True)
    part.unlink(missing_ok=True)
    return str(WIN_RUNTIME_DIR / "llama-server.exe")


def load_active_id():
    try:
        mid = ACTIVE_FILE.read_text().strip()
        if mid in MODELS:
            return mid
    except OSError:
        pass
    return DEFAULT_MODEL_ID


def save_active_id(mid):
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    ACTIVE_FILE.write_text(mid)


ACTIVE_ID = load_active_id()


def active_spec():
    return MODELS.get(ACTIVE_ID, MODELS[DEFAULT_MODEL_ID])


def mlx_weights_dir(spec):
    name = spec.get("local_dir") or ""
    if not name or Path(name).name != name:
        raise ValueError("Invalid MLX model directory")
    return MODEL_DIR / name


def is_cached(spec):
    if spec.get("runtime") == "mlx-vlm":
        dest = mlx_weights_dir(spec)
        return dest.is_dir() and (dest / "config.json").is_file() and any(dest.glob("*.safetensors"))
    return all((MODEL_DIR / f["name"]).exists() for f in spec["files"])


def live_progress():
    spec = active_spec()
    if START_ERROR or (READY.is_set() and ENGINE and ENGINE.poll() is None):
        return ""
    for f in spec["files"]:
        dest = MODEL_DIR / f["name"]
        part = MODEL_DIR / (f["name"] + ".part")
        if not dest.exists() and part.exists():
            with contextlib.suppress(OSError):
                got = part.stat().st_size
                tot = f["size"]
                pct = min(99, int(got * 100 / tot)) if tot else 0
                return f"Downloading {spec['label']} · {pct}% ({got / 1e9:.1f} / {tot / 1e9:.1f} GB)"
    return PROGRESS_TEXT


def model_inventory():
    items = []
    for mid, spec in MODELS.items():
        total_bytes = spec.get("bytes") or sum(f.get("size", 0) for f in spec.get("files") or [])
        cached = is_cached(spec)
        items.append({
            "id": mid,
            "label": spec["label"],
            "model": spec["model"],
            "tier": spec["tier"],
            "vision": spec["vision"],
            "bytes": total_bytes,
            "cached": cached,
            "active": mid == ACTIVE_ID,
        })
    return items


def stop_download():
    global DL_PROC
    if DL_PROC and DL_PROC.poll() is None:
        DL_PROC.terminate()
        with contextlib.suppress(subprocess.TimeoutExpired):
            DL_PROC.wait(timeout=3)
    DL_PROC = None


def ensure_mlx_weights(spec, gen):
    global DL_PROC, PROGRESS_TEXT
    dest = mlx_weights_dir(spec)
    if is_cached(spec):
        return gen == SWITCH_GEN
    if not MLX_PYTHON.is_file():
        raise RuntimeError("Install mlx-vlm in ~/Library/Caches/InfiniteCanvas/mlx-vlm-venv, then reopen Start Local Model.command.")
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    dest.mkdir(parents=True, exist_ok=True)
    PROGRESS_TEXT = f"Downloading {spec['label']}…"
    print("Downloading", spec["hf_id"], "->", dest, flush=True)
    DL_PROC = subprocess.Popen(
        [str(MLX_PYTHON), "-c",
         "from huggingface_hub import snapshot_download\nimport sys\nsnapshot_download(repo_id=sys.argv[1], local_dir=sys.argv[2])",
         spec["hf_id"], str(dest)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
    )
    rc = DL_PROC.wait()
    err_tail = (DL_PROC.stderr.read() if DL_PROC.stderr else "").strip()
    DL_PROC = None
    if gen != SWITCH_GEN:
        return False
    if rc != 0 or not is_cached(spec):
        raise RuntimeError(err_tail or f"Could not download {spec['hf_id']}")
    return True


def ensure_weights(spec, gen):
    global DL_PROC, PROGRESS_TEXT
    if spec.get("runtime") == "mlx-vlm":
        return ensure_mlx_weights(spec, gen)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for f in spec["files"]:
        if gen != SWITCH_GEN:
            return False
        name, digest = f["name"], f["sha256"]
        dest = MODEL_DIR / name
        if dest.exists():
            continue
        partial = MODEL_DIR / (name + ".part")
        PROGRESS_TEXT = f"Preparing {spec['label']}…"
        print("Preparing", name, flush=True)
        DL_PROC = subprocess.Popen(
            ["curl", "-fsSL", "--retry", "3", "-C", "-", "-o", str(partial), spec["base"] + name],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
        )
        rc = DL_PROC.wait()
        err_tail = (DL_PROC.stderr.read() if DL_PROC.stderr else "").strip()
        DL_PROC = None
        if gen != SWITCH_GEN:
            return False
        if rc != 0:
            raise RuntimeError(err_tail or f"Could not download {name}")
        PROGRESS_TEXT = f"Verifying {name}…"
        h = hashlib.sha256()
        with partial.open("rb") as src:
            for block in iter(lambda: src.read(8 << 20), b""):
                if gen != SWITCH_GEN:
                    return False
                h.update(block)
        if h.hexdigest() != digest:
            partial.unlink(missing_ok=True)
            raise ValueError("Model download incomplete. Retry to download it again.")
        partial.replace(dest)
    return gen == SWITCH_GEN


def model_server(spec, gen):
    global ENGINE, MODEL_PORT, START_ERROR, PROGRESS_TEXT
    try:
        if gen != SWITCH_GEN:
            return
        PROGRESS_TEXT = f"Checking runtime for {spec['label']}…"
        tool = find_llama_server()
        if not tool and IS_WINDOWS and spec.get("runtime") != "mlx-vlm":
            tool = install_windows_runtime()
        if not tool and spec.get("runtime") != "mlx-vlm":
            brew = shutil.which("brew")
            if not brew:
                raise RuntimeError("Install llama.cpp, then reopen Start Local Model.command.")
            subprocess.run([brew, "install", "llama.cpp"], check=True)
            tool = shutil.which("llama-server")
        if not ensure_weights(spec, gen):
            return
        PROGRESS_TEXT = f"Loading {spec['label']} into memory…"
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            MODEL_PORT = sock.getsockname()[1]
        if spec.get("runtime") == "mlx-vlm":
            if not MLX_PYTHON.is_file():
                raise RuntimeError("Install mlx-vlm in ~/Library/Caches/InfiniteCanvas/mlx-vlm-venv, then reopen Start Local Model.command.")
            opts = [str(MLX_PYTHON), "-m", "mlx_vlm.server",
                    "--model", str(mlx_weights_dir(spec)),
                    "--host", "127.0.0.1", "--port", str(MODEL_PORT),
                    "--api-key", MODEL_KEY]
            log_path = MODEL_DIR.parent / "mlx-vlm-server.log"
            log_f = log_path.open("ab")
            env = {**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "PYTHONUNBUFFERED": "1"}
            proc = subprocess.Popen(opts, stdout=log_f, stderr=log_f, start_new_session=True, env=env)
            with MODEL_LOCK:
                if gen != SWITCH_GEN:
                    stop_engine(proc)
                    return
                ENGINE = proc
            for _ in range(300):
                if gen != SWITCH_GEN:
                    return
                if ENGINE.poll() is not None:
                    raise RuntimeError("The local model stopped during startup. Reopen the launcher.")
                try:
                    req = Request(f"http://127.0.0.1:{MODEL_PORT}/health",
                                  headers={"Authorization": "Bearer " + MODEL_KEY})
                    with local_urlopen(req, timeout=2) as res:
                        if res.status == 200:
                            body = json.load(res)
                            progress = body.get("model_load_progress") or {}
                            if body.get("preload_failures") or (isinstance(progress, dict) and progress.get("stage") == "failed"):
                                raise RuntimeError(str(body.get("preload_failures") or progress))
                            if body.get("model_ready") and body.get("loaded_model") and not body.get("preload_in_progress") and gen == SWITCH_GEN:
                                PROGRESS_TEXT = ""
                                READY.set()
                                print("Local model ready ·", spec["model"], flush=True)
                                return
                            pct = body.get("model_load_progress")
                            if pct not in (None, ""):
                                PROGRESS_TEXT = f"Loading {spec['label']} into memory… {pct}"
                except (OSError, URLError, ValueError, TypeError, json.JSONDecodeError, HTTPError):
                    time.sleep(1)
                    continue
                time.sleep(1)
            raise RuntimeError("The local model did not finish loading. Reopen the launcher.")
        model, vision = [str(MODEL_DIR / f["name"]) for f in spec["files"]]
        opts = [tool, "-m", model, "--mmproj", vision, "--host", "127.0.0.1", "--port", str(MODEL_PORT),
                "--alias", spec["model"], "--ctx-size", "16384", "--parallel", "1", "--cache-ram", "0",
                "--no-webui", "--jinja", "--api-key", MODEL_KEY]
        # Release GPU memory during long editing sessions when the installed runtime supports idle sleep.
        help_text = subprocess.run([tool, "--help"], capture_output=True, text=True).stdout
        if "--repeat-penalty" in help_text:
            opts += ["--repeat-penalty", "1.12", "--repeat-last-n", "128"]
        if "--presence-penalty" in help_text:
            opts += ["--presence-penalty", "0.35", "--frequency-penalty", "0.25"]
        if "--dry-multiplier" in help_text:
            opts += ["--dry-multiplier", "0.8", "--dry-allowed-length", "3", "--dry-penalty-last-n", "512"]
        if spec.get("thinking") and "--reasoning-format" in help_text:
            opts += ["--reasoning-format", "deepseek"]  # thoughts go to reasoning_content, never into the answer
        if "--sleep-idle-seconds" in help_text:
            opts += ["--sleep-idle-seconds", "300"]
        proc = subprocess.Popen(opts, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with MODEL_LOCK:
            if gen != SWITCH_GEN:
                proc.terminate()
                return
            ENGINE = proc
        for _ in range(180):
            if gen != SWITCH_GEN:
                return
            if ENGINE.poll() is not None:
                raise RuntimeError("The local model stopped during startup. Reopen the launcher.")
            try:
                with local_urlopen(f"http://127.0.0.1:{MODEL_PORT}/health", timeout=2) as res:
                    if res.status == 200 and gen == SWITCH_GEN:
                        PROGRESS_TEXT = ""
                        READY.set()
                        print("Local model ready ·", spec["model"], flush=True)
                        return
            except (OSError, URLError):
                time.sleep(1)
        raise RuntimeError("The local model did not finish loading. Reopen the launcher.")
    except Exception as err:
        if gen != SWITCH_GEN:
            return
        PROGRESS_TEXT = ""
        START_ERROR = str(err)
        stop_model()
        print(START_ERROR, file=sys.stderr, flush=True)


USER_STOPPED = False


def setup_needed():
    """What starting would fetch or install: {} when the runtime and the active model are already on this Mac."""
    spec = active_spec()
    need = {}
    if not is_cached(spec):
        if spec.get("runtime") == "mlx-vlm":
            need["bytes"] = spec.get("bytes") or 0
        else:
            need["bytes"] = sum(f["size"] for f in spec["files"] if not (MODEL_DIR / f["name"]).exists())
        need["model"] = spec["label"]
    if spec.get("runtime") != "mlx-vlm" and not find_llama_server():
        need["runtime"] = "llama.cpp"
        if IS_WINDOWS:  # a direct download, not Homebrew; the page says so and adds its size
            need["runtimeVia"] = "download"
            need["runtimeBytes"] = WIN_RUNTIME["size"]
    return need


def start_model(force=False):
    global MODEL_THREAD, START_ERROR, SWITCH_GEN, PROGRESS_TEXT, USER_STOPPED
    with MODEL_LOCK:
        if not force:
            if MODEL_THREAD and MODEL_THREAD.is_alive():
                return
            if READY.is_set() and ENGINE and ENGINE.poll() is None:
                return
        USER_STOPPED = False
        SWITCH_GEN += 1
        gen = SWITCH_GEN
        READY.clear()
        START_ERROR = ""
        stop_download()
        stop_model()
        spec = active_spec()
        PROGRESS_TEXT = f"Starting {spec['label']}…"
        MODEL_THREAD = threading.Thread(target=model_server, args=(spec, gen), daemon=True)
        MODEL_THREAD.start()


speech_lock = threading.Lock()
ZH_HANS_PROMPT = "以下是普通话的句子。"


def transcribe(audio):
    with speech_lock:
        cli = shutil.which("whisper-cli")
        if not cli:
            brew = shutil.which("brew")
            if not brew:
                raise RuntimeError("Install whisper-cpp for audio transcription.")
            subprocess.run([brew, "install", "whisper-cpp"], check=True, timeout=420)
            cli = shutil.which("whisper-cli")
        weights = MODEL_DIR / "ggml-base-q5_1.bin"
        if not weights.exists():
            part = weights.with_suffix(".download")
            url = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin"
            subprocess.run(["curl", "-fsSL", "--retry", "2", "-o", str(part), url], check=True, timeout=240)
            if hashlib.sha256(part.read_bytes()).hexdigest() != "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898":
                raise ValueError("Speech model download incomplete")
            part.replace(weights)
        with tempfile.TemporaryDirectory() as folder:
            wav = Path(folder) / "clip.wav"
            wav.write_bytes(audio)
            target = str(Path(folder) / "speech")
            # Whisper writes Mandarin in traditional characters about a third of the time. A simplified
            # Chinese prompt steers it to simplified; language detection runs before the prompt, so
            # English and other languages are unaffected.
            subprocess.run([cli, "-m", str(weights), "-f", str(wav), "-l", "auto", "--prompt", ZH_HANS_PROMPT,
                            "-nt", "-otxt", "-of", target],
                           cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180, check=True)
            return Path(target + ".txt").read_text().strip()


MCP_PROTOCOL_VERSION = "2024-11-05"


def _http_json(url, method="GET", body=None, headers=None, timeout=18):
    req_headers = {"Accept": "application/json, text/event-stream", "User-Agent": "Vellum-Lumen-MCP/1.0"}
    if headers:
        req_headers.update({str(k): str(v) for k, v in headers.items() if v is not None and str(v) != ""})
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    req = Request(url, data=data, method=method, headers=req_headers)
    try:
        with urlopen(req, timeout=timeout) as res:
            raw = res.read().decode("utf-8", errors="replace")
            return res.status, dict(res.headers.items()), raw
    except HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace") if err.fp else str(err)
        raise RuntimeError(f"HTTP {err.code}: {raw[:400]}") from err


def is_public_host(host):
    if not host or host.lower() in ("localhost", "ip6-localhost"):
        return False
    try:
        infos = socket.getaddrinfo(host, None)
        for info in infos:
            ip = ipaddress.ip_address(info[4][0].split("%")[0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
                return False
        return bool(infos)
    except (OSError, ValueError):
        return False


class PublicRedirects(HTTPRedirectHandler):
    """Follow a redirect only to a public host, so a pasted address can't bounce a fetch into the local network."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        u = urlsplit(newurl)
        if u.scheme not in ("http", "https") or not is_public_host(u.hostname or ""):
            raise HTTPError(newurl, code, "Redirect to a private address refused", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_public_text(url, timeout=18, limit=2_000_000):
    """GET a page with no credentials, only from public hosts at every hop."""
    u = urlsplit(url)
    if u.scheme not in ("http", "https") or not is_public_host(u.hostname or ""):
        raise ValueError("Only public web addresses can be fetched")
    req = Request(url, headers={"User-Agent": "Vellum-Lumen/1.0", "Accept": "text/html,text/plain,*/*"})
    with build_opener(PublicRedirects()).open(req, timeout=timeout) as res:
        return res.read(limit).decode("utf-8", errors="replace")


def _parse_mcp_payload(raw, content_type=""):
    text = (raw or "").strip()
    if not text:
        return None
    if "text/event-stream" in (content_type or "").lower() or text.startswith("event:") or text.startswith("data:"):
        last = None
        for ln in text.splitlines():
            ln = ln.strip()
            if not ln.startswith("data:"):
                continue
            chunk = ln[5:].strip()
            if not chunk or chunk == "[DONE]":
                continue
            with contextlib.suppress(json.JSONDecodeError):
                obj = json.loads(chunk)
                if isinstance(obj, dict) and ("result" in obj or "error" in obj):
                    last = obj
        if last is not None:
            return last
    return json.loads(text)


def mcp_http_rpc(url, method, params=None, headers=None, timeout=20):
    parsed = urlsplit(url or "")
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Invalid MCP server URL")
    base_headers = dict(headers or {})
    init_req = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": {"name": "VellumLumen", "version": "1.0"},
        },
    }
    init_info = {}
    with contextlib.suppress(Exception):
        _, resp_h, raw1 = _http_json(url, "POST", init_req, base_headers, timeout=min(timeout, 10))
        sid = resp_h.get("Mcp-Session-Id") or resp_h.get("mcp-session-id")
        if sid:
            base_headers["Mcp-Session-Id"] = sid
        p1 = _parse_mcp_payload(raw1, resp_h.get("Content-Type", ""))
        if isinstance(p1, dict) and isinstance(p1.get("result"), dict):
            init_info = p1["result"]
        _http_json(url, "POST", {"jsonrpc": "2.0", "method": "notifications/initialized"}, base_headers, timeout=5)
    call_req = {"jsonrpc": "2.0", "id": 2, "method": method, "params": params if params is not None else {}}
    _, resp_h2, raw2 = _http_json(url, "POST", call_req, base_headers, timeout=timeout)
    p2 = _parse_mcp_payload(raw2, resp_h2.get("Content-Type", ""))
    if not isinstance(p2, dict):
        raise RuntimeError("Empty or non-JSON MCP response")
    if "error" in p2 and p2["error"]:
        err = p2["error"]
        msg = err.get("message") if isinstance(err, dict) else str(err)
        raise RuntimeError(msg or "MCP server returned error")
    return {"serverInfo": init_info.get("serverInfo") or {}, "capabilities": init_info.get("capabilities") or {}, "result": p2.get("result")}


def _read_stdio_message(proc, target_id, deadline):
    while time.time() < deadline:
        line = proc.stdout.readline()
        if not line:
            if proc.poll() is not None:
                break
            time.sleep(0.02)
            continue
        stripped = line.strip()
        if not stripped:
            continue
        if stripped.lower().startswith(b"content-length:"):
            length = int(stripped.split(b":", 1)[1].strip())
            while True:
                h_line = proc.stdout.readline()
                if not h_line or h_line in {b"\r\n", b"\n"}:
                    break
            payload = proc.stdout.read(length)
            obj = json.loads(payload.decode("utf-8", errors="replace"))
        else:
            try:
                obj = json.loads(stripped.decode("utf-8", errors="replace"))
            except json.JSONDecodeError:
                continue
        if isinstance(obj, dict) and obj.get("id") == target_id:
            return obj
    raise TimeoutError(f"Stdio MCP server timed out waiting for id={target_id}")


# A stdio connector is a program this Mac runs, so the page alone can never start one: the first time a command (with
# its exact arguments and variables) is used, macOS asks the person in a native dialog the page can't draw or click.
# An allowed command is remembered in ~/.vellum/mcp-allowed.json; removing a line there takes the permission back.
_ENV_BLOCKED_PREFIXES = ("DYLD_", "LD_")
_ENV_BLOCKED = {"NODE_OPTIONS", "PYTHONSTARTUP", "PYTHONPATH", "PYTHONHOME", "PERL5OPT", "RUBYOPT", "BASH_ENV", "ENV",
                "PATH", "HOME", "SHELL", "ZDOTDIR", "PROMPT_COMMAND", "GIT_SSH_COMMAND", "NPM_CONFIG_PREFIX"}
STDIO_ALLOW_FILE = Path(os.environ.get("VELLUM_MCP_ALLOW_FILE") or (Path.home() / ".vellum" / "mcp-allowed.json"))
_STDIO_ASK_LOCK = threading.Lock()


def _env_key_blocked(key):
    k = str(key).upper()
    return k in _ENV_BLOCKED or k.startswith(_ENV_BLOCKED_PREFIXES)


def stdio_key(resolved, args, env):
    return hashlib.sha256(json.dumps([resolved, list(args), sorted(env.items())]).encode("utf-8")).hexdigest()


def _stdio_allowed_keys():
    try:
        data = json.loads(STDIO_ALLOW_FILE.read_text(encoding="utf-8"))
        return {str(e.get("key")) for e in data if isinstance(e, dict)}
    except (OSError, ValueError, TypeError, AttributeError):
        return set()


def _stdio_remember(key, shown):
    try:
        data = json.loads(STDIO_ALLOW_FILE.read_text(encoding="utf-8")) if STDIO_ALLOW_FILE.is_file() else []
        if not isinstance(data, list):
            data = []
    except (OSError, ValueError):
        data = []
    data.append({"key": key, "command": shown, "allowed": time.strftime("%Y-%m-%d %H:%M")})
    with contextlib.suppress(OSError):
        STDIO_ALLOW_FILE.parent.mkdir(parents=True, exist_ok=True)
        STDIO_ALLOW_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")
        os.chmod(STDIO_ALLOW_FILE, 0o600)


def _prefers_chinese():
    if IS_WINDOWS:
        with contextlib.suppress(Exception):
            import ctypes
            return (ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3FF) == 0x04  # LANG_CHINESE
        return False
    with contextlib.suppress(Exception):
        out = subprocess.run(["defaults", "read", "-g", "AppleLanguages"], capture_output=True, text=True, timeout=2).stdout
        return out.split('"')[1].lower().startswith("zh") if '"' in out else "zh" in out.lower()
    return False


def ask_to_run(shown):
    """Native system dialog (macOS or Windows); False anywhere it can't be shown, so nothing runs unasked."""
    if IS_WINDOWS:
        return ask_to_run_windows(shown)
    if sys.platform != "darwin" or not shutil.which("osascript"):
        return False
    zh = _prefers_chinese()
    text = (f"Vellum 想在这台 Mac 上运行一个连接器：\n\n{shown}\n\n只有你自己设置了这个连接器时才允许。" if zh else
            f"Vellum wants to run a connector on this Mac:\n\n{shown}\n\nOnly allow it if you set this connector up yourself.")
    no, yes = ("不允许", "允许") if zh else ("Don't allow", "Allow")
    script = ["-e", "on run argv",
              "-e", 'display dialog (item 1 of argv) buttons {(item 2 of argv), (item 3 of argv)} cancel button 1 with title "Vellum" with icon caution giving up after 90',
              "-e", "return button returned of result", "-e", "end run"]
    try:
        out = subprocess.run(["osascript", *script, text[:1500], no, yes], capture_output=True, text=True, timeout=100)
        return out.returncode == 0 and out.stdout.strip() == yes
    except (OSError, subprocess.SubprocessError):
        return False


def ask_to_run_windows(shown):
    """A Windows message box drawn by the system, not the page, so a web page can neither show nor click it.
    Yes/No buttons are labelled by Windows in its own language; it gives up (No) after 90 seconds like the Mac one."""
    zh = _prefers_chinese()
    text = (f"Vellum 想在这台电脑上运行一个连接器：\n\n{shown}\n\n只有你自己设置了这个连接器时才选“是”。" if zh else
            f"Vellum wants to run a connector on this PC:\n\n{shown}\n\nOnly choose Yes if you set this connector up yourself.")
    try:
        import ctypes
        user32 = ctypes.windll.user32
        flags = 0x4 | 0x30 | 0x100 | 0x10000 | 0x40000  # YESNO, WARNING icon, default button No, SETFOREGROUND, TOPMOST
        box = getattr(user32, "MessageBoxTimeoutW", None)
        if box:
            box.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_uint, ctypes.c_ushort, ctypes.c_uint]
            wait_ms = int(os.environ.get("VELLUM_ASK_TIMEOUT_MS") or 90_000)
            answer = box(None, text[:1500], "Vellum", flags, 0, wait_ms)
        else:
            answer = user32.MessageBoxW(None, text[:1500], "Vellum", flags)
        return answer == 6  # IDYES; IDNO is 7, a timeout is 32000
    except Exception:
        return False


# cmd.exe re-reads a .bat/.cmd command line, so these characters could run something other than what the dialog showed.
_BATCH_UNSAFE = re.compile(r'[&|<>^%!"\r\n]')


def stdio_approved(resolved, args, env):
    key = stdio_key(resolved, args, env)
    if key in _stdio_allowed_keys():
        return True
    shown = " ".join([resolved, *args])[:400] + (f"  ({', '.join(sorted(env))})" if env else "")
    with _STDIO_ASK_LOCK:
        if key in _stdio_allowed_keys():
            return True
        if not ask_to_run(shown):
            return False
        _stdio_remember(key, shown)
        return True


def mcp_stdio_rpc(command, args, env_map, method, params=None, timeout=22):
    cmd_name = str(command or "").strip()
    if not cmd_name:
        raise ValueError("Missing MCP stdio command")
    resolved = shutil.which(cmd_name) or (cmd_name if os.path.isabs(cmd_name) and os.path.exists(cmd_name) else None)
    if not resolved:
        raise FileNotFoundError(f"Command not found on PATH: {cmd_name}")
    safe_args = [str(a) for a in (args or [])]
    if IS_WINDOWS and resolved.lower().endswith((".bat", ".cmd")) and any(_BATCH_UNSAFE.search(a) for a in safe_args):
        raise PermissionError("Connector arguments can't contain & | < > ^ % ! or quotes when the command is a .cmd or .bat file.")
    extra_env = {str(k): str(v) for k, v in (env_map or {}).items() if k and v is not None}
    blocked = sorted(k for k in extra_env if _env_key_blocked(k))
    if blocked:
        raise PermissionError(f"These variables can change how programs load and aren't allowed for connectors: {', '.join(blocked)}")
    if not stdio_approved(resolved, safe_args, extra_env):
        raise PermissionError("Not allowed on this Mac. Vellum runs a connector command only after you allow it in the system dialog.")
    merged_env = dict(os.environ)
    merged_env.update(extra_env)
    proc = subprocess.Popen(
        [resolved, *safe_args],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=merged_env,
    )
    try:
        deadline = time.time() + timeout
        def send(obj):
            proc.stdin.write((json.dumps(obj) + "\n").encode("utf-8"))
            proc.stdin.flush()
        send({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": "VellumLumen", "version": "1.0"},
            },
        })
        init_msg = _read_stdio_message(proc, 1, min(deadline, time.time() + 14))
        init_info = init_msg.get("result") or {}
        send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        send({"jsonrpc": "2.0", "id": 2, "method": method, "params": params if params is not None else {}})
        resp = _read_stdio_message(proc, 2, deadline)
        if "error" in resp and resp["error"]:
            err = resp["error"]
            raise RuntimeError(err.get("message") if isinstance(err, dict) else str(err))
        return {"serverInfo": init_info.get("serverInfo") or {}, "capabilities": init_info.get("capabilities") or {}, "result": resp.get("result")}
    except Exception as err:
        err_tail = ""
        with contextlib.suppress(Exception):
            if proc.poll() is not None and proc.stderr:
                err_tail = proc.stderr.read().decode("utf-8", errors="replace").strip()[:260]
        raise RuntimeError(f"{err}{(' · ' + err_tail) if err_tail else ''}") from err
    finally:
        with contextlib.suppress(Exception):
            proc.terminate()
            proc.wait(timeout=1.5)
        with contextlib.suppress(Exception):
            if proc.poll() is None:
                proc.kill()


def _mcp_extract_text(result):
    if isinstance(result, str):
        return result
    if isinstance(result, dict):
        if isinstance(result.get("content"), list):
            parts = [c.get("text") or json.dumps(c) for c in result["content"] if isinstance(c, dict)]
            if parts:
                return "\n".join(parts)
        if isinstance(result.get("contents"), list):
            parts = [c.get("text") or c.get("blob") or "" for c in result["contents"] if isinstance(c, dict)]
            if parts:
                return "\n".join(parts)
    return json.dumps(result, indent=2)[:4000]


def _github_pull(query, token=""):
    q = (query or "").strip()
    hdr = {"Accept": "application/vnd.github+json"}
    if token:
        hdr["Authorization"] = f"Bearer {token}"
    items = []
    # Match GitHub issue/PR URL
    m_ip = re.search(r"github\.com/([^/]+)/([^/]+)/(issues|pull)/(\d+)", q, re.I)
    m_file = re.search(r"github\.com/([^/]+)/([^/]+)/(?:blob|tree)/([^/]+)/(.+)", q, re.I)
    m_repo = re.search(r"(?:github\.com/)?([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:[/?#].*|$)", q)
    if m_ip:
        owner, repo, kind, num = m_ip.group(1), m_ip.group(2), m_ip.group(3), m_ip.group(4)
        _, _, raw = _http_json(f"https://api.github.com/repos/{owner}/{repo}/issues/{num}", headers=hdr)
        d = json.loads(raw)
        _, _, c_raw = _http_json(f"https://api.github.com/repos/{owner}/{repo}/issues/{num}/comments?per_page=8", headers=hdr)
        comments = json.loads(c_raw) if c_raw else []
        body = (d.get("body") or "")[:3000]
        ctext = "\n\n".join(f"- **{c.get('user', {}).get('login', 'user')}**: {(c.get('body') or '')[:350]}" for c in comments[:6])
        sec = ("\n\n### Comments\n" + ctext) if ctext else ""
        items.append({
            "id": f"gh-{owner}-{repo}-{num}",
            "provider": "github",
            "kind": "Pull Request" if kind.lower() == "pull" else "Issue",
            "title": f"{owner}/{repo}#{num} · {d.get('title', '')}",
            "subtitle": f"State: {d.get('state', '')} · Author: {d.get('user', {}).get('login', '')}",
            "url": d.get("html_url", q),
            "content": (body + sec).strip(),
        })
        return items
    if m_file:
        owner, repo, branch, fpath = m_file.group(1), m_file.group(2), m_file.group(3), m_file.group(4).split("?")[0]
        _, _, raw = _http_json(f"https://api.github.com/repos/{owner}/{repo}/contents/{quote(fpath)}?ref={quote(branch)}", headers=hdr)
        d = json.loads(raw)
        if isinstance(d, dict) and d.get("content"):
            text = base64.b64decode(d["content"]).decode("utf-8", errors="replace")[:5000]
            items.append({
                "id": f"gh-file-{d.get('sha', '')[:10]}",
                "provider": "github",
                "kind": "Code / Doc",
                "title": f"{owner}/{repo}/{d.get('path', fpath)}",
                "subtitle": f"Branch: {branch} · {d.get('size', 0)} bytes",
                "url": d.get("html_url", q),
                "content": text,
            })
            return items
    if m_repo and ("github.com" in q.lower() or ("/" in q and " " not in q)):
        owner, repo = m_repo.group(1), m_repo.group(2).removesuffix(".git")
        _, _, r_raw = _http_json(f"https://api.github.com/repos/{owner}/{repo}", headers=hdr)
        meta = json.loads(r_raw)
        readme_txt = meta.get("description") or ""
        with contextlib.suppress(Exception):
            _, _, rm_raw = _http_json(f"https://api.github.com/repos/{owner}/{repo}/readme", headers=hdr)
            rm = json.loads(rm_raw)
            if rm.get("content"):
                readme_txt = base64.b64decode(rm["content"]).decode("utf-8", errors="replace")[:4500]
        items.append({
            "id": f"gh-repo-{owner}-{repo}",
            "provider": "github",
            "kind": "Repository",
            "title": f"{owner}/{repo}",
            "subtitle": f"★ {meta.get('stargazers_count', 0)} · {meta.get('language') or 'Repo'} · {meta.get('default_branch', 'main')}",
            "url": meta.get("html_url", f"https://github.com/{owner}/{repo}"),
            "content": f"{meta.get('description') or ''}\n\n{readme_txt}".strip(),
        })
        with contextlib.suppress(Exception):
            _, _, iraw = _http_json(f"https://api.github.com/repos/{owner}/{repo}/issues?state=open&per_page=4", headers=hdr)
            for it in json.loads(iraw):
                items.append({
                    "id": f"gh-iss-{it.get('number')}",
                    "provider": "github",
                    "kind": "PR" if it.get("pull_request") else "Issue",
                    "title": f"#{it.get('number')} · {it.get('title', '')}",
                    "subtitle": f"{it.get('user', {}).get('login', '')} · {it.get('comments', 0)} comments",
                    "url": it.get("html_url", ""),
                    "content": (it.get("body") or it.get("title") or "")[:2400],
                })
        return items
    # Fallback: Search GitHub repositories
    search_q = urlencode({"q": q or "design system mcp", "per_page": 5})
    _, _, s_raw = _http_json(f"https://api.github.com/search/repositories?{search_q}", headers=hdr)
    for r in (json.loads(s_raw).get("items") or [])[:5]:
        items.append({
            "id": f"gh-s-{r.get('id')}",
            "provider": "github",
            "kind": "Repository",
            "title": r.get("full_name", "Repository"),
            "subtitle": f"★ {r.get('stargazers_count', 0)} · {r.get('language') or 'Code'}",
            "url": r.get("html_url", ""),
            "content": (r.get("description") or "") + (f"\nTopics: {', '.join(r.get('topics') or [])}" if r.get("topics") else ""),
        })
    return items


def _notion_rich_text(rt):
    return "".join(x.get("plain_text", "") for x in (rt or []) if isinstance(x, dict))


def _notion_pull(query, token):
    if not token:
        raise ValueError("Notion Integration Token (ntn_... or secret_...) or Notion MCP URL is required")
    hdr = {"Authorization": f"Bearer {token}", "Notion-Version": "2022-06-28"}
    q = (query or "").strip()
    m_id = re.search(r"([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})", q, re.I)
    pages = []
    if m_id:
        pid = m_id.group(1)
        if len(pid) == 32:
            pid = f"{pid[:8]}-{pid[8:12]}-{pid[12:16]}-{pid[16:20]}-{pid[20:]}"
        _, _, raw = _http_json(f"https://api.notion.com/v1/pages/{pid}", headers=hdr)
        pages = [json.loads(raw)]
    else:
        _, _, raw = _http_json("https://api.notion.com/v1/search", "POST", {"query": q, "page_size": 5}, headers=hdr)
        pages = (json.loads(raw).get("results") or [])[:5]
    items = []
    for pg in pages:
        pid = pg.get("id", "")
        obj = pg.get("object", "page")
        props = pg.get("properties") or {}
        title = ""
        for p in props.values():
            if isinstance(p, dict) and p.get("type") == "title":
                title = _notion_rich_text(p.get("title"))
                break
        if not title and pg.get("title"):
            title = _notion_rich_text(pg.get("title"))
        lines = []
        if obj == "page" and pid:
            with contextlib.suppress(Exception):
                _, _, b_raw = _http_json(f"https://api.notion.com/v1/blocks/{pid}/children?page_size=40", headers=hdr)
                for b in (json.loads(b_raw).get("results") or []):
                    bt = b.get("type", "")
                    bd = b.get(bt) or {}
                    txt = _notion_rich_text(bd.get("rich_text"))
                    if txt:
                        pref = "## " if "heading" in bt else "- " if "list_item" in bt or bt == "to_do" else "> " if bt == "quote" else ""
                        lines.append(pref + txt)
        items.append({
            "id": f"notion-{pid}",
            "provider": "notion",
            "kind": "Database" if obj == "database" else "Page",
            "title": title or f"Notion {obj}",
            "subtitle": f"Edited {str(pg.get('last_edited_time', ''))[:10]} · {len(lines)} blocks",
            "url": pg.get("url", ""),
            "content": "\n".join(lines)[:4500] or f"Notion {obj} ({pid})",
        })
    return items


def _figma_collect(node, depth=0, lines=None, texts=None):
    if lines is None:
        lines, texts = [], []
    if not isinstance(node, dict) or depth > 4 or len(lines) > 60:
        return lines, texts
    nt = node.get("type", "")
    nm = node.get("name", "")
    if nt in {"CANVAS", "FRAME", "COMPONENT", "COMPONENT_SET", "SECTION"} and nm:
        lines.append(f"{'  ' * max(0, depth - 1)}- [{nt.lower()}] {nm}")
    if nt == "TEXT" and node.get("characters"):
        texts.append(f'"{node["characters"][:140]}"')
    for ch in (node.get("children") or [])[:24]:
        _figma_collect(ch, depth + 1, lines, texts)
    return lines, texts


def _figma_pull(query, token):
    if not token:
        raise ValueError("Figma Personal Access Token (figd_...) or Figma MCP Server is required")
    hdr = {"X-Figma-Token": token}
    q = (query or "").strip()
    m_key = re.search(r"figma\.com/(?:file|design|proto)/([A-Za-z0-9]+)", q, re.I) or re.match(r"^([A-Za-z0-9]{10,40})$", q)
    if not m_key:
        raise ValueError("Paste a Figma file URL (figma.com/design/<key>/...) or File Key")
    fkey = m_key.group(1)
    m_nid = re.search(r"node-id=([0-9]+[-:][0-9]+)", q, re.I)
    node_id = m_nid.group(1).replace("-", ":") if m_nid else ""
    items = []
    if node_id:
        _, _, raw = _http_json(f"https://api.figma.com/v1/files/{fkey}/nodes?ids={quote(node_id)}&depth=4", headers=hdr)
        d = json.loads(raw)
        fname = d.get("name", f"Figma {fkey}")
        for nid, wrap in (d.get("nodes") or {}).items():
            doc = (wrap or {}).get("document") or {}
            lines, texts = _figma_collect(doc)
            items.append({
                "id": f"figma-{fkey}-{nid}",
                "provider": "figma",
                "kind": "Frame / Node",
                "title": f"{fname} · {doc.get('name', nid)}",
                "subtitle": f"Node {nid} · {len(lines)} layers",
                "url": f"https://www.figma.com/design/{fkey}?node-id={nid.replace(':', '-')}",
                "content": ("\n".join(lines[:35]) + ("\n\nCopy:\n" + "\n".join(texts[:20]) if texts else "")).strip(),
            })
    else:
        _, _, raw = _http_json(f"https://api.figma.com/v1/files/{fkey}?depth=3", headers=hdr)
        d = json.loads(raw)
        lines, texts = _figma_collect(d.get("document") or {})
        styles = [s.get("name", "") for s in (d.get("styles") or {}).values() if isinstance(s, dict)][:15]
        items.append({
            "id": f"figma-{fkey}",
            "provider": "figma",
            "kind": "Design File",
            "title": d.get("name", f"Figma {fkey}"),
            "subtitle": f"v{d.get('version', '?')} · {len(lines)} frames/components",
            "url": f"https://www.figma.com/design/{fkey}",
            "content": (("\n".join(lines[:40])) + (f"\n\nStyles: {', '.join(styles)}" if styles else "") + (f"\n\nUI Copy:\n" + "\n".join(texts[:18]) if texts else "")).strip(),
        })
    with contextlib.suppress(Exception):
        _, _, craw = _http_json(f"https://api.figma.com/v1/files/{fkey}/comments", headers=hdr)
        cmts = [c for c in (json.loads(craw).get("comments") or []) if not c.get("resolved_at")][:8]
        if cmts:
            cbody = "\n".join(f"- **{c.get('user', {}).get('handle', 'Reviewer')}**: {c.get('message', '')[:240]}" for c in cmts)
            items.append({
                "id": f"figma-cmt-{fkey}",
                "provider": "figma",
                "kind": "Comments",
                "title": f"Unresolved Figma Comments ({len(cmts)})",
                "subtitle": f"File {fkey}",
                "url": f"https://www.figma.com/design/{fkey}",
                "content": cbody,
            })
    return items


def _mcp_tool_args_for_schema(pick, query):
    props = (pick.get("inputSchema") or {}).get("properties") or {}
    q = (query or "").strip()
    if not q or not isinstance(props, dict) or not props:
        return {"query": q} if q else {}
    out = {}
    for k in ("query", "question", "prompt", "url", "uri", "search", "q", "input", "text", "notebook_id", "page_id", "fileKey", "file_key", "nodeId", "repo"):
        if k in props:
            out[k] = q
            if k in {"query", "question", "prompt", "url", "search", "q", "input", "text"}:
                break
    if not out:
        first_key = next(iter(props))
        out[first_key] = q
    return out


WRITE_TOOL_WORDS = {"create", "update", "delete", "remove", "write", "edit", "send", "post", "put", "patch", "move", "rename",
                    "archive", "trash", "set", "add", "insert", "append", "upload", "publish", "merge", "close", "run",
                    "exec", "execute", "commit", "push", "drop", "clear", "reset", "invite", "share", "comment", "reply"}


def tool_writes(name):
    words = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", str(name or "")).lower()
    return any(w in WRITE_TOOL_WORDS for w in re.split(r"[^a-z0-9]+", words))


def _mcp_auto_pull(prov, query, mcp_cfg, label="MCP"):
    q = (query or "").strip()
    params = mcp_cfg.get("toolArgs") if isinstance(mcp_cfg.get("toolArgs"), dict) else None
    tool_name = str(mcp_cfg.get("toolName") or "").strip()
    if tool_name:
        res = _call_configured_mcp(mcp_cfg, "tools/call", {"name": tool_name, "arguments": params or ({"query": q} if q else {})})
        return [{
            "id": f"{prov}-tool-{hashlib.sha1((q + tool_name).encode()).hexdigest()[:10]}",
            "provider": prov,
            "kind": f"MCP · {tool_name}",
            "title": f"{label} · {q or tool_name}",
            "subtitle": f"MCP tool `{tool_name}`",
            "url": q if q.startswith("http") else "",
            "content": _mcp_extract_text(res.get("result")),
        }]
    listed = _call_configured_mcp(mcp_cfg, "tools/list", {})
    tools = ((listed.get("result") or {}).get("tools")) or []
    # Only a tool whose name says it reads; never fall back to the first tool, which could write or delete.
    pick = next((t for t in tools if re.search(r"query|ask|search|get|read|fetch|list|notebook|file|page|issue|repo|source", t.get("name", ""), re.I)
                 and not tool_writes(t.get("name", ""))), None)
    if pick:
        args_payload = params or _mcp_tool_args_for_schema(pick, q)
        call_res = _call_configured_mcp(mcp_cfg, "tools/call", {"name": pick["name"], "arguments": args_payload})
        return [{
            "id": f"{prov}-{hashlib.sha1((q + pick['name']).encode()).hexdigest()[:10]}",
            "provider": prov,
            "kind": f"MCP · {pick['name']}",
            "title": f"{label} · {q or pick['name']}",
            "subtitle": f"Fetched via MCP tool `{pick['name']}`",
            "url": q if q.startswith("http") else "",
            "content": _mcp_extract_text(call_res.get("result")),
        }]
    with contextlib.suppress(Exception):
        res_list = _call_configured_mcp(mcp_cfg, "resources/list", {})
        resources = ((res_list.get("result") or {}).get("resources")) or []
        if resources:
            return [{"id": f"{prov}-res-{i}", "provider": prov, "kind": "MCP Resource", "title": r.get("name") or r.get("uri", "Resource"), "subtitle": r.get("uri", ""), "url": r.get("uri", ""), "content": r.get("description") or r.get("uri", "")} for i, r in enumerate(resources[:8])]
    return [{"id": f"{prov}-tools", "provider": prov, "kind": "MCP Tools", "title": f"{label} MCP Connected", "subtitle": f"{len(tools)} tools discovered", "url": "", "content": json.dumps([t.get("name") for t in tools])}]


def _notebooklm_pull(query, token="", mcp_cfg=None):
    q = (query or "").strip()
    if mcp_cfg and (mcp_cfg.get("url") or mcp_cfg.get("command")):
        return _mcp_auto_pull("notebooklm", q, mcp_cfg, label="Google Notebook")
    # Direct URL / Google Doc / Public Notebook preview fallback when URL is given
    if re.match(r"^https?://", q, re.I):
        gdoc = re.search(r"^https://docs\.google\.com/document/d/([A-Za-z0-9_-]+)", q)
        if gdoc and token:
            # The Google token goes only to Google's own API, never to the address that was pasted.
            hdr = {"Authorization": f"Bearer {token}"}
            _, _, raw = _http_json(f"https://www.googleapis.com/drive/v3/files/{gdoc.group(1)}/export?mimeType=text/markdown", headers=hdr)
            return [{"id": f"nlm-gdoc-{gdoc.group(1)[:8]}", "provider": "notebooklm", "kind": "Google Doc Source", "title": "NotebookLM Google Doc Source", "subtitle": gdoc.group(1), "url": q, "content": raw[:5000]}]
        raw = fetch_public_text(q)
        m_t = re.search(r"<title[^>]*>([\s\S]*?)</title>", raw, re.I)
        title = html_lib.unescape(re.sub(r"\s+", " ", m_t.group(1)).strip()) if m_t else "Google Notebook Reference"
        clean = re.sub(r"<(script|style)[^>]*>[\s\S]*?</\1>", " ", raw, flags=re.I)
        clean = html_lib.unescape(re.sub(r"<[^>]+>", "\n", clean))
        clean = re.sub(r"\n{3,}", "\n\n", clean).strip()[:4500]
        return [{"id": f"nlm-url-{hashlib.sha1(q.encode()).hexdigest()[:8]}", "provider": "notebooklm", "kind": "Notebook URL", "title": title, "subtitle": urlsplit(q).netloc, "url": q, "content": clean or q}]
    raise ValueError("Configure a NotebookLM MCP server (URL or stdio e.g. `uvx notebooklm-mcp`) or paste a public source URL / briefing note.")


def _call_configured_mcp(cfg, method, params=None):
    transport = (cfg or {}).get("transport", "http").lower()
    if transport == "stdio" or ((cfg or {}).get("command") and not (cfg or {}).get("url")):
        return mcp_stdio_rpc(cfg.get("command"), cfg.get("args") or [], cfg.get("env") or {}, method, params)
    hdr = dict(cfg.get("headers") or {})
    tok = (cfg or {}).get("token") or ""
    if tok and "Authorization" not in hdr and "X-Figma-Token" not in hdr:
        hdr["Authorization"] = f"Bearer {tok}"
    return mcp_http_rpc(cfg.get("url"), method, params, hdr)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def origin_allowed(self):
        origin = self.headers.get("Origin", "")
        if self.headers.get("Host", "").split(":")[0] not in {"127.0.0.1", "localhost"}:
            return False
        if origin == "":
            return True  # not a browser page (curl, the app's own wake call); browsers always send Origin on these
        # "null" is what a sandboxed iframe on any website sends, so it is never trusted. Only Vellum's own pages may
        # call: the app's page (8791), the dev page server (8792) and this server's own page. Another local page, such
        # as some other app's dev server, would otherwise reach /studio/mcp/rpc and have this server fetch any URL.
        parsed = urlsplit(origin)
        if parsed.scheme not in {"http", "https"} or parsed.hostname not in LOCAL_HOSTS:
            return False
        try:
            port = parsed.port or (443 if parsed.scheme == "https" else 80)
        except ValueError:
            return False
        return port in PAGE_PORTS or port == self.server.server_port

    def headers_for(self, status, mime, length=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if self.origin_allowed() and self.headers.get("Origin"):
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        if length is not None:
            self.send_header("Content-Length", str(length))

    def reply(self, code, payload):
        data = json.dumps(payload).encode()
        self.headers_for(code, "application/json", len(data))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        if not self.origin_allowed():
            return self.reply(403, {"error": "Local Studio only"})
        self.headers_for(204, "text/plain", 0)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Studio-Client")
        self.end_headers()

    def do_GET(self):
        if not self.origin_allowed():
            return self.reply(403, {"error": "Local Studio only"})
        path = self.path.split("?")[0]
        if path == "/studio/health":
            spec = active_spec()
            ready = READY.is_set() and ENGINE and ENGINE.poll() is None
            self.reply(200, {
                "service": "infinite-canvas",
                "model": spec["model"],
                "modelId": spec["id"],
                "vision": spec["vision"],
                "status": "ready" if ready else "stopped" if USER_STOPPED else "error" if START_ERROR or READY.is_set() else "loading",
                "progress": live_progress(),
                "error": START_ERROR,
                "models": model_inventory(),
            })
        elif path == "/studio/models":
            self.reply(200, {"active": ACTIVE_ID, "models": model_inventory()})
        elif path == "/studio/mcp/status":
            self.reply(200, {
                "mcp": True,
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "transports": ["http", "sse", "stdio", "direct-api"],
                "clis": {k: bool(shutil.which(k)) for k in ("npx", "uvx", "node", "python" if IS_WINDOWS else "python3", "gh")},
            })
        elif path in {"/", "/index.html"} and SITE.is_file():
            html = SITE.read_bytes()
            self.headers_for(200, "text/html; charset=utf-8", len(html))
            self.end_headers()
            self.wfile.write(html)
        else:
            self.reply(404, {"error": "Not found"})

    def _wants_download(self):
        try:
            size = int(self.headers.get("Content-Length", "0") or 0)
            return 0 < size <= 4096 and json.loads(self.rfile.read(size)).get("download") is True
        except (ValueError, TypeError, AttributeError, json.JSONDecodeError):
            return False

    def do_POST(self):
        global ACTIVE_ID, USER_STOPPED, START_ERROR, PROGRESS_TEXT, SWITCH_GEN
        path = self.path.split("?")[0]
        allowed_posts = {
            "/studio/generate", "/studio/transcribe", "/studio/start", "/studio/stop",
            "/studio/model", "/studio/model/delete",
            "/studio/mcp/rpc", "/studio/connector/pull",
        }
        if path not in allowed_posts or not self.origin_allowed() or self.headers.get("X-Studio-Client") != "canvas":
            return self.reply(403, {"error": "Local Studio only"})
        if path == "/studio/mcp/rpc":
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 512 * 1024:
                    raise ValueError("Invalid MCP request size")
                body = json.loads(self.rfile.read(size))
                out = _call_configured_mcp(body, str(body.get("method") or "tools/list"), body.get("params") or {})
                return self.reply(200, {"ok": True, **out})
            except Exception as err:
                return self.reply(400, {"ok": False, "error": str(err)})
        if path == "/studio/connector/pull":
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 512 * 1024:
                    raise ValueError("Invalid connector pull size")
                body = json.loads(self.rfile.read(size))
                prov = str(body.get("provider") or "").lower().strip()
                query = str(body.get("query") or "")
                token = str(body.get("token") or "")
                mcp_cfg = body.get("mcp") if isinstance(body.get("mcp"), dict) else None
                via = "direct-api"
                items = []
                # Prefer configured live MCP server when explicitly requested or configured for custom/MCP mode
                use_mcp = bool(mcp_cfg and (mcp_cfg.get("url") or mcp_cfg.get("command")) and (body.get("mode") == "mcp" or prov in {"custom", "notebooklm"}))
                if use_mcp:
                    via = "mcp"
                    labels = {"github": "GitHub", "notebooklm": "Google Notebook", "notion": "Notion", "figma": "Figma", "custom": "MCP"}
                    items = _mcp_auto_pull(prov, query, mcp_cfg, label=labels.get(prov, prov.title()))
                elif prov == "github":
                    items = _github_pull(query, token)
                elif prov == "notion":
                    items = _notion_pull(query, token)
                elif prov == "figma":
                    items = _figma_pull(query, token)
                elif prov == "notebooklm":
                    items = _notebooklm_pull(query, token, mcp_cfg)
                else:
                    raise ValueError(f"Unsupported provider: {prov or 'unknown'}")
                return self.reply(200, {"ok": True, "provider": prov, "via": via, "items": items})
            except Exception as err:
                return self.reply(400, {"ok": False, "error": str(err)})
        if path == "/studio/start":
            # Nothing big is fetched or installed unasked: a model that isn't on this Mac yet (gigabytes) or a missing
            # runtime (Homebrew install) needs {"download": true}, which the page sends only after the person agrees.
            need = setup_needed()
            if need and not self._wants_download():
                return self.reply(409, {"service": "infinite-canvas", "needsDownload": need, "active": ACTIVE_ID, "models": model_inventory()})
            start_model()
            return self.reply(200, {"service": "infinite-canvas", "active": ACTIVE_ID, "models": model_inventory()})
        if path == "/studio/stop":
            with MODEL_LOCK:
                USER_STOPPED = True
                SWITCH_GEN += 1
                READY.clear()
                START_ERROR = ""
                PROGRESS_TEXT = ""
                stop_download()
                stop_model()
            return self.reply(200, {"service": "infinite-canvas", "active": ACTIVE_ID, "status": "stopped", "models": model_inventory()})
        if path == "/studio/model":
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 4096:
                    raise ValueError("Invalid request size")
                body = json.loads(self.rfile.read(size))
                mid = str(body.get("id", "")).strip()
                if mid not in MODELS:
                    return self.reply(400, {"error": "Unknown local model"})
                if mid != ACTIVE_ID or START_ERROR or not (READY.is_set() and ENGINE and ENGINE.poll() is None):
                    ACTIVE_ID = mid
                    save_active_id(mid)
                    start_model(force=True)
                return self.reply(200, {"service": "infinite-canvas", "active": ACTIVE_ID, "status": "loading", "models": model_inventory()})
            except (ValueError, TypeError, KeyError, json.JSONDecodeError):
                return self.reply(400, {"error": "Invalid model switch request"})
        if path == "/studio/model/delete":
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 4096:
                    raise ValueError("Invalid request size")
                body = json.loads(self.rfile.read(size))
                mid = str(body.get("id", "")).strip()
                if mid not in MODELS:
                    return self.reply(400, {"error": "Unknown local model"})
                if mid == ACTIVE_ID:
                    return self.reply(409, {"error": "Switch away from this model before removing its files"})
                if MODELS[mid].get("runtime") == "mlx-vlm":
                    dest = mlx_weights_dir(MODELS[mid])
                    if dest.is_dir() and dest.resolve().parent == MODEL_DIR.resolve():
                        shutil.rmtree(dest)
                else:
                    for f in MODELS[mid]["files"]:
                        (MODEL_DIR / f["name"]).unlink(missing_ok=True)
                        (MODEL_DIR / (f["name"] + ".part")).unlink(missing_ok=True)
                return self.reply(200, {"active": ACTIVE_ID, "models": model_inventory()})
            except (ValueError, TypeError, KeyError, json.JSONDecodeError):
                return self.reply(400, {"error": "Invalid delete request"})
        if not READY.is_set() or not ENGINE or ENGINE.poll() is not None:
            return self.reply(503, {"error": "Local model is loading or offline"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 10 * 1024 * 1024:
                return self.reply(413, {"error": "Request too large"})
            if path == "/studio/transcribe":
                if IS_WINDOWS:
                    return self.reply(501, {"error": "Audio transcription isn't available on Windows yet."})
                if size > 3000000 or self.headers.get("Content-Type") != "audio/wav":
                    return self.reply(400, {"error": "Expected a 90-second mono WAV excerpt"})
                return self.reply(200, {"text": transcribe(self.rfile.read(size))})
            body = json.loads(self.rfile.read(size))
            # Vellum asks for JSON in words (grammar-constrained JSON is far slower in llama.cpp) and flags it
            # with "json": true, so such requests still get the lower temperature.
            is_json = body.get("json") is True or (
                isinstance(body.get("response_format"), dict) and body["response_format"].get("type") == "json_object")
            args = {
                "model": active_spec()["model"],
                "messages": body["messages"],
                "response_format": body["response_format"],
                "stream": True,
                "temperature": sampling_temperature(body.get("stance"), is_json),
                "top_p": 0.9,
                "presence_penalty": 0.35,
                "frequency_penalty": 0.25,
                "max_tokens": min(4600, int(body.get("max_tokens", 2400))),
            }
            if active_spec().get("thinking"):
                # a thinking model spends tokens before it answers; leave room so the answer isn't cut off
                args["max_tokens"] = min(8192, args["max_tokens"] + 4096)
            if is_json:
                # No repetition penalties for structured answers: JSON repeats its keys by design, and penalising
                # common words made Qwen3-VL 8B pick spaceless pieces ("in1947", "smugglingcigarettes").
                args.update({"presence_penalty": 0, "frequency_penalty": 0, "repeat_penalty": 1.0, "dry_multiplier": 0})
            if active_spec().get("runtime") == "mlx-vlm":
                # llama.cpp-only keys; mlx-vlm rejects unknown sampling fields on some versions.
                for key in ("repeat_penalty", "repeat_last_n", "dry_multiplier", "dry_allowed_length", "dry_penalty_last_n"):
                    args.pop(key, None)
                if not args.get("response_format"):
                    args.pop("response_format", None)
                # Must be the preloaded local path (or HF id), not the short display name.
                args["model"] = str(mlx_weights_dir(active_spec()))
            if not isinstance(args["messages"], list) or not 1 <= len(args["messages"]) <= 8:
                raise ValueError("Invalid request")
            request = Request(f"http://127.0.0.1:{MODEL_PORT}/v1/chat/completions", data=json.dumps(args).encode(),
                              headers={"Authorization": "Bearer " + MODEL_KEY, "Content-Type": "application/json"})
            with local_urlopen(request, timeout=240) as upstream:
                self.headers_for(200, "text/event-stream")
                self.end_headers()
                for line in upstream:
                    self.wfile.write(line)
                    self.wfile.flush()
        except (ConnectionResetError, BrokenPipeError):
            pass
        except HTTPError as err:
            self.reply(err.code, {"error": "Model could not complete this request"})
        except (ValueError, TypeError, KeyError):
            self.reply(400, {"error": "Invalid model request"})
        except (OSError, RuntimeError, subprocess.SubprocessError):
            self.reply(503, {"error": "Local model is unavailable"})


def open_studio():
    # Served from this server, not opened as a file: a file page sends Origin "null", which is never trusted.
    if SITE.is_file() and sys.platform == "darwin":
        subprocess.Popen(["open", f"http://127.0.0.1:{PORT}/"])
    elif SITE.is_file() and IS_WINDOWS:
        os.startfile(f"http://127.0.0.1:{PORT}/")


def main():
    global USER_STOPPED
    silent = "--serve" in sys.argv
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        with contextlib.suppress(Exception):
            with local_urlopen(f"http://127.0.0.1:{PORT}/studio/health", timeout=2) as res:
                health = json.load(res)
                if health.get("service") == "infinite-canvas":
                    if health.get("status") == "error":
                        wake = Request(f"http://127.0.0.1:{PORT}/studio/start", data=b"", headers={"X-Studio-Client": "canvas"})
                        with local_urlopen(wake, timeout=3):
                            pass
                    if not silent:
                        open_studio()
                    return
        raise
    if setup_needed():
        USER_STOPPED = True  # waits for the page's Start, where the person agrees to the download
    else:
        start_model()
    print(f"Local model · http://127.0.0.1:{PORT}/ · opening {SITE.name}", flush=True)
    if not silent:
        open_studio()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


def stop_engine(proc, wait=8):
    if not proc or proc.poll() is not None:
        return
    try:
        own_group = False
        with contextlib.suppress(OSError):
            own_group = os.getpgid(proc.pid) == proc.pid and proc.pid != os.getpgrp()
        if own_group:
            os.killpg(proc.pid, signal.SIGTERM)
        else:
            proc.terminate()
        try:
            proc.wait(timeout=wait)
        except subprocess.TimeoutExpired:
            if own_group:
                with contextlib.suppress(OSError):
                    os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
            with contextlib.suppress(subprocess.TimeoutExpired):
                proc.wait(timeout=3)
    except (OSError, ProcessLookupError):
        with contextlib.suppress(OSError, subprocess.TimeoutExpired):
            proc.kill()
            proc.wait(timeout=2)


def stop_model():
    global ENGINE
    stop_engine(ENGINE)
    ENGINE = None


if __name__ == "__main__":
    def closing(signum, frame):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, closing)
    if hasattr(signal, "SIGHUP"):  # not on Windows
        signal.signal(signal.SIGHUP, closing)
    atexit.register(stop_download)
    atexit.register(stop_model)
    main()
