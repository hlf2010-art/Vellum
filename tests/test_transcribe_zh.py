"""Local speech-to-text (Start Local Model.command) writes Mandarin in simplified characters.

whisper.cpp's base model often answers Mandarin in traditional characters. transcribe() passes a
simplified-Chinese prompt; language detection runs before the prompt, so English stays English.

Run: python3 tests/test_transcribe_zh.py
Optional real check: WHISPER_CLI=/path/to/whisper-cli WHISPER_MODEL=/path/to/ggml-base-q5_1.bin \
     ZH_WAV=/path/to/mandarin.wav EN_WAV=/path/to/english.wav python3 tests/test_transcribe_zh.py
"""
import ast
import hashlib
import os
import shutil
import stat
import subprocess
import tempfile
import threading
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "Start Local Model.command"
TRADITIONAL = set("為們個這說對會時來國學發樣還過現義認絕實麼沒當裡後問題")


def load(model_dir, path_env):
    tree = ast.parse(SRC.read_text(encoding="utf-8"))
    keep = [n for n in tree.body
            if (isinstance(n, ast.Assign) and any(getattr(t, "id", "") in ("speech_lock", "ZH_HANS_PROMPT") for t in n.targets))
            or (isinstance(n, ast.FunctionDef) and n.name == "transcribe")]
    ns = {"threading": threading, "shutil": shutil, "subprocess": subprocess, "hashlib": hashlib,
          "tempfile": tempfile, "Path": Path, "MODEL_DIR": Path(model_dir)}
    exec(compile(ast.Module(body=keep, type_ignores=[]), str(SRC), "exec"), ns)
    os.environ["PATH"] = path_env + os.pathsep + os.environ.get("PATH", "")
    return ns


def main():
    checks = []
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "ggml-base-q5_1.bin").write_bytes(b"x")
        log = tmp / "args.txt"
        fake = tmp / "whisper-cli"
        fake.write_text("#!/bin/sh\nprintf '%s\\n' \"$@\" > " + str(log) + "\n"
                        "while [ $# -gt 0 ]; do if [ \"$1\" = -of ]; then echo 好的 > \"$2.txt\"; fi; shift; done\n")
        fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
        ns = load(tmp, str(tmp))
        out = ns["transcribe"](b"RIFF")
        args = log.read_text(encoding="utf-8").split("\n")
        checks += [
            ("the prompt asks for simplified Mandarin", ns["ZH_HANS_PROMPT"] == "以下是普通话的句子。"),
            ("whisper-cli gets --prompt with it", "--prompt" in args and args[args.index("--prompt") + 1] == ns["ZH_HANS_PROMPT"]),
            ("language is still detected automatically", "-l" in args and args[args.index("-l") + 1] == "auto"),
            ("the text comes back", out == "好的"),
        ]

    cli, model = os.environ.get("WHISPER_CLI"), os.environ.get("WHISPER_MODEL")
    if cli and model and os.environ.get("ZH_WAV") and os.environ.get("EN_WAV"):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "ggml-base-q5_1.bin").symlink_to(Path(model).resolve())
            ns = load(tmp, str(Path(cli).resolve().parent))
            zh = ns["transcribe"](Path(os.environ["ZH_WAV"]).read_bytes())
            en = ns["transcribe"](Path(os.environ["EN_WAV"]).read_bytes())
            print("zh:", zh)
            print("en:", en)
            checks += [
                ("real Mandarin clip: no traditional characters", zh and not (set(zh) & TRADITIONAL)),
                ("real English clip stays English", en and en.isascii()),
            ]

    for name, ok in checks:
        print(("PASS  " if ok else "FAIL  ") + name)
    if not all(ok for _, ok in checks):
        raise SystemExit(1)
    print("all passed")


if __name__ == "__main__":
    main()
