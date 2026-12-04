#!/usr/bin/env python3
"""Windows paths of the local model launcher (Start Local Model.command), checkable on any OS.

- llama.cpp's Windows build is fetched only from the pinned address, checked against its digest, and unpacked inside
  the runtime folder (a zip that tries to write outside it is refused).
- The download ask says it's a direct download with its size, not Homebrew.
- A connector that is a .cmd/.bat file can't carry cmd.exe metacharacters in its arguments.
- On Windows itself, the connector dialog is a real system message box that defaults to No.

Run: python3 tests/test_windows_launcher.py
"""
import hashlib
import importlib.machinery
import importlib.util
import os
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.mkdtemp(prefix="vellum-win-"))
os.environ["VELLUM_MCP_ALLOW_FILE"] = str(TMP / "mcp-allowed.json")
os.environ["VELLUM_ASK_TIMEOUT_MS"] = "2000"


def load(name, path):
    loader = importlib.machinery.SourceFileLoader(name, str(path))
    spec = importlib.util.spec_from_loader(name, loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


studio = load("studio_local_win", ROOT / "Start Local Model.command")
fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  — {detail}"))
    fails += not ok


def make_zip(path, entries):
    with zipfile.ZipFile(path, "w") as z:
        for name, data in entries.items():
            z.writestr(name, data)
    return hashlib.sha256(path.read_bytes()).hexdigest()


# Run the Windows branch wherever this test runs, with the runtime folder in a temp dir.
studio.IS_WINDOWS = True
studio.WIN_RUNTIME_DIR = TMP / "runtime" / "llama.cpp"

# 1. The download ask names a direct download and its size
real_which = studio.shutil.which
studio.shutil.which = lambda name, *a, **k: None if name == "llama-server" else real_which(name, *a, **k)
need = studio.setup_needed()
check("the ask says llama.cpp is a direct download, with its size",
      need.get("runtime") == "llama.cpp" and need.get("runtimeVia") == "download" and need.get("runtimeBytes") == studio.WIN_RUNTIME["size"], need)

# 2. A good runtime zip is checked and unpacked; find_llama_server then finds it
good = TMP / "good.zip"
digest = make_zip(good, {"llama-server.exe": b"MZ fake", "ggml-base.dll": b"dll", "ggml-cpu-haswell.dll": b"dll"})
studio.WIN_RUNTIME = {"url": good.as_uri(), "sha256": digest, "size": good.stat().st_size}
try:
    exe = studio.install_windows_runtime()
    check("a matching download is unpacked into the runtime folder",
          Path(exe) == studio.WIN_RUNTIME_DIR / "llama-server.exe" and (studio.WIN_RUNTIME_DIR / "ggml-base.dll").is_file(), exe)
    check("and is found next time without downloading", studio.find_llama_server() == str(studio.WIN_RUNTIME_DIR / "llama-server.exe"))
    check("nothing is left half-written", not list(studio.WIN_RUNTIME_DIR.parent.glob("*.part")) and not (studio.WIN_RUNTIME_DIR.parent / "llama.cpp.new").exists())
except Exception as err:  # curl missing, etc.
    check("a matching download is unpacked into the runtime folder", False, repr(err))

# 3. A wrong digest is refused and leaves nothing behind
studio.WIN_RUNTIME = {"url": good.as_uri(), "sha256": "0" * 64, "size": 1}
try:
    studio.install_windows_runtime()
    check("a download with the wrong digest is refused", False)
except ValueError:
    check("a download with the wrong digest is refused", not list(studio.WIN_RUNTIME_DIR.parent.glob("*.part")))

# 4. A zip that writes outside the runtime folder is refused before anything is unpacked
evil = TMP / "evil.zip"
studio.WIN_RUNTIME = {"url": evil.as_uri(), "sha256": make_zip(evil, {"llama-server.exe": b"MZ", "../../escaped.txt": b"x"}), "size": 1}
try:
    studio.install_windows_runtime()
    check("a zip that writes outside the runtime folder is refused", False)
except ValueError:
    check("a zip that writes outside the runtime folder is refused", not (TMP / "escaped.txt").exists() and not (TMP / "runtime" / "escaped.txt").exists())

# 5. A .cmd connector can't smuggle cmd.exe metacharacters past the dialog
cmd_file = TMP / "connector.cmd"
cmd_file.write_text("@echo off\n")
asked = []
studio.ask_to_run = lambda shown: asked.append(shown) or True
for bad in ("a & calc", "a | more", "%PATH%", 'say "hi"', "line\nbreak", "^x", "a > out.txt"):
    try:
        studio.mcp_stdio_rpc(str(cmd_file), ["--flag", bad], {}, "tools/list", timeout=2)
        check(f"a .cmd connector refuses {bad!r}", False)
    except PermissionError:
        check(f"a .cmd connector refuses {bad!r}", not asked, asked)
studio.IS_WINDOWS = sys.platform == "win32"

# 6. On Windows itself: the dialog is a real message box, and an unanswered one is No
if sys.platform == "win32":
    check("an unanswered Windows dialog allows nothing", studio.ask_to_run_windows("python -c pass") is False)
    check("the system UI language is read", isinstance(studio._prefers_chinese(), bool))
    check("the model folder is in Local AppData", "AppData" in str(studio.MODEL_DIR) or os.environ.get("LOCALAPPDATA", "~") in str(studio.MODEL_DIR), studio.MODEL_DIR)
    check("PATH keeps its Windows separators", not os.environ["PATH"].startswith("/opt/homebrew"))
else:
    check("the Mac model folder is unchanged", sys.platform != "darwin" or "Library/Caches/InfiniteCanvas/models" in str(studio.MODEL_DIR))

print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
