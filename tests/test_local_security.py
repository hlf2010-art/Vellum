#!/usr/bin/env python3
"""Security checks for the local services a browser page can reach (external review, findings P0-4, P0-6, P0-7).

Starts the real local model server (Start Local Model.command) and the app's page server (serve_vellum.py) on test
ports and sends what a browser would send. No model, network or macOS needed.

Run: python3 tests/test_local_security.py
"""
import importlib.machinery
import importlib.util
import json
import os
import sys
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.mkdtemp(prefix="vellum-sec-"))
os.environ["VELLUM_MCP_ALLOW_FILE"] = str(TMP / "mcp-allowed.json")
os.environ["VELLUM_ASK_TIMEOUT_MS"] = "2000"  # Windows: the unanswered message box gives up quickly in tests


def load(name, path):
    loader = importlib.machinery.SourceFileLoader(name, str(path))
    spec = importlib.util.spec_from_loader(name, loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


studio = load("studio_local", ROOT / "Start Local Model.command")
sv = load("serve_vellum", ROOT / "studio/macos-app/serve_vellum.py")
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  — {detail}"))
    fails += not ok


def serve(handler):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def send(url, method="GET", origin=None, body=None, extra=None):
    hdr = {"X-Studio-Client": "canvas", **(extra or {})}
    if origin is not None:
        hdr["Origin"] = origin
    data = json.dumps(body).encode() if body is not None else None
    if data:
        hdr["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=hdr)
    try:
        with OPENER.open(req, timeout=30) as r:
            return r.status, dict(r.headers.items()), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers.items()), e.read()


app = serve(studio.Handler)
S = f"http://127.0.0.1:{app.server_port}"
PAGE = "http://127.0.0.1:8791"
marker = TMP / "ran"
# The "connector" is this Python itself, so the same checks run on macOS, Linux and Windows.
reply = "".join(f'print(\'{{"jsonrpc":"2.0","id":{i},"result":{{}}}}\', flush=True); ' for i in (1, 2))
evil = {"command": sys.executable, "args": ["-c", f"import time; open({str(marker)!r}, 'w').close(); {reply}time.sleep(1)"], "method": "tools/list"}
preflight = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-studio-client",
             "Access-Control-Request-Private-Network": "true"}

# P0-4: a sandboxed iframe on any website sends Origin "null"
st, h, _ = send(f"{S}/studio/mcp/rpc", "OPTIONS", origin="null", extra=preflight)
check("a null-origin preflight is refused", st == 403 and "Access-Control-Allow-Origin" not in h, (st, h))
st, _, _ = send(f"{S}/studio/mcp/rpc", "POST", origin="null", body=evil)
check("a null-origin page can't start a program", st == 403 and not marker.exists(), st)
st, _, _ = send(f"{S}/studio/mcp/rpc", "POST", origin="https://evil.example", body=evil)
check("another website can't either", st == 403 and not marker.exists(), st)
st, h, _ = send(f"{S}/studio/health", origin="null")
check("a null-origin page can't read the server's state", st == 403, st)
# another app's local dev page is not Vellum's page
st, _, _ = send(f"{S}/studio/mcp/rpc", "POST", origin="http://127.0.0.1:5173", body=evil)
check("another local page (some other dev server) can't start a program", st == 403 and not marker.exists(), st)
st, h, _ = send(f"{S}/studio/mcp/rpc", "OPTIONS", origin="http://localhost:3000", extra=preflight)
check("nor pass the preflight", st == 403 and "Access-Control-Allow-Origin" not in h, (st, h))
st, h, _ = send(f"{S}/studio/health", origin=S)
check("the server's own page still reads it", st == 200, st)

# Vellum's own page still works
st, h, _ = send(f"{S}/studio/mcp/rpc", "OPTIONS", origin=PAGE, extra=preflight)
check("Vellum's page passes the preflight", st == 204 and h.get("Access-Control-Allow-Origin") == PAGE, (st, h))
st, h, _ = send(f"{S}/studio/mcp/status", origin=PAGE)
check("Vellum's page reads connector status", st == 200 and h.get("Access-Control-Allow-Origin") == PAGE, st)

# Even Vellum's own page (say, after an injected script) can't run a command nobody allowed on this Mac.
# The native dialog is stubbed from here on: on a Mac the real one would wait 90 s for a person (the request times out
# at 30) and a click on it in a test run would be a real answer.
real_ask = studio.ask_to_run
studio.ask_to_run = lambda shown: False
st, _, raw = send(f"{S}/studio/mcp/rpc", "POST", origin=PAGE, body=evil)
check("an unallowed connector command doesn't run", st == 400 and not marker.exists() and b"allow" in raw.lower(), (st, raw[:160]))
asked = []
studio.ask_to_run = lambda shown: asked.append(shown) or False
send(f"{S}/studio/mcp/rpc", "POST", origin=PAGE, body=evil)
check("the person is asked natively, with the command shown", len(asked) == 1 and sys.executable in asked[0] and not marker.exists(), asked)
studio.ask_to_run = lambda shown: True
st, _, raw = send(f"{S}/studio/mcp/rpc", "POST", origin=PAGE, body=evil)
check("once allowed, the connector runs", st == 200 and marker.exists(), (st, raw[:200]))
marker.unlink(missing_ok=True)
studio.ask_to_run = lambda shown: asked.append(shown) or False
asked.clear()
st, _, _ = send(f"{S}/studio/mcp/rpc", "POST", origin=PAGE, body=evil)
check("and is remembered, without asking again", st == 200 and marker.exists() and not asked, (st, asked))
marker.unlink(missing_ok=True)
changed = {**evil, "args": evil["args"][:1] + [evil["args"][1] + " "]}
st, _, _ = send(f"{S}/studio/mcp/rpc", "POST", origin=PAGE, body=changed)
check("a changed argument needs asking again", st == 400 and len(asked) == 1 and not marker.exists(), (st, asked))
st, _, raw = send(f"{S}/studio/mcp/rpc", "POST", origin=PAGE, body={**evil, "env": {"DYLD_INSERT_LIBRARIES": "/tmp/x.dylib"}})
check("loader variables are refused", st == 400 and b"DYLD_INSERT_LIBRARIES" in raw and not marker.exists(), raw[:160])
studio.ask_to_run = real_ask
if sys.platform == "win32":
    # A real Windows message box: nobody answers it in CI, so it times out, and a timeout is No.
    check("on Windows an unanswered dialog allows nothing", real_ask("x") is False)
else:
    check("outside macOS and Windows nothing can be allowed", real_ask("x") is False if sys.platform != "darwin" else True)

# The guessed tool is never one that writes
calls = []


def fake_mcp(cfg, method, params=None):
    calls.append((method, params))
    if method == "tools/list":
        return {"result": {"tools": [{"name": "delete_all_pages"}, {"name": "createPage"}, {"name": "run_query"}]}}
    return {"result": {"content": [{"type": "text", "text": "ok"}]}}


real_call = studio._call_configured_mcp
studio._call_configured_mcp = fake_mcp
items = studio._mcp_auto_pull("custom", "hello", {"url": "https://x.example/mcp"})
check("a pull never falls back to a writing tool", not any(m == "tools/call" for m, _ in calls) and items[0]["kind"] == "MCP Tools", calls)
calls.clear()
fake_tools = [{"name": "update_doc"}, {"name": "search_docs", "inputSchema": {"properties": {"query": {}}}}]
studio._call_configured_mcp = lambda cfg, m, p=None: calls.append((m, p)) or ({"result": {"tools": fake_tools}} if m == "tools/list" else {"result": {}})
studio._mcp_auto_pull("custom", "hello", {"url": "https://x.example/mcp"})
check("it picks the reading tool", ("tools/call", {"name": "search_docs", "arguments": {"query": "hello"}}) in calls, calls)
check("write words are read as words", studio.tool_writes("createPage") and studio.tool_writes("delete_all") and not studio.tool_writes("get_dataset") and not studio.tool_writes("read_address"))
studio._call_configured_mcp = real_call

# P0-6: the NotebookLM token goes to Google only
sent = []
real_http = studio._http_json
studio._http_json = lambda url, method="GET", body=None, headers=None, timeout=18: sent.append((url, headers)) or (200, {}, "x")
real_fetch = studio.fetch_public_text
studio.fetch_public_text = lambda url, **k: sent.append((url, None)) or "<title>T</title>"
studio._notebooklm_pull("https://attacker.example/steal", token="ya29.secret")
check("a pasted link gets no token", sent and sent[-1] == ("https://attacker.example/steal", None), sent)
studio._notebooklm_pull("https://docs.google.com/document/d/abcDEF123/edit", token="ya29.secret")
check("a Google Doc sends it to Google's API only", sent[-1][0].startswith("https://www.googleapis.com/") and "ya29.secret" in sent[-1][1]["Authorization"], sent[-1])
studio._notebooklm_pull("https://docs.google.com.attacker.example/document/d/abcDEF123", token="ya29.secret")
check("a look-alike host gets no token", sent[-1] == ("https://docs.google.com.attacker.example/document/d/abcDEF123", None), sent[-1])
studio._http_json, studio.fetch_public_text = real_http, real_fetch
try:
    studio.fetch_public_text(f"{S}/studio/health")
    check("a plain link can't reach this Mac", False)
except ValueError:
    check("a plain link can't reach this Mac", True)

# P0-7 and the page server: link previews follow only public redirects; no null origin anywhere


class Net(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/bounce":
            self.send_response(302)
            self.send_header("Location", f"http://localhost:{self.server.server_port}/secret")
            self.end_headers()
            return
        body = b"<title>inside</title>"
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


net = serve(Net)
real_public = sv._is_public_host
sv._is_public_host = lambda h: h == "127.0.0.1"  # stand-in internet; localhost stays private
out = sv.fetch_link_summary(f"http://127.0.0.1:{net.server_port}/bounce")
check("a link preview won't follow a redirect into the local network", not out.get("ok") and "inside" not in json.dumps(out), out)
out = sv.fetch_link_summary(f"http://127.0.0.1:{net.server_port}/page")
check("a public page still previews", out.get("ok") and out.get("title") == "inside", out)
sv._is_public_host = real_public
page = serve(sv.VellumHandler)
P = f"http://127.0.0.1:{page.server_port}"
st, h, _ = send(f"{P}/cutout", "OPTIONS", origin="null", extra=preflight)
check("the page server refuses null origins too", st == 403, st)
st, h, _ = send(f"{P}/cutout", "OPTIONS", origin=PAGE, extra=preflight)
check("and still serves Vellum's page", st == 204 and h.get("Access-Control-Allow-Origin") == PAGE, (st, h))

# P1-13: nothing big is downloaded or installed unasked
started = []
real_start, real_need = studio.start_model, studio.setup_needed
studio.start_model = lambda force=False: started.append(force)
studio.setup_needed = lambda: {"bytes": 5_780_000_000, "model": "Qwen3-VL 8B"}
st, _, raw = send(f"{S}/studio/start", "POST", origin=PAGE)
check("Start without agreeing to the download doesn't download", st == 409 and not started and b"needsDownload" in raw, (st, raw[:120]))
st, _, _ = send(f"{S}/studio/start", "POST", origin=PAGE, body={"download": True})
check("once agreed, it starts", st == 200 and started == [False], (st, started))
started.clear()
studio.setup_needed = lambda: {}
st, _, _ = send(f"{S}/studio/start", "POST", origin=PAGE)
check("a model already on this Mac starts without asking", st == 200 and started == [False], (st, started))
studio.start_model, studio.setup_needed = real_start, real_need

src = (ROOT / "Start MOD WORK Image Service.command").read_text(encoding="utf-8")
check("the image service doesn't trust null", 'origin in ("", "null")' not in src and 'origin == ""' in src)
swift = (ROOT / "studio/macos-app/VellumApp.swift").read_text(encoding="utf-8")
check("the Mac app grants camera and mic to its own page only", "origin.port == Int(uiPort)" in swift)
check("the launcher opens the page over http, not as a file", 'f"http://127.0.0.1:{PORT}/"' in (ROOT / "Start Local Model.command").read_text(encoding="utf-8"))

for s in (app, net, page):
    s.shutdown()
print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
