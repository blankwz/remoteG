//! Reusable desktop application catalog and argument-free launcher.
//! No Tauri, network, protocol, or Windows dependencies on other platforms.
mod platform;
mod scan;
#[cfg(test)]
mod tests;

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex,
};

pub use scan::{scan_roots, ScanRoot};
const MAX_APPS: usize = 4000;
const MAX_PINNED: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Executable,
    Shortcut,
    AppBundle,
    DesktopEntry,
    WindowsApp,
}
impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Executable => "executable",
            Self::Shortcut => "shortcut",
            Self::AppBundle => "app_bundle",
            Self::DesktopEntry => "desktop_entry",
            Self::WindowsApp => "windows_app",
        }
    }
    pub fn parse(value: &str) -> Result<Self> {
        match value {
            "executable" => Ok(Self::Executable),
            "shortcut" => Ok(Self::Shortcut),
            "app_bundle" => Ok(Self::AppBundle),
            "desktop_entry" => Ok(Self::DesktopEntry),
            "windows_app" => Ok(Self::WindowsApp),
            _ => bail!("不支持的应用类型：{value}"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Application {
    pub id: String,
    pub name: String,
    pub path: String,
    pub kind: Kind,
    pub source: String,
    pub custom: bool,
    pub available: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub version: u32,
    pub platform: String,
    pub can_scan: bool,
    pub can_launch: bool,
    pub applications: Vec<Application>,
    pub warnings: Vec<String>,
    pub last_scan_unix: u64,
}

pub enum Action {
    List,
    Scan,
    Add { name: String, path: String },
    Pin { id: String },
    Remove { id: String },
    Launch { id: String },
}
impl Action {
    pub fn parse(action: &str, id: &str, name: &str, path: &str) -> Result<Self> {
        if id.len() > 128 || name.chars().count() > 120 || path.len() > 8192 {
            bail!("应用请求字段过长");
        }
        Ok(match action {
            "list" => Self::List,
            "scan" => Self::Scan,
            "add" => Self::Add {
                name: name.into(),
                path: path.into(),
            },
            "pin" => Self::Pin { id: id.into() },
            "remove" => Self::Remove { id: id.into() },
            "launch" => Self::Launch { id: id.into() },
            _ => bail!("不支持的快速启动操作"),
        })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub catalog: Catalog,
    pub launched_id: Option<String>,
    pub message: String,
}

#[derive(Default, Clone, Serialize, Deserialize)]
struct Store {
    version: u32,
    #[serde(default)]
    pinned: Vec<Application>,
    #[serde(default)]
    scanned: Vec<Application>,
    #[serde(default)]
    warnings: Vec<String>,
    #[serde(default)]
    last_scan_unix: u64,
}

pub struct Launcher {
    dir: PathBuf,
    store: Mutex<Option<Store>>,
    scanning: AtomicBool,
}
impl Launcher {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            store: Mutex::new(None),
            scanning: AtomicBool::new(false),
        }
    }

    fn read_store(&self) -> Result<Store> {
        let path = self.dir.join("launcher.json");
        let result = match std::fs::metadata(&path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Store {
                version: 1,
                ..Default::default()
            },
            Err(e) => return Err(e.into()),
            Ok(meta) => {
                anyhow::ensure!(meta.len() <= 4 * 1024 * 1024, "应用目录文件超过大小限制");
                serde_json::from_slice::<Store>(&std::fs::read(path)?)
                    .context("读取应用目录失败")?
            }
        };
        anyhow::ensure!(
            result.version == 1
                && result.scanned.len() <= MAX_APPS
                && result.pinned.len() <= MAX_PINNED,
            "应用目录版本或条目数无效"
        );
        for app in result.scanned.iter().chain(&result.pinned) {
            anyhow::ensure!(
                app.id == app_id(&app.path) && valid_name(&app.name),
                "应用目录包含无效条目"
            );
        }
        Ok(result)
    }

    fn persist(&self, store: &Store) -> Result<()> {
        use std::io::Write;
        static SEQ: AtomicU64 = AtomicU64::new(0);
        std::fs::create_dir_all(&self.dir)?;
        let temp = self.dir.join(format!(
            "launcher-{}-{}.tmp",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let result = (|| -> Result<()> {
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp)?;
            let data = serde_json::to_vec_pretty(store)?;
            anyhow::ensure!(
                data.len() <= 4 * 1024 * 1024,
                "应用目录超过 4 MiB，请减少常用应用"
            );
            file.write_all(&data)?;
            file.sync_all()?;
            drop(file);
            std::fs::rename(&temp, self.dir.join("launcher.json"))?;
            Ok(())
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(temp);
        }
        result.context("保存快速启动目录失败")
    }

    fn edit(&self, edit: impl FnOnce(&mut Store) -> Result<()>, persist: bool) -> Result<Catalog> {
        let mut guard = self
            .store
            .lock()
            .map_err(|_| anyhow::anyhow!("应用目录锁不可用"))?;
        if guard.is_none() {
            *guard = Some(self.read_store()?);
        }
        let mut next = guard.as_ref().expect("loaded store").clone();
        edit(&mut next)?;
        if persist {
            self.persist(&next)?;
        }
        let catalog = catalog(&next);
        *guard = Some(next);
        Ok(catalog)
    }

    pub fn apply(&self, action: Action) -> Result<Outcome> {
        self.apply_guarded(action, || Ok(()))
    }

    /// Recheck session access after slow filesystem work and before side effects.
    pub fn apply_guarded(&self, action: Action, check: impl Fn() -> Result<()>) -> Result<Outcome> {
        check()?;
        let mut launched_id = None;
        let mut message = String::new();
        let catalog = match action {
            Action::List => self.edit(|_| Ok(()), false)?,
            Action::Scan => {
                anyhow::ensure!(
                    platform::desktop_supported(),
                    "手机端请切换到远端电脑进行应用扫描"
                );
                anyhow::ensure!(
                    !self.scanning.swap(true, Ordering::AcqRel),
                    "应用扫描已在进行中"
                );
                struct ScanGuard<'a>(&'a AtomicBool);
                impl Drop for ScanGuard<'_> {
                    fn drop(&mut self) {
                        self.0.store(false, Ordering::Release);
                    }
                }
                let _guard = ScanGuard(&self.scanning);
                let (mut apps, mut warnings) = scan_roots(&platform::roots(), std::env::consts::OS);
                platform::additional_apps(&mut apps, &mut warnings);
                if apps.len() > MAX_APPS {
                    apps.truncate(MAX_APPS);
                    warnings.push("扫描结果超过 4000 项，请通过添加路径补充所需应用".into());
                }
                self.edit(
                    |store| {
                        check()?;
                        store.scanned = apps;
                        store.warnings = warnings;
                        store.last_scan_unix = now();
                        Ok(())
                    },
                    true,
                )?
            }
            Action::Add { name, path } => {
                anyhow::ensure!(
                    platform::desktop_supported(),
                    "手机端不支持添加本机桌面程序，请选择远端电脑"
                );
                let app = manual_app(&name, &path)?;
                self.edit(
                    |store| {
                        check()?;
                        if let Some(existing) = store.pinned.iter_mut().find(|a| a.id == app.id) {
                            *existing = app;
                        } else {
                            anyhow::ensure!(store.pinned.len() < MAX_PINNED, "常用应用最多 256 项");
                            store.pinned.push(app);
                        }
                        Ok(())
                    },
                    true,
                )?
            }
            Action::Pin { id } => self.edit(
                |store| {
                    check()?;
                    if !store.pinned.iter().any(|a| a.id == id) {
                        anyhow::ensure!(store.pinned.len() < MAX_PINNED, "常用应用最多 256 项");
                        let mut app = store
                            .scanned
                            .iter()
                            .find(|a| a.id == id)
                            .cloned()
                            .ok_or_else(|| anyhow::anyhow!("应用不存在，请重新扫描"))?;
                        app.custom = true;
                        store.pinned.push(app);
                    }
                    Ok(())
                },
                true,
            )?,
            Action::Remove { id } => self.edit(
                |store| {
                    check()?;
                    let before = store.pinned.len();
                    store.pinned.retain(|a| a.id != id);
                    anyhow::ensure!(before != store.pinned.len(), "常用应用不存在");
                    Ok(())
                },
                true,
            )?,
            Action::Launch { id } => {
                let current = self.edit(|_| Ok(()), false)?;
                anyhow::ensure!(
                    current.can_launch,
                    "当前进程不在可启动应用的交互桌面，请在用户桌面运行 rd"
                );
                let app = current
                    .applications
                    .iter()
                    .find(|a| a.id == id)
                    .ok_or_else(|| anyhow::anyhow!("应用不存在，请重新扫描或添加"))?;
                anyhow::ensure!(app.available, "应用路径已失效，请重新扫描或添加");
                check()?;
                platform::launch(app)?;
                launched_id = Some(id);
                message = format!("已将「{}」交给该电脑的系统打开", app.name);
                current
            }
        };
        Ok(Outcome {
            catalog,
            launched_id,
            message,
        })
    }
}

fn catalog(store: &Store) -> Catalog {
    let mut apps: BTreeMap<String, Application> = BTreeMap::new();
    for saved in store.scanned.iter().chain(&store.pinned) {
        let mut app = saved.clone();
        app.available = if app.kind == Kind::WindowsApp {
            cfg!(windows) && platform::valid_app_id(&app.path)
        } else {
            detect_kind(Path::new(&app.path), std::env::consts::OS).ok() == Some(app.kind)
        };
        apps.insert(app.id.clone(), app);
    }
    let mut applications: Vec<_> = apps.into_values().collect();
    applications.sort_by(|a, b| {
        b.custom
            .cmp(&a.custom)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.id.cmp(&b.id))
    });
    let mut warnings = store.warnings.clone();
    if !platform::desktop_supported() {
        warnings.push("手机端可管理远端电脑的快速启动，本机不扫描桌面应用".into());
    } else if !platform::can_launch() {
        warnings.push("当前处于服务会话，扫描可用；启动应用需要在用户桌面运行 rd".into());
    }
    Catalog {
        version: 1,
        platform: std::env::consts::OS.into(),
        can_scan: platform::desktop_supported(),
        can_launch: platform::can_launch(),
        applications,
        warnings,
        last_scan_unix: store.last_scan_unix,
    }
}

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}
fn valid_name(name: &str) -> bool {
    !name.trim().is_empty() && name.chars().count() <= 120 && !name.chars().any(char::is_control)
}
fn app_id(path: &str) -> String {
    let normalized = if cfg!(windows) {
        path.to_lowercase()
    } else {
        path.to_string()
    };
    format!("app-{:x}", Sha256::digest(normalized.as_bytes()))
}

pub(crate) fn detect_kind(path: &Path, platform: &str) -> Result<Kind> {
    anyhow::ensure!(path.is_absolute(), "应用必须是绝对路径，不能包含命令参数");
    let meta = path.metadata().context("应用路径不存在或无法访问")?;
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_lowercase();
    match platform {
        "windows" if meta.is_file() && extension == "exe" => Ok(Kind::Executable),
        "windows" if meta.is_file() && extension == "lnk" => Ok(Kind::Shortcut),
        "macos" if meta.is_dir() && extension == "app" => Ok(Kind::AppBundle),
        "linux" if meta.is_file() && extension == "desktop" => Ok(Kind::DesktopEntry),
        "linux" | "macos" if meta.is_file() => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                anyhow::ensure!(meta.permissions().mode() & 0o111 != 0, "文件不可执行");
                Ok(Kind::Executable)
            }
            #[cfg(not(unix))]
            {
                bail!("当前平台不能验证 Unix 可执行文件")
            }
        }
        _ => bail!(
            "不支持此应用类型：Windows 使用 exe/lnk，Mac 使用 app，Linux 使用 desktop 或可执行文件"
        ),
    }
}

fn manual_app(name: &str, path: &str) -> Result<Application> {
    anyhow::ensure!(
        !path.chars().any(char::is_control) && path.len() <= 8192,
        "应用路径包含非法字符或过长"
    );
    let input = Path::new(path);
    let kind = detect_kind(input, std::env::consts::OS)?;
    let absolute = input.canonicalize()?.display().to_string();
    let name = if name.trim().is_empty() {
        input.file_stem().and_then(|s| s.to_str()).unwrap_or("应用")
    } else {
        name.trim()
    };
    anyhow::ensure!(valid_name(name), "应用名称须为 1–120 个可见字符");
    Ok(Application {
        id: app_id(&absolute),
        name: name.into(),
        path: absolute,
        kind,
        source: "手动添加".into(),
        custom: true,
        available: true,
    })
}
