#!/usr/bin/env python3
"""Stage what the Windows app ships beside its exe: the page, the Python services and an embedded Python.

The Windows twin of steps 3/4 of studio/macos-app/build_vellum_app.sh. Writes studio/windows-app/stage/app/, which
tauri.conf.json bundles as the app's resources/app folder. Runs on any OS (CI runs it on Windows):

    python studio/windows-app/stage_windows_app.py
"""
import hashlib
import shutil
import sys
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
STAGE = HERE / "stage" / "app"
CACHE = HERE / ".cache"

# python.org's embeddable Python: no installer, no registry, about 11 MB. 3.12 is the newest line with Windows
# embeddable builds of the last bugfix release; the services only use the standard library.
PYTHON = {
    "url": "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip",
    "sha256": "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3",
}

TOP_FILES = ["Vellum-Lumen.html", "Start Local Model.command", "Start MOD WORK Image Service.command"]
SKIP_DIRS = {"__pycache__", "jobs", "macos-app", "windows-app", "cutout"}  # cutout needs Apple's Vision framework


def skip_file(name):
    return name.endswith(".pyc") or name.startswith("test_") or ".test." in name


def copy_studio():
    for src in (ROOT / "studio").rglob("*"):
        rel = src.relative_to(ROOT / "studio")
        if any(part in SKIP_DIRS for part in rel.parts) or not src.is_file() or skip_file(src.name):
            continue
        dest = STAGE / "studio" / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
    # the page server is shared with the Mac app and keeps its path, which its own APP_DIR depends on
    dest = STAGE / "studio" / "macos-app"
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / "studio" / "macos-app" / "serve_vellum.py", dest / "serve_vellum.py")


def fetch_python():
    CACHE.mkdir(exist_ok=True)
    zip_path = CACHE / PYTHON["url"].rsplit("/", 1)[1]
    if not zip_path.is_file():
        print("Downloading", PYTHON["url"])
        part = zip_path.with_suffix(".part")
        with urllib.request.urlopen(PYTHON["url"], timeout=120) as res, part.open("wb") as out:
            shutil.copyfileobj(res, out)
        part.replace(zip_path)
    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    if digest != PYTHON["sha256"]:
        zip_path.unlink()
        sys.exit(f"Embedded Python digest mismatch: {digest}")
    with zipfile.ZipFile(zip_path) as z:
        z.extractall(STAGE / "python")


def main():
    shutil.rmtree(STAGE.parent, ignore_errors=True)
    STAGE.mkdir(parents=True)
    for name in TOP_FILES:
        shutil.copy2(ROOT / name, STAGE / name)
    copy_studio()
    fetch_python()
    files = [p for p in STAGE.rglob("*") if p.is_file()]
    print(f"Staged {len(files)} files, {sum(p.stat().st_size for p in files) / 1e6:.1f} MB in {STAGE}")


if __name__ == "__main__":
    main()
