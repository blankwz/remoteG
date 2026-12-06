use crate::{app_id, detect_kind, valid_name, Application, Kind, MAX_APPS};
use std::collections::{HashSet, VecDeque};
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct ScanRoot {
    pub path: PathBuf,
    pub label: String,
    pub depth: usize,
}

/// Bounded, non-symlink-recursive scanning. Never scans entire disks or walks
/// inside .app bundles. Returned warnings make limits/partial scans visible.
pub fn scan_roots(roots: &[ScanRoot], platform: &str) -> (Vec<Application>, Vec<String>) {
    let mut apps = Vec::new();
    let mut warnings = Vec::new();
    let mut seen = HashSet::new();
    let mut desktop_ids = HashSet::new();
    let mut visited = 0;
    let mut unreadable = 0;
    let mut pending = VecDeque::new();
    for root in roots {
        if root.path.is_dir() {
            pending.push_back((
                root.path.clone(),
                root.depth,
                root.label.clone(),
                root.path.clone(),
            ));
        }
    }
    'scan: while let Some((dir, depth, source, root)) = pending.pop_front() {
        let Ok(entries) = std::fs::read_dir(dir) else {
            unreadable += 1;
            continue;
        };
        for entry in entries {
            visited += 1;
            if visited > 40_000 || apps.len() >= MAX_APPS {
                warnings.push("扫描达到目录/应用数量上限；可手动添加其他程序".into());
                break 'scan;
            }
            let Ok(entry) = entry else {
                unreadable += 1;
                continue;
            };
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }
            let path = entry.path();
            let extension = path
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_lowercase();
            if file_type.is_dir() && !(platform == "macos" && extension == "app") {
                if depth > 0 {
                    // Finish higher-priority roots before the next root. In
                    // particular, a nested user desktop entry overrides a flat
                    // system entry with the same desktop-file ID.
                    pending.push_front((path, depth - 1, source.clone(), root.clone()));
                }
                continue;
            }
            let Ok(kind) = detect_kind(&path, platform) else {
                continue;
            };
            // Linux scan catalogs applications, not every executable below a data directory.
            if platform == "linux" && kind != Kind::DesktopEntry {
                continue;
            }
            let mut name = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_string();
            if kind == Kind::DesktopEntry {
                let desktop_id = path
                    .strip_prefix(&root)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .replace(['/', '\\'], "-");
                if !desktop_ids.insert(desktop_id) {
                    continue;
                }
                let Some(label) = desktop_name(&path) else {
                    continue;
                };
                name = label;
            }
            if !valid_name(&name) {
                continue;
            }
            let Ok(path) = path.canonicalize() else {
                continue;
            };
            let path = path.display().to_string();
            let id = app_id(&path);
            if !seen.insert(id.clone()) {
                continue;
            }
            apps.push(Application {
                id,
                name,
                path,
                kind,
                source: source.clone(),
                custom: false,
                available: true,
            });
        }
    }
    if unreadable > 0 {
        warnings.push(format!("有 {unreadable} 个目录或条目不可读取，扫描已跳过"));
    }
    (apps, warnings)
}

fn desktop_name(path: &std::path::Path) -> Option<String> {
    if path.metadata().ok()?.len() > 128 * 1024 {
        return None;
    }
    let data = std::fs::read_to_string(path).ok()?;
    let mut group = false;
    let mut name = None;
    let mut app = false;
    let mut has_exec = false;
    for line in data.lines().map(str::trim) {
        if line.starts_with('[') {
            group = line == "[Desktop Entry]";
            continue;
        }
        if !group || line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        match (key, value) {
            ("Hidden" | "NoDisplay", "true") => return None,
            ("Type", "Application") => app = true,
            ("Name", value) => name = Some(value.replace("\\s", " ")),
            ("Exec", value) if !value.is_empty() => has_exec = true,
            ("DBusActivatable", "true") => has_exec = true,
            _ => {}
        }
    }
    if app && has_exec {
        name
    } else {
        None
    }
}
