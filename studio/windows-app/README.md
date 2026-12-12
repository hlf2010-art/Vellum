# Sympo for Windows

The Windows twin of `studio/macos-app`. The installer, program, window and splash say Sympo (`productName` in `src-tauri/tauri.conf.json`, kept equal to `APP_NAME` by `tests/app-name.cjs`); code, the identifier `ai.vellum.lumen` and data folders keep the Vellum name, so boards, models and logs carry over a rename. Same `Vellum-Lumen.html`, same Python services, same security model.

| | Mac (`studio/macos-app`) | Windows (this folder) |
|---|---|---|
| Window | Swift + WKWebView | Tauri 2 + WebView2 (built into Windows 10/11, Chromium-based) |
| Page server | `serve_vellum.py` on 8791 | the same file, same port |
| Python | the system's `/usr/bin/python3` | python.org's embeddable Python 3.12 inside the app (about 22 MB) |
| Local model | `llama-server` from Homebrew, Qwen3-VL GGUF | `llama-server` from llama.cpp's own Windows release (Vulkan build, falls back to CPU), the same GGUF files |
| Connector permission | native macOS dialog | native Windows message box (defaults to No, gives up after 90 s) |
| Installer | `.app`, ad-hoc signed | NSIS `.exe`, per user, no admin; not signed yet |

## Installing the unsigned build

The installer isn't code-signed yet (Mars, 2026-12-01: no budget for a certificate now), so the first time Windows shows
"Windows protected your PC". Choose **More info**, then **Run anyway**. It installs for the current user only, without admin.

安装包暂未签名，第一次打开时 Windows 会提示“Windows 已保护你的电脑”。点 **更多信息**，再点 **仍要运行**。只为当前用户安装，不需要管理员权限。

## Why Tauri

It reuses the page as is and ships about 30 MB instead of Electron's 150+ MB, because WebView2 comes with Windows. WebView2
is Chromium, the engine the test suites already drive. Electron would bundle a second Chromium for no gain here, and
pywebview + PyInstaller gets flagged by antivirus more often and gives less control over navigation.

## Build

CI does it on every pull request that touches the app (`.github/workflows/windows-app.yml`): it builds the installer,
installs it on a clean Windows runner, starts it, and drives the real window over WebView2's DevTools port
(`smoke-windows.cjs`). The installer and screenshots are the run's artifacts.

On a Windows machine with Rust, Node and Python:

```powershell
python studio/windows-app/stage_windows_app.py   # page + services + embedded Python into stage/app
cd studio/windows-app; npx @tauri-apps/cli@2 build
```

## Security (kept from PR 115)

- The canvas is `http://127.0.0.1:8791`. Tauri's IPC bridge is injected into every page, but the app defines no capability, so every command is refused (CI tries five, including opening a URL and a new window).
- Only Vellum's page loads in the window. Other addresses and `target=_blank` links open in the default browser.
- A stdio connector runs only after a system message box says Yes. A `.cmd`/`.bat` connector can't carry `& | < > ^ % !` or quotes,
  because cmd.exe would read them again.
- Nothing big downloads unasked: the page asks before the model (GBs) and llama.cpp (37 MB). Both are checked against pinned SHA-256 digests.
- The Python services sit in a Windows job object: they and anything they start end when Vellum ends, even after a crash.

## Where things live

- App: `%LOCALAPPDATA%\Sympo` (installed per user; builds before 2026-12-12 installed to `%LOCALAPPDATA%\Vellum`)
- Models and llama.cpp: `%LOCALAPPDATA%\Vellum\models`, `%LOCALAPPDATA%\Vellum\runtime`
- Service logs: `%LOCALAPPDATA%\Vellum\logs`
- Boards: WebView2's storage for `http://127.0.0.1:8791` (in `%LOCALAPPDATA%\ai.vellum.lumen`), plus backups in `~\Vellum Backups`.
  Uninstalling an old Vellum: leave "Delete the application data" unticked, it removes that folder, which Sympo uses too.

## Not yet

- **Code signing.** Unsigned, Windows SmartScreen says "Windows protected your PC" (More info, then Run anyway). Options, cheapest first:
  Azure Artifact Signing (formerly Trusted Signing, about $10 a month, identity check; individuals only in some countries),
  an OV certificate on a hardware key or cloud HSM (about $200 to $400 a year). EV no longer skips SmartScreen's reputation check.
  Mars decided on 2026-12-01 to ship unsigned for now and buy nothing; revisit before a public launch.
- **Auto-update.** Plan: Tauri's updater plugin, reading `latest.json` from GitHub Releases, updates signed with a free
  updater key (separate from code signing). Needs one repository secret.
- **Audio transcription** (whisper.cpp) and **image cutout** (Apple Vision) are Mac-only for now; on Windows the services answer that they aren't available.
- **Windows on ARM** runs the x64 build under emulation.
