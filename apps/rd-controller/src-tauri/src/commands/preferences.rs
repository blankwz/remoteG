//! UI preferences are independent of agent settings and WebView flush timers.
use std::{fs, io::Write, path::Path, sync::Mutex};

static MODE_LOCK: Mutex<()> = Mutex::new(());
const MODE_FILE: &str = "advanced-mode.json";
const LEGACY_CONNECT_FILE: &str = "legacy-connect.json";

/// 同步读取「使用旧版连接调度器（Legacy）」持久化开关（T7.4 故障回退）。
pub fn read_legacy_connect_flag() -> bool {
    let dir = crate::platform::app_config_dir();
    match fs::read(dir.join(LEGACY_CONNECT_FILE)) {
        Ok(bytes) => serde_json::from_slice::<bool>(&bytes).unwrap_or(false),
        Err(_) => false,
    }
}

fn write_bool_file(dir: &Path, filename: &str, enabled: bool) -> Result<(), String> {
    let save = || -> std::io::Result<()> {
        fs::create_dir_all(dir)?;
        let mut pending = tempfile::NamedTempFile::new_in(dir)?;
        pending.write_all(if enabled { b"true\n" } else { b"false\n" })?;
        pending.as_file().sync_all()?;
        pending.persist(dir.join(filename)).map_err(|e| e.error)?;
        #[cfg(unix)]
        fs::File::open(dir)?.sync_all()?;
        Ok(())
    };
    save().map_err(|e| format!("保存偏好设置失败：{e}"))
}

fn read_mode(dir: &Path) -> Result<Option<bool>, String> {
    match fs::read(dir.join(MODE_FILE)) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|e| format!("读取界面模式失败：{e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("读取界面模式失败：{e}")),
    }
}

fn write_mode(dir: &Path, enabled: bool) -> Result<(), String> {
    let save = || -> std::io::Result<()> {
        fs::create_dir_all(dir)?;
        let mut pending = tempfile::NamedTempFile::new_in(dir)?;
        pending.write_all(if enabled { b"true\n" } else { b"false\n" })?;
        pending.as_file().sync_all()?;
        pending.persist(dir.join(MODE_FILE)).map_err(|e| e.error)?;
        // Persist the directory entry as well as the file before acknowledging.
        #[cfg(unix)]
        fs::File::open(dir)?.sync_all()?;
        Ok(())
    };
    save().map_err(|e| format!("保存界面模式失败：{e}"))
}

#[tauri::command]
pub async fn get_advanced_mode() -> Result<Option<bool>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let _guard = MODE_LOCK.lock().map_err(|_| "界面模式存储不可用")?;
        read_mode(&crate::platform::app_config_dir())
    })
    .await
    .map_err(|e| format!("读取界面模式失败：{e}"))?
}

#[tauri::command]
pub async fn set_advanced_mode(enabled: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = MODE_LOCK.lock().map_err(|_| "界面模式存储不可用")?;
        write_mode(&crate::platform::app_config_dir(), enabled)
    })
    .await
    .map_err(|e| format!("保存界面模式失败：{e}"))?
}

/// 读取故障回退开关：是否强制使用旧版连接调度器（T7.4，环境变量 `RD_LEGACY_CONNECT=1` 优先级更高）。
#[tauri::command]
pub async fn get_legacy_connect() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let _guard = MODE_LOCK.lock().map_err(|_| "偏好存储不可用")?;
        Ok(read_legacy_connect_flag())
    })
    .await
    .map_err(|e| format!("读取回退开关失败：{e}"))?
}

/// 切换故障回退开关：无需重编，下一次连接立即生效（T7.4）。
#[tauri::command]
pub async fn set_legacy_connect(enabled: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = MODE_LOCK.lock().map_err(|_| "偏好存储不可用")?;
        write_bool_file(&crate::platform::app_config_dir(), LEGACY_CONNECT_FILE, enabled)
    })
    .await
    .map_err(|e| format!("保存回退开关失败：{e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mode_is_atomic_and_readable_after_reopening() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("preferences");
        assert_eq!(read_mode(&dir).unwrap(), None);
        write_mode(&dir, true).unwrap();
        assert_eq!(read_mode(&dir).unwrap(), Some(true));
        write_mode(&dir, false).unwrap();
        assert_eq!(read_mode(&dir).unwrap(), Some(false));
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    }

    #[test]
    fn failed_replace_preserves_existing_target_and_cleans_temporary_file() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join(MODE_FILE);
        fs::create_dir(&target).unwrap();
        fs::write(target.join("sentinel"), b"untouched").unwrap();
        assert!(write_mode(dir.path(), true).is_err());
        assert_eq!(fs::read(target.join("sentinel")).unwrap(), b"untouched");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn corrupt_value_is_reported_and_explicit_user_save_repairs_only_this_flag() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(MODE_FILE), b"truncated").unwrap();
        fs::write(dir.path().join("other.json"), b"keep").unwrap();
        assert!(read_mode(dir.path()).is_err());
        write_mode(dir.path(), false).unwrap();
        assert_eq!(read_mode(dir.path()).unwrap(), Some(false));
        assert_eq!(fs::read(dir.path().join("other.json")).unwrap(), b"keep");
    }
}
