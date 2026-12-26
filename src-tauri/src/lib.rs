pub mod ai;
mod android_bridge;
pub mod biometric;
pub mod commands;
pub mod db;
#[cfg(not(mobile))]
pub mod pty;
#[cfg(mobile)]
#[path = "pty/mobile.rs"]
pub mod pty;
pub mod sftp;
pub mod ssh;
pub mod sshkey;
pub mod tunnel;
pub mod vault;

use commands::AppState;
use db::Database;
use pty::PtyManager;
use sftp::SftpManager;
use ssh::SessionManager;
use std::sync::Arc;
use tauri::Manager;
use tunnel::TunnelManager;
use vault::VaultManager;
#[cfg(not(mobile))]
use tauri_plugin_updater::UpdaterExt;


// Probe only explicitly configured host endpoints. TCP reachability is not authentication.
#[tauri::command]
async fn probe_remote_ports(address: String, ports: Vec<u16>) -> Result<Vec<(u16, bool)>, String> {
    use std::time::Duration;
    use tokio::{net::TcpStream, time::timeout};
    if address.trim().is_empty() || ports.len() > 16 || ports.contains(&0) {
        return Err("Invalid host or ports".into());
    }
    let address = address.trim().trim_start_matches('[').trim_end_matches(']').to_owned();
    let results = futures_util::future::join_all(ports.into_iter().map(|port| {
        let address = address.clone();
        async move {
            let reachable = matches!(timeout(Duration::from_secs(2), TcpStream::connect((address.as_str(), port))).await, Ok(Ok(_)));
            (port, reachable)
        }
    })).await;
    Ok(results)
}

// Identify common remote desktop protocols without sending credentials.
#[tauri::command]
async fn identify_remote_desktop(address: String, port: u16, protocol: String) -> Result<bool, String> {
    use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpStream, time::timeout};
    use std::time::Duration;
    if address.trim().is_empty() || port == 0 || !matches!(protocol.as_str(), "vnc" | "rdp") {
        return Err("Invalid endpoint or protocol".into());
    }
    let address = address.trim().trim_start_matches('[').trim_end_matches(']');
    let result = timeout(Duration::from_secs(3), async {
        let mut stream = TcpStream::connect((address, port)).await?;
        if protocol == "vnc" {
            let mut banner = [0u8; 12];
            stream.read_exact(&mut banner).await?;
            return Ok::<bool, std::io::Error>(banner.starts_with(b"RFB ") && banner[7] == b'.' && banner[11] == b'\n' && banner[4..7].iter().chain(banner[8..11].iter()).all(|b| b.is_ascii_digit()));
        }
        // TPKT / X.224 connection request with TLS and CredSSP negotiation.
        stream.write_all(&[3,0,0,19,14,0xe0,0,0,0,0,0,1,0,8,0,3,0,0,0]).await?;
        let mut header = [0u8; 4];
        stream.read_exact(&mut header).await?;
        let len = u16::from_be_bytes([header[2], header[3]]) as usize;
        if header[0] != 3 || header[1] != 0 || !(11..=4096).contains(&len) {
            return Ok(false);
        }
        let mut body = vec![0u8; len - 4];
        stream.read_exact(&mut body).await?;
        Ok(body[1] == 0xd0)
    }).await;
    Ok(matches!(result, Ok(Ok(true))))
}

// VNC transport: raw TCP through Tauri IPC, usable from desktop and mobile WebViews.
#[cfg(not(target_os = "android"))]
#[derive(Debug, serde::Deserialize, serde::Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(crate) enum RdpInput {
    Move { x: u16, y: u16 },
    Button { x: u16, y: u16, button: u8, down: bool },
    Wheel { x: u16, y: u16, units: i16, vertical: bool },
    Key { scan: u16, down: bool },
    Unicode { codepoint: u32, down: bool },
    ReleaseAll,
    Rendering { enabled: bool },
}

type RdpFrameSlot = Arc<tokio::sync::Mutex<Option<(u32, Vec<u8>)>>>;

#[cfg(target_os = "android")]
pub(crate) use termsh_rdp_engine::InputEvent as RdpInput;

struct RdpProcess {
    #[cfg(not(target_os = "android"))]
    cancel: tokio::sync::oneshot::Sender<()>,
    #[cfg(not(target_os = "android"))]
    input: tokio::sync::mpsc::Sender<Vec<RdpInput>>,
    #[cfg(target_os = "android")]
    input: std::sync::mpsc::SyncSender<Vec<RdpInput>>,
    frame: RdpFrameSlot,
}

#[derive(Default)]
pub(crate) struct RdpProcesses(tokio::sync::Mutex<std::collections::HashMap<String, RdpProcess>>);

impl RdpProcesses {
    pub(crate) async fn take_frame(&self, id: &str, after: u32) -> Result<Vec<u8>, String> {
        let slot = self.0.lock().await.get(id).map(|p| p.frame.clone()).ok_or("RDP session closed")?;
        let frame = slot.lock().await;
        Ok(match frame.as_ref() {
            Some((sequence, packet)) if *sequence != after => packet.clone(),
            _ => Vec::new(),
        })
    }
    pub(crate) async fn send(&self, id: &str, events: Vec<RdpInput>) -> Result<(), String> {
        if events.is_empty() || events.len() > 128 { return Err("Invalid RDP input batch".into()); }
        let sender = self.0.lock().await.get(id).map(|p| p.input.clone()).ok_or("RDP session closed")?;
        sender.try_send(events).map_err(|e| e.to_string())
    }
}

fn rdp_frame_packet(width: u64, height: u64, bytes: u64) -> std::io::Result<Vec<u8>> {
    if width == 0 || height == 0 || width > 8192 || height > 8192
        || bytes == 0 || bytes > 67_108_864
        || width.checked_mul(height).and_then(|n| n.checked_mul(4)) != Some(bytes) {
        return Err(std::io::Error::other("Invalid RDP frame"));
    }
    let mut packet = vec![0u8; bytes as usize + 12];
    packet[..4].copy_from_slice(&(width as u32).to_le_bytes());
    packet[4..8].copy_from_slice(&(height as u32).to_le_bytes());
    Ok(packet)
}

#[cfg(test)]
mod rdp_frame_tests {
    use super::*;
    #[test]
    fn validates_binary_frame_header() {
        let packet = rdp_frame_packet(1280, 720, 1280 * 720 * 4).unwrap();
        assert_eq!(&packet[..4], &1280u32.to_le_bytes());
        assert_eq!(&packet[4..8], &720u32.to_le_bytes());
        assert_eq!(packet.len(), 1280 * 720 * 4 + 12);
        assert!(rdp_frame_packet(1280, 720, 1).is_err());
        assert!(rdp_frame_packet(0, 720, 0).is_err());
        assert!(rdp_frame_packet(u64::MAX, 720, 4).is_err());
    }
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
async fn rdp_open(app: tauri::AppHandle, state: tauri::State<'_, RdpProcesses>, id: String, address: String, port: u16, username: String, password: String, fingerprint: Option<String>) -> Result<(), String> {
    use tauri::Emitter;
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt};
    use std::process::Stdio;
    if uuid::Uuid::parse_str(&id).is_err() || port == 0 { return Err("Invalid session".into()); }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name(if cfg!(windows) { "termsh-rdp-engine.exe" } else { "termsh-rdp-engine" });
    let mut sessions = state.0.lock().await;
    if sessions.len() >= 8 || sessions.contains_key(&id) { return Err("Session limit or duplicate".into()); }
    let mut command = tokio::process::Command::new(exe);
    #[cfg(windows)]
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true).spawn().map_err(|e| e.to_string())?;
    let mut input = child.stdin.take().ok_or("Missing stdin")?;
    let output = child.stdout.take().ok_or("Missing stdout")?;
    let request = serde_json::json!({"host":address,"port":port,"username":username,"password":password,"fingerprint":fingerprint});
    input.write_all(format!("{}\n", request).as_bytes()).await.map_err(|e| e.to_string())?;
    let (cancel, cancelled) = tokio::sync::oneshot::channel();
    let (input_tx, mut input_rx) = tokio::sync::mpsc::channel::<Vec<RdpInput>>(32);
    let frame: RdpFrameSlot = Arc::new(tokio::sync::Mutex::new(None));
    sessions.insert(id.clone(), RdpProcess { cancel, input: input_tx, frame: frame.clone() });
    drop(sessions);
    tauri::async_runtime::spawn(async move {
        let mut reader = tokio::io::BufReader::new(output);
        let work = async {
            let mut sequence = 0u32;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).await? == 0 { break; }
                let mut event: serde_json::Value = serde_json::from_str(&line).map_err(std::io::Error::other)?;
                if event["event"] == "frame" {
                    let width = event["width"].as_u64().unwrap_or(0);
                    let height = event["height"].as_u64().unwrap_or(0);
                    let n = event["bytes"].as_u64().unwrap_or(0);
                    let mut packet = rdp_frame_packet(width, height, n)?;
                    reader.read_exact(&mut packet[12..]).await?;
                    sequence = sequence.wrapping_add(1).max(1);
                    packet[8..12].copy_from_slice(&sequence.to_le_bytes());
                    // Replace, rather than queue, snapshots. The renderer pulls
                    // the latest frame as a binary IPC response when ready.
                    *frame.lock().await = Some((sequence, packet));
                    continue;
                }
                event["id"] = serde_json::Value::String(id.clone());
                let _ = app.emit("rdp-event", event);
            }
            Ok::<(), std::io::Error>(())
        };
        let write_input = async {
            while let Some(events) = input_rx.recv().await {
                let mut data = serde_json::to_vec(&events).map_err(std::io::Error::other)?;
                data.push(b'\n');
                input.write_all(&data).await?;
            }
            Ok::<(), std::io::Error>(())
        };
        tokio::select! {
            result = work => { if let Err(e) = result { let _ = app.emit("rdp-event", serde_json::json!({"id":id,"event":"error","message":e.to_string()})); } },
            result = write_input => { if let Err(e) = result { let _ = app.emit("rdp-event", serde_json::json!({"id":id,"event":"error","message":e.to_string()})); } },
            _ = cancelled => {}
        }
        let _ = child.kill().await;
        app.state::<RdpProcesses>().0.lock().await.remove(&id);
        let _ = app.emit("rdp-event", serde_json::json!({"id":id,"event":"closed"}));
    });
    Ok(())
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn rdp_open(app: tauri::AppHandle, state: tauri::State<'_, RdpProcesses>, id: String, address: String, port: u16, username: String, password: String, fingerprint: Option<String>) -> Result<(), String> {
    use tauri::Emitter;
    use termsh_rdp_engine::{Frame, Output, Request};
    if uuid::Uuid::parse_str(&id).is_err() || port == 0 { return Err("Invalid session".into()); }
    let mut sessions = state.0.lock().await;
    if sessions.len() >= 8 || sessions.contains_key(&id) { return Err("Session limit or duplicate".into()); }
    let (input, rx) = std::sync::mpsc::sync_channel(32);
    let frame: RdpFrameSlot = Arc::new(tokio::sync::Mutex::new(None));
    struct Sink { app: tauri::AppHandle, id: String, slot: RdpFrameSlot, sequence: std::sync::atomic::AtomicU32 }
    impl std::fmt::Debug for Sink {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.write_str("Android RDP sink") }
    }
    impl Output for Sink {
        fn control(&self, mut event: serde_json::Value) {
            event["id"] = serde_json::Value::String(self.id.clone());
            let _ = self.app.emit("rdp-event", event);
        }
        fn frame(&self, frame: Frame) -> bool {
            let Ok(mut slot) = self.slot.try_lock() else { return false; };
            let Ok(mut packet) = rdp_frame_packet(frame.width.into(), frame.height.into(), frame.pixels.len() as u64) else { return false; };
            let sequence = self.sequence.fetch_add(1, std::sync::atomic::Ordering::Relaxed).wrapping_add(1);
            packet[8..12].copy_from_slice(&sequence.to_le_bytes());
            packet[12..].copy_from_slice(&frame.pixels);
            *slot = Some((sequence, packet));
            true
        }
    }
    let sink = Arc::new(Sink { app: app.clone(), id: id.clone(), slot: frame.clone(), sequence: 0.into() });
    sessions.insert(id.clone(), RdpProcess { input, frame: frame.clone() });
    drop(sessions);
    let worker_id = id.clone();
    let result = std::thread::Builder::new().name("termsh-rdp".into()).spawn(move || {
        let request = Request { host: address, port, username, password, domain: None, fingerprint, width: Some(960), height: Some(540), fps: Some(20) };
        let result = termsh_rdp_engine::connect(request, rx, sink.clone());
        if let Err(error) = result { sink.control(serde_json::json!({"event":"error","message":format!("{error:#}")})); }
        let state = app.state::<RdpProcesses>();
        let mut sessions = state.0.blocking_lock();
        if sessions.get(&worker_id).is_some_and(|p| Arc::ptr_eq(&p.frame, &frame)) { sessions.remove(&worker_id); }
        drop(sessions);
        sink.control(serde_json::json!({"event":"closed"}));
    });
    if let Err(e) = result { state.0.lock().await.remove(&id); return Err(e.to_string()); }
    Ok(())
}

#[tauri::command]
async fn rdp_close(state: tauri::State<'_, RdpProcesses>, id: String) -> Result<(), String> {
    if let Some(process) = state.0.lock().await.remove(&id) {
        #[cfg(not(target_os = "android"))]
        let _ = process.cancel.send(());
        #[cfg(target_os = "android")]
        drop(process);
    }
    Ok(())
}

pub(crate) struct VncSocket {
    reader: tokio::sync::Mutex<tokio::net::tcp::OwnedReadHalf>,
    writer: tokio::sync::Mutex<tokio::net::tcp::OwnedWriteHalf>,
    closed: tokio::sync::watch::Sender<bool>,
}
#[derive(Default)]
pub(crate) struct VncTransport(tokio::sync::Mutex<std::collections::HashMap<String, Arc<VncSocket>>>);

impl VncTransport {
    pub(crate) async fn read(&self, id: &str) -> Result<Vec<u8>, String> {
        use tokio::io::AsyncReadExt;
        let socket = self.0.lock().await.get(id).cloned().ok_or("Session closed")?;
        let mut stop = socket.closed.subscribe();
        if *stop.borrow() { return Ok(vec![1]); }
        let mut reader = socket.reader.lock().await;
        if *stop.borrow() { return Ok(vec![1]); }
        // One in-flight binary read supplies backpressure; RFB packets cannot be dropped.
        let mut packet = vec![0u8; 256 * 1024 + 1];
        tokio::select! {
            result = tokio::time::timeout(std::time::Duration::from_secs(2), reader.read(&mut packet[1..])) => {
                match result {
                    Ok(Ok(0)) => Ok(vec![1]),
                    Ok(Ok(n)) => { packet.truncate(n + 1); Ok(packet) },
                    Ok(Err(e)) => Err(e.to_string()),
                    Err(_) => Ok(vec![2]),
                }
            },
            _ = stop.changed() => Ok(vec![1]),
        }
    }
}

#[tauri::command]
async fn vnc_transport_open(state: tauri::State<'_, VncTransport>, address: String, port: u16, id: String) -> Result<String, String> {
    if port == 0 || address.trim().is_empty() { return Err("Invalid endpoint".into()); }
    uuid::Uuid::parse_str(&id).map_err(|_| "Invalid session ID".to_string())?;
    let stream = tokio::time::timeout(std::time::Duration::from_secs(8), tokio::net::TcpStream::connect((address.trim().trim_start_matches('[').trim_end_matches(']'), port))).await.map_err(|_| "Connection timed out".to_string())?.map_err(|e| e.to_string())?;
    stream.set_nodelay(true).map_err(|e| e.to_string())?;
    let (reader, writer) = stream.into_split();
    let mut sessions = state.0.lock().await;
    if sessions.contains_key(&id) || sessions.len() >= 16 { return Err("Duplicate session or session limit reached".into()); }
    let (closed, _) = tokio::sync::watch::channel(false);
    sessions.insert(id.clone(), Arc::new(VncSocket { reader: tokio::sync::Mutex::new(reader), writer: tokio::sync::Mutex::new(writer), closed }));
    Ok(id)
}

#[tauri::command]
async fn vnc_transport_write(state: tauri::State<'_, VncTransport>, id: String, data: Vec<u8>) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    if data.len() > 1048576 { return Err("Frame too large".into()); }
    let socket = state.0.lock().await.get(&id).cloned().ok_or("Session closed")?;
    let mut stop = socket.closed.subscribe();
    if *stop.borrow() { return Err("Session closed".into()); }
    let mut writer = socket.writer.lock().await;
    if *stop.borrow() { return Err("Session closed".into()); }
    tokio::select! {
        result = tokio::time::timeout(std::time::Duration::from_secs(5), writer.write_all(&data)) =>
            result.map_err(|_| "VNC write timed out".to_string())?.map_err(|e| e.to_string()),
        _ = stop.changed() => Err("Session closed".into()),
    }
}

#[tauri::command]
async fn vnc_transport_close(state: tauri::State<'_, VncTransport>, id: String) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let socket = state.0.lock().await.remove(&id);
    if let Some(socket) = socket {
        socket.closed.send_replace(true);
        let _ = socket.writer.lock().await.shutdown().await;
    }
    Ok(())
}

// Legacy RFB VNC authentication uses DES with bit-reversed password bytes.
#[tauri::command]
fn vnc_auth_response(password: String, challenge: Vec<u8>) -> Result<Vec<u8>, String> {
    use des::cipher::{BlockEncrypt, KeyInit};
    use zeroize::Zeroizing;
    let password = Zeroizing::new(password);
    if challenge.len() != 16 { return Err("Invalid VNC challenge".into()); }
    let mut key = Zeroizing::new([0u8; 8]);
    for (dst, src) in key.iter_mut().zip(password.as_bytes().iter()) {
        *dst = src.reverse_bits();
    }
    let cipher = des::Des::new_from_slice(&key[..]).map_err(|e| e.to_string())?;
    let mut response = challenge;
    for chunk in response.chunks_exact_mut(8) {
        let mut block = des::cipher::Block::<des::Des>::clone_from_slice(chunk);
        cipher.encrypt_block(&mut block);
        chunk.copy_from_slice(&block);
    }
    Ok(response)
}

#[cfg(not(mobile))]
#[tauri::command]
async fn install_signed_update(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_none() {
        return Err("Automatic installation requires AppImage; use the package manager for DEB.".into());
    }
    if !app.config().plugins.0.get("updater").map(|v| !v.is_null()).unwrap_or(false) {
        return Err("This build is not configured for signed updates. Download the signed release.".into());
    }
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?.ok_or_else(|| "No update available".to_string())?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
}


#[cfg(mobile)]
#[tauri::command]
async fn install_signed_update() -> Result<(), String> {
    Err("Install the Android update from the APK distribution channel.".into())
}

fn make_state(db: Database) -> AppState {
    AppState {
        db: Arc::new(db),
        vault: Arc::new(VaultManager::new()),
        ssh: Arc::new(SessionManager::new()),
        sftp: Arc::new(SftpManager::new()),
        tunnel: Arc::new(TunnelManager::new()),
        pty: Arc::new(PtyManager::new()),
        ai: Arc::new(ai::AiClient::new()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let builder = tauri::Builder::default();
    #[cfg(not(mobile))]
    let builder = {
        let updater_configured = context.config().plugins.0.get("updater").map(|v| !v.is_null()).unwrap_or(false);
        let builder = if updater_configured {
            builder.plugin(tauri_plugin_updater::Builder::new().build())
        } else { builder };
        builder.manage(make_state(Database::new().expect("Failed to initialize SQLite database")))
    };
    #[cfg(mobile)]
    let builder = builder.setup(|app| {
        let path = app.path().app_data_dir()?.join("termimus.db");
        #[cfg(target_os = "android")]
        {
            // Never replace the Android Keystore with plaintext or a transient mock store.
            let store = android_native_keyring_store::Store::new()?;
            keyring_core::set_default_store(store);
        }
        app.manage(make_state(Database::open_path(path)?));
        Ok(())
    });
    #[cfg(target_os = "android")]
    let builder = builder.plugin(android_bridge::init());
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(VncTransport::default())
        .manage(RdpProcesses::default())
        .invoke_handler(tauri::generate_handler![
            install_signed_update,
            android_bridge::android_install_update,
            android_bridge::android_remote_fullscreen,
            android_bridge::android_storage_status,
            android_bridge::android_request_storage_access,
            android_bridge::android_import_sftp_file,
            android_bridge::android_export_sftp_file,
            probe_remote_ports,
            identify_remote_desktop,
            rdp_open,
            rdp_close,
            commands::rdp_input,
            commands::rdp_frame,
            vnc_transport_open,
            vnc_transport_write,
            commands::vnc_transport_read,
            vnc_transport_close,
            vnc_auth_response,
            commands::vault_status,
            commands::vault_setup,
            commands::vault_auto_setup,
            commands::vault_unlock,
            commands::vault_lock,
            commands::vault_keyring_save,
            commands::vault_keyring_unlock,
            commands::vault_keyring_clear,
            commands::vault_keyring_has_key,
            commands::vault_biometric_supported,
            commands::vault_biometric_unlock,
            commands::vault_change_password,
            commands::vault_reset,
            commands::host_list,
            commands::host_save,
            commands::host_delete,
            commands::host_remote_password,
            commands::folder_list,
            commands::folder_save,
            commands::folder_delete,
            commands::ssh_connect,
            commands::ssh_connect_adhoc,
            commands::ssh_write,
            commands::ssh_resize,
            commands::ssh_disconnect,
            commands::local_pty_default_shell,
            commands::local_pty_spawn,
            commands::local_pty_write,
            commands::local_pty_resize,
            commands::local_pty_kill,
            commands::key_generate,
            commands::key_derive_public,
            commands::keychain_list,
            commands::keychain_save_key,
            commands::keychain_save_identity,
            commands::keychain_delete,
            commands::keychain_get_public_key,
            commands::keychain_get_private_key,
            commands::host_get_password,
            commands::credential_get_secret,
            commands::ssh_auth_prompt_respond,
            commands::sftp_connect,
            commands::sftp_list,
            commands::sftp_mkdir,
            commands::sftp_delete,
            commands::sftp_rename,
            commands::sftp_begin_transfer,
            commands::sftp_cancel_transfer,
            commands::sftp_end_transfer,
            commands::sftp_upload,
            commands::sftp_download,
            commands::sftp_transfer_remote,
            commands::sftp_disconnect,
            commands::sftp_read_file,
            commands::sftp_write_file,
            commands::sftp_stat_many,
            commands::local_home_dir,
            commands::local_list,
            commands::local_mkdir,
            commands::local_delete,
            commands::local_read_file,
            commands::local_write_file,
            commands::local_stat_many,
            commands::tunnel_rule_list,
            commands::tunnel_rule_save,
            commands::tunnel_rule_delete,
            commands::tunnel_start,
            commands::tunnel_stop,
            commands::tunnel_active_list,
            commands::snippet_list,
            commands::snippet_save,
            commands::snippet_delete,
            commands::workspace_preset_list,
            commands::workspace_preset_save,
            commands::workspace_preset_delete,
            commands::ping_host,
            commands::ping_hosts,
            commands::known_host_list,
            commands::known_host_delete,
            commands::known_host_trust_new_key,
            commands::backup_export,
            commands::backup_import,
            commands::sync_test_connection,
            commands::sync_push,
            commands::sync_pull,
            commands::sync_get_devices,
            commands::sync_secrets_save,
            commands::sync_secrets_load,
            commands::ai_provider_list,
            commands::ai_provider_get_active,
            commands::ai_provider_save,
            commands::ai_provider_set_active,
            commands::ai_provider_delete,
            commands::ai_provider_test,
            commands::ai_ollama_list_models,
            commands::ai_generate_terminal_command,
            commands::ai_explain_terminal_error,
            commands::ai_detect_environment,
            commands::ai_cancel,
            commands::ai_classify_command,
        ])
        .build(context)
        .expect("error while building TermSH application")
        .run(|app_handle, event| {
            // Best-effort graceful shutdown: send a proper SSH disconnect for
            // every live session before the process exits. Bounded by a timeout
            // so quitting never hangs on dead sockets.
            if let tauri::RunEvent::ExitRequested { .. } = event {
                let ssh = app_handle.state::<AppState>().ssh.clone();
                tauri::async_runtime::block_on(async move {
                    let _ = tokio::time::timeout(
                        std::time::Duration::from_secs(2),
                        ssh.disconnect_all(),
                    )
                    .await;
                });
            }
        });
}
