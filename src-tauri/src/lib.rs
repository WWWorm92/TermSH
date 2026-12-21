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
        .invoke_handler(tauri::generate_handler![
            install_signed_update,
            android_bridge::android_install_update,
            android_bridge::android_storage_status,
            android_bridge::android_request_storage_access,
            android_bridge::android_import_sftp_file,
            android_bridge::android_export_sftp_file,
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
