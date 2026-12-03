"""The MLX model (Qwen3.5 9B on mlx-vlm) in Start Local Model.command: listed only where mlx-vlm is installed, never
needs llama.cpp, asks before downloading, and keeps its weights inside the model folder.

Run: python3 tests/test_local_mlx.py
"""
import importlib.machinery
import importlib.util
import os
import subprocess
import sys
import tempfile
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "Start Local Model.command"
MLX = "qwen3.5-9b-mlx-4bit"


def load(home):
    os.environ["HOME"] = str(home)
    loader = importlib.machinery.SourceFileLoader("launcher_" + home.name, str(SRC))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def main():
    real_home = os.environ.get("HOME", "")
    checks = []
    with tempfile.TemporaryDirectory() as plain, tempfile.TemporaryDirectory() as withmlx:
        a = load(Path(plain))
        checks.append(("without mlx-vlm the MLX model isn't listed", MLX not in a.MODELS))
        checks.append(("Qwen3-VL 4B stays for Macs with less memory", "qwen3-vl-4b" in a.MODELS))

        venv_py = Path(withmlx) / "Library/Caches/InfiniteCanvas/mlx-vlm-venv/bin/python"
        venv_py.parent.mkdir(parents=True)
        venv_py.write_text("")
        b = load(Path(withmlx))
        spec = b.MODELS.get(MLX) or {}
        checks.append(("with mlx-vlm installed it is listed", spec.get("runtime") == "mlx-vlm"))
        checks.append(("it is not the default", b.DEFAULT_MODEL_ID != MLX))
        b.ACTIVE_ID = MLX
        need = b.setup_needed()
        checks.append(("before its weights are here, starting asks first and names the size",
                       need.get("model") == spec.get("label") and need.get("bytes") == spec.get("bytes")))
        checks.append(("it never asks for llama.cpp", "runtime" not in need))
        inv = {m["id"]: m for m in b.model_inventory()}
        checks.append(("the model list shows it, not downloaded yet", MLX in inv and not inv[MLX].get("cached")))
        dest = b.mlx_weights_dir(spec)
        dest.mkdir(parents=True)
        (dest / "config.json").write_text("{}")
        (dest / "model.safetensors").write_text("")
        checks.append(("once weights are here nothing needs asking", b.setup_needed() == {} and b.is_cached(spec)))
        checks.append(("weights live inside the model folder", dest.parent == b.MODEL_DIR))
        try:
            b.mlx_weights_dir({"local_dir": "../escape"})
            ok = False
        except ValueError:
            ok = True
        checks.append(("a folder name that climbs out is refused", ok))
        proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"], start_new_session=True)
        b.stop_engine(proc, wait=3)
        checks.append(("stopping the engine stops its whole process group", proc.poll() is not None))
    os.environ["HOME"] = real_home
    for name, ok in checks:
        print(("PASS  " if ok else "FAIL  ") + name)
    if not all(ok for _, ok in checks):
        raise SystemExit(1)
    print("all passed")


if __name__ == "__main__":
    main()
