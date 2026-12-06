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


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok or not detail else "  — " + detail))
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

# refinement: Whisper re-hears a finished piece with the board's words as its prompt; the server keeps SenseVoice's text
# when Whisper's looks wrong
from serve_vellum import REFINE_FILES, refine_pick, refine_prompt  # noqa: E402
check("refine: a better hearing of the same words is kept", refine_pick("copi和的部分也要放进去。", "Copilot和Critic的部分也要放进去。", "zh") == "Copilot和Critic的部分也要放进去。")
check("refine: words made up over silence are not", refine_pick("好的。", "好的。谢谢大家。", "zh") == "好的。" and refine_pick("今天讨论定价。", "Thank you.", "zh") == "今天讨论定价。")
check("refine: traditional characters come back simplified", refine_pick("设计同学周五之前出稿。", "設計同學週五之前出稿。", "zh") == "设计同学周五之前出稿。")
check("refine: unpunctuated Chinese borrows SenseVoice's punctuation",
      refine_pick("我想定十块，不对，应该是十二块。", "我想定10块不对应该是12块", "zh") == "我想定10块，不对，应该是12块。")
check("refine: in Chinese only English words and numbers are taken from Whisper",
      refine_pick("veum的the版周五上线。", "Vellum的Bull版周五上显.", "zh") == "Vellum的Bull版周五上线。")
check("refine: words Whisper adds to a piece cut mid-word are left out",
      refine_pick("上个月我们问了三十个用户。", "上个月我们问了30个用户,我们应该是在一起的。", "zh") == "上个月我们问了30个用户。"
      and refine_pick("我们之前定的方向b是先做ipad版。", "我们之前定的方向B是C,先做iPad版.", "zh") == "我们之前定的方向B是先做iPad版。")
check("refine: Chinese punctuation stays full-width, 1,000 keeps its comma",
      refine_pick("然后copi再给mars一个summary，好吗？", "然后Copilot再给Mars一个summary, 好吗?", "zh") == "然后Copilot再给Mars一个summary，好吗？"
      and refine_pick("花了1,000块。", "花了1,000块.", "zh") == "花了1,000块。")
check("refine: a Chinese word SenseVoice heard as English comes back", refine_pick("Anthropic the CEO曾经说过。", "Anthropic的CEO曾经说过", "zh") == "Anthropic的CEO曾经说过。")
check("refine: a much longer or shorter answer is not trusted", refine_pick("先做海外市场。", "先做海外市场，然后我们再讨论国内市场和定价的问题，还有很多别的事情要做。", "zh") == "先做海外市场。")
check("refine: the prompt names the board's words, nothing else",
      refine_prompt("zh", ["Copilot", "<script>", "Mac"]) == "以下是普通话的句子。可能提到 Copilot、script、Mac。" and refine_prompt("en", []) == "")
rdir = tmp / "refine"
for sub, files in (("sensevoice-int8", VOICE_FILES), ("whisper-turbo", REFINE_FILES)):
    (rdir / sub).mkdir(parents=True)
    for name, (_, size) in files.items():
        with open(rdir / sub / name, "wb") as f:
            f.truncate(size)
(rdir / "whisper-turbo" / ".vellum-ok").write_text("x")
rfake = tmp / "fake_refine_worker.py"
rfake.write_text(
    "import json,sys\n"
    "print(json.dumps({'ok':True,'ready':True}),flush=True)\n"
    "if len(sys.argv)>2: print(json.dumps({'warm':True}),flush=True)\n"
    "for line in sys.stdin:\n"
    "    req=json.loads(line)\n"
    "    if 'refine' in req:\n"
    "        if len(sys.argv)<3: print(json.dumps({'ok':False,'error':'refine not installed'}),flush=True); continue\n"
    "        p=req['refine']['prompt']; t='Copilot和Critic的部分也要放进去' if 'Copilot' in p else 'copi和的部分也要放进去'\n"
    "        print(json.dumps({'ok':True,'text':t,'ms':5},ensure_ascii=False),flush=True); continue\n"
    "    print(json.dumps({'ok':True,'text':'copi和的部分也要放进去。','lang':'zh','ms':3},ensure_ascii=False),flush=True)\n")
srv, base = start({"VELLUM_VOICE_DIR": str(rdir), "VELLUM_VOICE_WORKER": str(rfake), "VELLUM_VOICE_PYTHON": sys.executable, "VELLUM_VOICE_REFINE": "1"})
rown = {**own, "Origin": base}
try:
    call(base, "/voice/prepare", b"", rown)
    st = wait_state(base, "ready") or {}
    check("refine: with Whisper installed the engine says it can refine", st.get("refine") == "ready", str(st))
    from urllib.parse import quote
    hd = {**rown, "X-Voice-Base": quote("copi和的部分也要放进去。"), "X-Voice-Lang": "zh", "X-Voice-Terms": quote("Copilot,Critic,Mac")}
    code, body = call(base, "/voice/refine", wav(1), hd)
    check("refine: the board's words fix the names and keep the punctuation", code == 200 and body.get("text") == "Copilot和Critic的部分也要放进去。" and body.get("refined"), str(body))
    code, body = call(base, "/voice/refine", wav(1), {**hd, "X-Voice-Terms": ""})
    check("refine: no better hearing, SenseVoice's text stays", code == 200 and body.get("text") == "copi和的部分也要放进去。", str(body))
    check("refine: another site cannot use it", call(base, "/voice/refine", wav(1), {**hd, "Origin": "https://example.com"})[0] == 403)
finally:
    srv.kill()
srv, base = start({"VELLUM_VOICE_DIR": str(tmp / "voice"), "VELLUM_VOICE_WORKER": str(fake), "VELLUM_VOICE_PYTHON": sys.executable, "VELLUM_VOICE_REFINE": "0"})
try:
    call(base, "/voice/prepare", b"", {**own, "Origin": base})
    st = wait_state(base, "ready") or {}
    check("refine: where Whisper can't run (Intel, Windows) dictation still works unrefined", st.get("refine") == "unsupported"
          and call(base, "/voice/refine", wav(1), {**own, "Origin": base})[0] == 409, str(st))
finally:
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
