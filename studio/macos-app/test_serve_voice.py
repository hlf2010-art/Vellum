#!/usr/bin/env python3
"""Checks the local speech-to-text endpoints of serve_vellum.py with a stand-in worker (no packages, no download).

Run: python3 studio/macos-app/test_serve_voice.py
Real engine: VOICE_PYTHON=/path/to/venv/bin/python VOICE_MODEL=/path/to/sensevoice-dir VOICE_WAV=/path/to/clip.wav \
     python3 studio/macos-app/test_serve_voice.py
"""
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
fails = 0


def check(name, ok):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name)
    fails += not ok


def wav(seconds=1.0):
    n = int(16000 * seconds)
    return b"RIFF" + struct.pack("<I", 36 + n * 2) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 16000, 32000, 2, 16) \
        + b"data" + struct.pack("<I", n * 2) + b"\0\0" * n


def start(env):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = subprocess.Popen([sys.executable, str(HERE / "serve_vellum.py"), "--port", str(port)], env={**os.environ, **env},
                           stdout=subprocess.DEVNULL, stderr=None if os.environ.get("VOICE_DEBUG") else subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}"
    for _ in range(50):
        try:
            urllib.request.urlopen(base + "/app-health", timeout=1)
            break
        except OSError:
            time.sleep(0.1)
    return srv, base


def call(base, path, body=None, headers=None):
    req = urllib.request.Request(base + path, data=body, method="POST" if body is not None else "GET", headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read())
        except ValueError:
            return e.code, None


def wait_state(base, want, secs=10):
    st = None
    for _ in range(int(secs * 10)):
        st = call(base, "/voice/status")[1]
        if st and st["state"] == want:
            return st
        time.sleep(0.1)
    return st


tmp = Path(tempfile.mkdtemp())
from serve_vellum import VOICE_FILES  # noqa: E402

model = tmp / "voice" / "sensevoice-int8"
model.mkdir(parents=True)
for name, (_, size) in VOICE_FILES.items():
    with open(model / name, "wb") as f:  # sparse files of the right size stand in for the model
        f.truncate(size)
fake = tmp / "fake_worker.py"
fake.write_text(
    "import json,sys,os\n"
    "print(json.dumps({'ok':True,'ready':True}),flush=True)\n"
    "for line in sys.stdin:\n"
    "    req=json.loads(line); size=os.path.getsize(req['wav'])\n"
    "    if size<2000: print(json.dumps({'ok':False,'error':'too short'}),flush=True); continue\n"
    "    print(json.dumps({'ok':True,'text':'好的，%d bytes'%size,'lang':'zh','ms':3},ensure_ascii=False),flush=True)\n")

srv, base = start({"VELLUM_VOICE_DIR": str(tmp / "voice"), "VELLUM_VOICE_WORKER": str(fake), "VELLUM_VOICE_PYTHON": sys.executable})
own = {"Origin": base, "X-Studio-Client": "canvas", "Content-Type": "audio/wav"}
try:
    code, st = call(base, "/voice/status")
    check("status: installed model is reported, not loaded yet", code == 200 and st["available"] and st["state"] == "installed")
    check("another site cannot transcribe", call(base, "/voice/transcribe", wav(), {**own, "Origin": "https://example.com"})[0] == 403)
    check("missing client header is refused", call(base, "/voice/transcribe", wav(), {"Origin": base})[0] == 403)
    check("another site cannot start the engine", call(base, "/voice/prepare", b"", {"Origin": "http://127.0.0.1:1", "X-Studio-Client": "canvas"})[0] == 403)
    check("refused calls loaded nothing", call(base, "/voice/status")[1]["state"] == "installed")
    code, body = call(base, "/voice/transcribe", wav(), own)
    check("before it is loaded, a clip gets 503 and starts loading", code == 503 and body["state"] in ("preparing", "ready"))
    check("it becomes ready", (wait_state(base, "ready") or {}).get("state") == "ready")
    code, body = call(base, "/voice/transcribe", wav(2), own)
    check("a clip comes back as text", code == 200 and body["ok"] and body["text"].startswith("好的") and body["lang"] == "zh")
    check("not a WAV is refused", call(base, "/voice/transcribe", b"x" * 200, own)[0] == 400)
    import http.client
    c = http.client.HTTPConnection(base.split("//")[1], timeout=5)
    c.putrequest("POST", "/voice/transcribe")
    for k, v in {**own, "Content-Length": "4000100"}.items():
        c.putheader(k, v)
    c.endheaders()  # the length alone is refused before any audio is read
    check("too large is refused", c.getresponse().status == 413)
    c.close()
    code, body = call(base, "/voice/transcribe", wav(0.01), own)
    check("a clip the engine rejects says so and keeps the engine", code == 422 and body["ok"] is False
          and call(base, "/voice/transcribe", wav(1), own)[0] == 200)
    check("temporary audio files are removed", not list(Path(tempfile.gettempdir()).glob("vellum-voice-*.wav")))
    child = subprocess.run(["pgrep", "-f", str(fake)], capture_output=True, text=True).stdout.split()
    srv.terminate()
    srv.wait(timeout=5)
    time.sleep(0.5)
    alive = [p for p in child if subprocess.run(["kill", "-0", p], capture_output=True).returncode == 0]
    check("quitting the server stops the worker", bool(child) and not alive)
finally:
    if srv.poll() is None:
        srv.kill()

# a missing model is downloaded only on demand; with no network it ends in a plain error, never a hang
empty = tmp / "empty"
srv, base = start({"VELLUM_VOICE_DIR": str(empty), "VELLUM_VOICE_WORKER": str(fake), "VELLUM_VOICE_PYTHON": sys.executable,
                   "VELLUM_VOICE_HOSTS": "http://127.0.0.1:9 http://127.0.0.1:9"})
try:
    check("status: nothing installed", call(base, "/voice/status")[1]["state"] == "missing")
    call(base, "/voice/prepare", b"", {**own, "Origin": base})
    st = wait_state(base, "error", 30) or {}
    check("a failed download is an error with a reason", st.get("state") == "error" and "download" in st.get("error", ""))
    check("no half-downloaded model is left with a real name", not (empty / "sensevoice-int8" / "model.int8.onnx").exists())
finally:
    srv.kill()

real_py, real_model, real_wav = os.environ.get("VOICE_PYTHON"), os.environ.get("VOICE_MODEL"), os.environ.get("VOICE_WAV")
if real_py and real_model and real_wav:
    rdir = tmp / "real"
    rdir.mkdir()
    (rdir / "sensevoice-int8").symlink_to(Path(real_model).resolve())
    srv, base = start({"VELLUM_VOICE_DIR": str(rdir), "VELLUM_VOICE_PYTHON": real_py})
    try:
        own = {**own, "Origin": base}
        call(base, "/voice/prepare", b"", own)
        check("real engine loads", (wait_state(base, "ready", 60) or {}).get("state") == "ready")
        t = time.perf_counter()
        code, body = call(base, "/voice/transcribe", Path(real_wav).read_bytes(), own)
        print("real:", body, f"{(time.perf_counter() - t) * 1000:.0f} ms round trip")
        check("real engine answers with text", code == 200 and bool(body.get("text")))
    finally:
        srv.terminate()

if fails:
    raise SystemExit(1)
print("all passed")
