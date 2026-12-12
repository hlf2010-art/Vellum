// Vellum for Windows. The Windows twin of studio/macos-app/VellumApp.swift: a window with the system's WebView2,
// the same Vellum-Lumen.html served by the same Python services, started from a bundled Python.
//
// Security model, kept from the Mac app (PR 115):
// - The canvas is a plain page on http://127.0.0.1:8791. Tauri injects its IPC bridge into every page, but the app
//   defines no capability at all, so every command from any page is refused (CI checks this), and withGlobalTauri is
//   off. The services check Origin and a custom header themselves.
// - Only Vellum's own page loads in the window. Any other address opens in the default browser, never in here.
// - A connector command runs only after the person allows it in a system dialog (Start Local Model.command draws a
//   Windows message box there); nothing in this shell can approve one.
// - The Python services live in a Windows job object, so they and anything they start end when Vellum ends,
//   even if it crashes.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{self, File};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const UI_PORT: u16 = 8791;
const MODEL_PORT: u16 = 59631;
const IMAGE_PORT: u16 = 59639;

#[cfg(windows)]
mod job {
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    /// Everything assigned here is ended by Windows when the last handle closes, which is when Vellum exits.
    pub struct Job(HANDLE);
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    impl Job {
        pub fn new() -> Option<Self> {
            unsafe {
                let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if handle.is_null() {
                    return None;
                }
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let ok = SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    &info as *const _ as *const core::ffi::c_void,
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if ok == 0 {
                    CloseHandle(handle);
                    return None;
                }
                Some(Job(handle))
            }
        }

        pub fn adopt(&self, child: &Child) {
            unsafe {
                AssignProcessToJobObject(self.0, child.as_raw_handle() as HANDLE);
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

struct Services {
    children: Mutex<Vec<Child>>,
    #[cfg(windows)]
    job: Option<job::Job>,
}

impl Services {
    fn new() -> Self {
        Services {
            children: Mutex::new(Vec::new()),
            #[cfg(windows)]
            job: job::Job::new(),
        }
    }

    /// Start one Python service unless something already answers on its port (as the Mac app does).
    fn start(&self, python: &Path, script: &Path, args: &[&str], port: u16, cwd: &Path, log: &Path) {
        if port_in_use(port) || !script.is_file() {
            return;
        }
        let out = File::create(log).ok();
        let err = out.as_ref().and_then(|f| f.try_clone().ok());
        let mut cmd = Command::new(python);
        cmd.arg(script)
            .args(args)
            .current_dir(cwd)
            .stdin(Stdio::null())
            .stdout(out.map(Stdio::from).unwrap_or_else(Stdio::null))
            .stderr(err.map(Stdio::from).unwrap_or_else(Stdio::null))
            .env("PYTHONUTF8", "1")
            .env("PYTHONUNBUFFERED", "1")
            .env("PYTHONDONTWRITEBYTECODE", "1");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        if let Ok(child) = cmd.spawn() {
            #[cfg(windows)]
            if let Some(job) = &self.job {
                job.adopt(&child);
            }
            self.children.lock().unwrap().push(child);
        }
    }

    fn stop_all(&self) {
        for mut child in self.children.lock().unwrap().drain(..) {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn local_addr(port: u16) -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], port))
}

fn port_in_use(port: u16) -> bool {
    TcpStream::connect_timeout(&local_addr(port), Duration::from_millis(250)).is_ok()
}

/// True only when Vellum's own page server answers, so a stranger on port 8791 is never loaded as Vellum.
fn vellum_ui_up() -> bool {
    let Ok(mut stream) = TcpStream::connect_timeout(&local_addr(UI_PORT), Duration::from_millis(250)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    if write!(stream, "GET /app-health HTTP/1.0\r\nHost: 127.0.0.1:{UI_PORT}\r\n\r\n").is_err() {
        return false;
    }
    let mut reply = String::new();
    stream.read_to_string(&mut reply).is_ok() && reply.starts_with("HTTP/1.") && reply.contains("{\"ok\":true}")
}

fn canvas_url() -> Url {
    Url::parse(&format!("http://127.0.0.1:{UI_PORT}/Vellum-Lumen.html")).expect("static url")
}

/// Pages allowed inside the window: the splash (Tauri's own origin) and Vellum's page server.
fn stays_in_app(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => true,
        "about" => url.as_str() == "about:blank",
        "http" | "https" => match url.host_str() {
            Some("tauri.localhost") => true,
            Some("127.0.0.1") | Some("localhost") => url.port() == Some(UI_PORT),
            _ => false,
        },
        _ => false,
    }
}

fn open_outside(app: &tauri::AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

fn set_status(window: &WebviewWindow, text: &str) {
    let quoted = serde_json_string(text);
    let _ = window.eval(format!("window.setStatus&&window.setStatus({quoted})"));
}

fn serde_json_string(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Swap the splash for the canvas as soon as the page server answers; say so if it takes too long, and keep trying.
fn load_when_ready(window: WebviewWindow) {
    let started = Instant::now();
    let mut warned = false;
    loop {
        if vellum_ui_up() {
            set_status(&window, "Loading canvas…");
            let _ = window.navigate(canvas_url());
            return;
        }
        if !warned && started.elapsed() > Duration::from_secs(20) {
            warned = true;
            set_status(&window, "The local server did not start. Sympo keeps trying; its log is in %LOCALAPPDATA%\\Vellum\\logs.");
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn main() {
    tauri::Builder::default()
        // A second launch focuses the open window instead of starting a second set of services.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let root: PathBuf = app.path().resource_dir()?.join("app");
            // data folders keep the Vellum name (like the bundle id), so models and logs carry over a rename
            let logs = app.path().local_data_dir()?.join("Vellum").join("logs");
            let _ = fs::create_dir_all(&logs);

            let nav_app = app.handle().clone();
            let popup_app = app.handle().clone();
            let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()));
            // CI drives the real window through WebView2's DevTools port (smoke-windows.cjs). Only a process that can
            // already set this app's environment, and so could run code as this user anyway, can turn it on.
            if let Some(port) = std::env::var("VELLUM_DEVTOOLS_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
                builder = builder.additional_browser_args(&format!(
                    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"
                ));
            }
            let window = builder
                .title("Sympo")
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 640.0)
                .center()
                .background_color(tauri::window::Color(11, 12, 16, 255))
                .on_navigation(move |url| {
                    if stays_in_app(url) {
                        return true;
                    }
                    open_outside(&nav_app, url);
                    false
                })
                // Links that ask for a new window (target=_blank, window.open) open in the default browser.
                .on_new_window(move |url, _features| {
                    open_outside(&popup_app, &url);
                    tauri::webview::NewWindowResponse::Deny
                })
                .build()?;

            let services = Services::new();
            let python = root.join("python").join("python.exe");
            if !python.is_file() {
                set_status(&window, "Sympo's files are incomplete. Reinstall Sympo.");
            } else {
                services.start(&python, &root.join("studio/macos-app/serve_vellum.py"), &["--port", "8791"], UI_PORT, &root, &logs.join("page-server.log"));
                services.start(&python, &root.join("Start Local Model.command"), &["--serve"], MODEL_PORT, &root, &logs.join("local-model.log"));
                services.start(&python, &root.join("Start MOD WORK Image Service.command"), &[], IMAGE_PORT, &root, &logs.join("image-service.log"));
            }
            app.manage(services);
            std::thread::spawn(move || load_when_ready(window));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Sympo could not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(services) = app.try_state::<Services>() {
                    services.stop_all();
                }
            }
        });
}
