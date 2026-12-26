#[cfg(target_os = "android")]
use tauri::{Emitter, Manager};

#[cfg(target_os = "android")]
struct Bridge(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
pub fn init() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("termsh-android")
        .setup(|app, api| {
            let handle = api.register_android_plugin("com.wworm92.termsh", "TermshBridgePlugin")?;
            app.manage(Bridge(handle));
            Ok(())
        })
        .build()
}

#[cfg(target_os = "android")]
fn call(app: &tauri::AppHandle, method: &str, data: serde_json::Value) -> Result<String, String> {
    let v: serde_json::Value = app.state::<Bridge>().0.run_mobile_plugin(method, data).map_err(|e| e.to_string())?;
    v.get("status").and_then(|v| v.as_str()).map(str::to_owned).ok_or("Missing Android response".into())
}

#[cfg(target_os = "android")]
pub fn sftp_root(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?.join("sftp-files");
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    root.canonicalize().map_err(|e| e.to_string())
}

#[cfg(target_os = "android")]
fn storage_info(app: &tauri::AppHandle) -> Result<(String, Option<std::path::PathBuf>), String> {
    let v: serde_json::Value = app.state::<Bridge>().0.run_mobile_plugin("storageStatus", serde_json::json!({})).map_err(|e| e.to_string())?;
    let status = v.get("status").and_then(|v| v.as_str()).ok_or("Missing storage status")?.to_owned();
    let path = if status == "granted" {
        let path = v.get("path").and_then(|v| v.as_str()).ok_or("Missing storage path")?;
        Some(std::path::Path::new(path).canonicalize().map_err(|e| e.to_string())?)
    } else { None };
    Ok((status, path))
}

#[cfg(target_os = "android")]
pub fn shared_sftp_root(app: &tauri::AppHandle) -> Result<Option<std::path::PathBuf>, String> {
    Ok(storage_info(app)?.1)
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn android_storage_status(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let (status, path) = storage_info(&app)?;
    let root = match path { Some(root) => root, None => sftp_root(&app)? };
    Ok(serde_json::json!({"status":status,"root":root}))
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn android_request_storage_access(app: tauri::AppHandle) -> Result<String, String> {
    call(&app, "requestStorageAccess", serde_json::json!({}))
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn android_storage_status() -> Result<serde_json::Value, String> { Err("Android only".into()) }

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn android_request_storage_access() -> Result<String, String> { Err("Android only".into()) }

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn android_install_update(app: tauri::AppHandle, version: String) -> Result<String, String> {
    use tokio::io::AsyncWriteExt;
    use std::sync::atomic::{AtomicBool, Ordering};
    static BUSY: AtomicBool = AtomicBool::new(false);
    if BUSY.swap(true, Ordering::AcqRel) { return Err("Update already in progress".into()); }
    struct Reset;
    impl Drop for Reset { fn drop(&mut self) { BUSY.store(false, Ordering::Release); } }
    let _reset = Reset;
    fn parse(s: &str) -> Option<(u32,u32,u32)> {
        let v: Vec<_> = s.split('.').map(str::parse::<u32>).collect::<Result<_,_>>().ok()?;
        if v.len() != 3 || v.iter().any(|n| *n > 9999) || s != format!("{}.{}.{}", v[0],v[1],v[2]) { return None; }
        Some((v[0],v[1],v[2]))
    }
    let target = parse(&version).ok_or("Invalid update version")?;
    let installed = parse(&app.package_info().version.to_string()).ok_or("Invalid installed version")?;
    if target <= installed { return Err("Update must be newer than the installed version".into()); }
    let status = call(&app, "prepareInstall", serde_json::json!({}))?;
    if status != "ready" { return Ok(status); }

    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .timeout(std::time::Duration::from_secs(600))
        .redirect(reqwest::redirect::Policy::custom(|a| {
            let host = a.url().host_str().unwrap_or("");
            if a.previous().len() < 8 && a.url().scheme() == "https" && (host == "github.com" || host == "githubusercontent.com" || host.ends_with(".githubusercontent.com")) { a.follow() } else { a.error("Unexpected update redirect") }
        }))
        .build().map_err(|e| e.to_string())?;
    let url = format!("https://github.com/WWWorm92/TermSH/releases/download/android-v{version}/TermSH-Android-arm64.apk");
    let mut response = client.get(url).send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
    const MAX: u64 = 150 * 1024 * 1024;
    let total = response.content_length().unwrap_or(0);
    if total > MAX { return Err("Update is too large".into()); }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("updates");
    tokio::fs::create_dir_all(&dir).await.map_err(|e| e.to_string())?;
    let name = format!("termsh-{version}.apk");
    let part = dir.join(format!("{name}.part"));
    let dest = dir.join(&name);
    let mut file = tokio::fs::File::create(&part).await.map_err(|e| e.to_string())?;
    let mut received = 0u64;
    let mut last = std::time::Instant::now();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        received += chunk.len() as u64;
        if received > MAX { return Err("Update exceeds size limit".into()); }
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        if last.elapsed().as_millis() >= 180 {
            let _ = app.emit("android-update-progress", serde_json::json!({"received": received, "total": total}));
            last = std::time::Instant::now();
        }
    }
    if received == 0 || (total > 0 && received != total) { return Err("Incomplete update download".into()); }
    file.sync_all().await.map_err(|e| e.to_string())?;
    drop(file);
    tokio::fs::rename(&part, &dest).await.map_err(|e| e.to_string())?;
    let _ = app.emit("android-update-progress", serde_json::json!({"received": received, "total": received}));
    call(&app, "installApk", serde_json::json!({"fileName": name, "version": version}))
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn android_import_sftp_file(app: tauri::AppHandle, uri: String) -> Result<String, String> {
    let root = sftp_root(&app)?;
    call(&app, "importFile", serde_json::json!({"uri": uri, "path": root}))
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn android_export_sftp_file(app: tauri::AppHandle, uri: String, path: String) -> Result<String, String> {
    let root = sftp_root(&app)?;
    let path = std::path::Path::new(&path).canonicalize().map_err(|e| e.to_string())?;
    if !path.starts_with(&root) || !path.is_file() { return Err("Select a local TermSH file".into()); }
    call(&app, "exportFile", serde_json::json!({"uri": uri, "path": path}))
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn android_install_update(_version: String) -> Result<String, String> { Err("Android only".into()) }
#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn android_import_sftp_file(_uri: String) -> Result<String, String> { Err("Android only".into()) }
#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn android_export_sftp_file(_uri: String, _path: String) -> Result<String, String> { Err("Android only".into()) }

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn android_remote_fullscreen(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    call(&app, "remoteFullscreen", serde_json::json!({"enabled": enabled})).map(|_| ())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn android_remote_fullscreen(enabled: bool) -> Result<(), String> { let _ = enabled; Err("Android only".into()) }
