//! Android/iOS do not provide the desktop interactive shell environment.
use tauri::AppHandle;

pub struct PtyManager;

impl PtyManager {
    pub fn new() -> Self { Self }
    pub fn detect_default_shell() -> String { String::new() }
    pub async fn spawn(&self, _app: AppHandle, _session_id: String, _cols: u16, _rows: u16, _shell: Option<String>) -> Result<String, String> {
        Err("Local terminal is not supported on mobile. Open an SSH host instead.".into())
    }
    pub async fn write(&self, _session_id: &str, _data: &[u8]) -> Result<(), String> {
        Err("Local terminal is not supported on mobile.".into())
    }
    pub async fn resize(&self, _session_id: &str, _cols: u16, _rows: u16) -> Result<(), String> { Ok(()) }
    pub async fn kill(&self, _session_id: &str) -> Result<(), String> { Ok(()) }
    pub async fn kill_all(&self) {}
}
