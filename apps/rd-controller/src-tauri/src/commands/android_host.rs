//! Android 被控端无线 ADB / 前台共享服务桥接命令（非 Android 平台安全返回 `supported: false`）。

use serde::{Deserialize, Serialize};
#[cfg(target_os = "android")]
use tauri::Manager;

const ALLOWED_ACTIONS: &[&str] = &[
    "getStatus",
    "setHostMode",
    "startWirelessDiscovery",
    "stopWirelessDiscovery",
    "submitPairingCode",
    "tryRootActivate",
    "stopHostService",
];

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AndroidHostStatusDto {
    pub supported: bool,
    pub host_mode: String,
    pub is_active: bool,
    pub privilege_badge: String,
    pub pairing_port: u16,
    pub connect_port: u16,
    pub is_listening_mdns: bool,
    pub is_busy: bool,
    pub has_root_candidate: bool,
    pub status_message: String,
    pub last_error: String,
}

impl Default for AndroidHostStatusDto {
    fn default() -> Self {
        Self {
            supported: false,
            host_mode: "basic".to_string(),
            is_active: false,
            privilege_badge: "inactive".to_string(),
            pairing_port: 0,
            connect_port: 0,
            is_listening_mdns: false,
            is_busy: false,
            has_root_candidate: false,
            status_message: String::new(),
            last_error: String::new(),
        }
    }
}

pub fn is_valid_action(action: &str) -> bool {
    ALLOWED_ACTIONS.contains(&action)
}

#[cfg(target_os = "android")]
struct AndroidHostHandle(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
pub fn init() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("android-host")
        .setup(|app, api| {
            app.manage(AndroidHostHandle(api.register_android_plugin(
                "com.rd.controller.host",
                "AndroidHostPlugin",
            )?));
            Ok(())
        })
        .build()
}

#[tauri::command]
pub async fn android_host_action(
    action: String,
    value: Option<String>,
    app: tauri::AppHandle,
) -> Result<AndroidHostStatusDto, String> {
    if !is_valid_action(&action) {
        return Err(format!("不支持的 Android 被控端操作: {action}"));
    }
    #[cfg(target_os = "android")]
    {
        #[derive(Serialize)]
        struct ActionPayload {
            value: Option<String>,
        }
        app.state::<AndroidHostHandle>()
            .0
            .run_mobile_plugin_async(&action, ActionPayload { value })
            .await
            .map_err(|e| format!("Android 被控插件调用失败: {e}"))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (value, app);
        Ok(AndroidHostStatusDto::default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_allowed_android_host_actions() {
        for act in ALLOWED_ACTIONS {
            assert!(is_valid_action(act));
        }
        assert!(!is_valid_action("rmRfRoot"));
        assert!(!is_valid_action(""));
    }

    #[test]
    fn status_dto_serializes_camel_case_fields() {
        let json = serde_json::to_value(AndroidHostStatusDto::default()).unwrap();
        assert_eq!(json["supported"], false);
        assert_eq!(json["hostMode"], "basic");
        assert_eq!(json["privilegeBadge"], "inactive");
        assert_eq!(json["isListeningMdns"], false);
    }
}
