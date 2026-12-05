//! Android 17 LAN access is a runtime permission, not just INTERNET.
use serde::{Deserialize, Serialize};
#[cfg(target_os = "android")]
use tauri::Manager;

#[derive(Deserialize, Serialize)]
pub struct Access {
    pub required: bool,
    pub granted: bool,
    pub requested: bool,
}

#[cfg(target_os = "android")]
struct AndroidNetwork(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
pub fn init() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("network-access")
        .setup(|app, api| {
            app.manage(AndroidNetwork(api.register_android_plugin(
                "com.rd.controller",
                "NetworkPermissionPlugin",
            )?));
            Ok(())
        })
        .build()
}

#[tauri::command]
pub async fn network_access(action: String, app: tauri::AppHandle) -> Result<Access, String> {
    if !matches!(action.as_str(), "check" | "request" | "settings") {
        return Err("网络权限操作无效".into());
    }
    #[cfg(target_os = "android")]
    {
        app.state::<AndroidNetwork>()
            .0
            .run_mobile_plugin_async(&action, ())
            .await
            .map_err(|e| format!("网络权限检查失败：{e}"))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(Access {
            required: false,
            granted: true,
            requested: false,
        })
    }
}

pub async fn ensure_lan(app: &tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let mut access = network_access("check".into(), app.clone()).await?;
        if access.required && !access.granted && !access.requested {
            access = network_access("request".into(), app.clone()).await?;
        }
        if access.required && !access.granted {
            return Err("尚未允许局域网访问，请在设备页允许后重试；互联网连接仍可使用。".into());
        }
    }
    let _ = app;
    Ok(())
}
