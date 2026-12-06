use super::*;

fn fixture(root: &Path, relative: &str) -> PathBuf {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, b"fixture").unwrap();
    path
}
fn root(path: &Path, depth: usize) -> ScanRoot {
    ScanRoot {
        path: path.to_path_buf(),
        label: "fixture".into(),
        depth,
    }
}

#[test]
fn windows_scan_filters_files_deduplicates_roots_and_respects_depth() {
    let dir = tempfile::tempdir().unwrap();
    fixture(dir.path(), "编辑器.EXE");
    fixture(dir.path(), "应用.lnk");
    fixture(dir.path(), "readme.txt");
    fixture(dir.path(), "child/nested.exe");
    fixture(dir.path(), "child/deeper/too-deep.exe");
    let (apps, warnings) = scan_roots(&[root(dir.path(), 1), root(dir.path(), 1)], "windows");
    assert!(warnings.is_empty());
    assert_eq!(apps.len(), 3);
    assert!(apps
        .iter()
        .any(|a| a.name == "编辑器" && a.kind == Kind::Executable));
    assert!(!apps.iter().any(|a| a.name == "too-deep"));
}

#[test]
fn mac_bundles_are_one_application_without_scanning_contents() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("Editor.app/Contents/Helper.app")).unwrap();
    let (apps, _) = scan_roots(&[root(dir.path(), 5)], "macos");
    assert_eq!(apps.len(), 1);
    assert_eq!(apps[0].name, "Editor");
    assert_eq!(apps[0].kind, Kind::AppBundle);
}

#[test]
fn desktop_scan_honors_hidden_override_and_uses_application_name() {
    let dir = tempfile::tempdir().unwrap();
    let user = dir.path().join("user");
    let system = dir.path().join("system");
    let hidden = fixture(&user, "editor.desktop");
    std::fs::write(hidden, "[Desktop Entry]\nType=Application\nHidden=true\n").unwrap();
    let editor = fixture(&system, "editor.desktop");
    std::fs::write(
        editor,
        "[Desktop Entry]\nName=Should not show\nType=Application\nExec=editor\n",
    )
    .unwrap();
    let viewer = fixture(&system, "viewer.desktop");
    let nested_hidden = fixture(&user, "nested/editor.desktop");
    std::fs::write(nested_hidden, "[Desktop Entry]\nHidden=true\n").unwrap();
    let flat_system = fixture(&system, "nested-editor.desktop");
    std::fs::write(
        flat_system,
        "[Desktop Entry]\nName=Overridden\nType=Application\nExec=editor\n",
    )
    .unwrap();
    std::fs::write(
        viewer,
        "[Desktop Entry]\nName=Image\\sViewer\nType=Application\nExec=viewer %f\n",
    )
    .unwrap();
    let no_display = fixture(&system, "private.desktop");
    std::fs::write(
        no_display,
        "[Desktop Entry]\nName=Private\nType=Application\nExec=hidden\nNoDisplay=true\n",
    )
    .unwrap();
    let (apps, _) = scan_roots(&[root(&user, 2), root(&system, 2)], "linux");
    assert_eq!(apps.len(), 1);
    assert_eq!(apps[0].name, "Image Viewer");
}

#[test]
fn rejects_command_strings_unknown_actions_and_invalid_app_ids() {
    assert!(Action::parse("shell", "", "", "").is_err());
    assert!(Action::parse("launch", &"a".repeat(129), "", "").is_err());
    for path in [
        "cmd.exe /c echo test",
        "powershell -Command calc",
        "https://example.com",
        "relative.exe",
        "C:\\fake.exe\n",
    ] {
        assert!(manual_app("", path).is_err(), "{path}");
    }
    assert!(platform::valid_app_id("shell:AppsFolder\\Vendor.App!Main"));
    for path in [
        "shell:AppsFolder\\",
        "shell:AppsFolder\\a/b",
        "shell:AppsFolder\\a\"b",
        "cmd.exe",
    ] {
        assert!(!platform::valid_app_id(path));
    }
}

#[cfg(windows)]
#[test]
fn pinned_catalog_reloads_atomically_and_marks_deleted_apps_unavailable() {
    let dir = tempfile::tempdir().unwrap();
    let exe = fixture(dir.path(), "程序 & '(test).exe");
    let data = dir.path().join("catalog");
    let launcher = Launcher::new(data.clone());
    let saved = launcher
        .apply(Action::Add {
            name: "编辑器".into(),
            path: exe.display().to_string(),
        })
        .unwrap();
    let id = saved.catalog.applications[0].id.clone();
    launcher
        .apply(Action::Add {
            name: "新名称".into(),
            path: exe.display().to_string(),
        })
        .unwrap();
    let reloaded = Launcher::new(data.clone()).apply(Action::List).unwrap();
    assert_eq!(reloaded.catalog.applications.len(), 1);
    assert_eq!(reloaded.catalog.applications[0].name, "新名称");
    assert_eq!(std::fs::read_dir(&data).unwrap().count(), 1);
    std::fs::remove_file(exe).unwrap();
    assert!(!launcher.apply(Action::List).unwrap().catalog.applications[0].available);
    assert!(launcher.apply(Action::Launch { id: id.clone() }).is_err());
    launcher.apply(Action::Remove { id }).unwrap();
    assert!(Launcher::new(data)
        .apply(Action::List)
        .unwrap()
        .catalog
        .applications
        .is_empty());
}

#[test]
fn corrupt_or_future_catalog_is_reported_and_never_overwritten() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("launcher.json");
    let data = b"{\"version\":999,\"pinned\":[]}";
    std::fs::write(&path, data).unwrap();
    assert!(Launcher::new(dir.path().into())
        .apply(Action::List)
        .is_err());
    assert_eq!(std::fs::read(path).unwrap(), data);
}

#[test]
fn launching_unregistered_id_never_executes_a_path() {
    let dir = tempfile::tempdir().unwrap();
    assert!(Launcher::new(dir.path().into())
        .apply(Action::Launch {
            id: "C:\\Windows\\System32\\calc.exe".into()
        })
        .is_err());
    assert!(!dir.path().join("launcher.json").exists());
}

#[cfg(windows)]
#[test]
fn access_revoked_while_loading_catalog_prevents_launch() {
    use std::sync::atomic::AtomicUsize;
    let dir = tempfile::tempdir().unwrap();
    let exe = fixture(dir.path(), "never-execute.exe");
    let launcher = Launcher::new(dir.path().join("catalog"));
    let outcome = launcher
        .apply(Action::Add {
            name: "guard".into(),
            path: exe.display().to_string(),
        })
        .unwrap();
    let id = outcome.catalog.applications[0].id.clone();
    let checks = AtomicUsize::new(0);
    let result = launcher.apply_guarded(Action::Launch { id }, || {
        anyhow::ensure!(
            checks.fetch_add(1, Ordering::SeqCst) == 0,
            "paused during catalog load"
        );
        Ok(())
    });
    assert!(result
        .err()
        .unwrap()
        .to_string()
        .contains("paused during catalog load"));
    assert_eq!(checks.load(Ordering::SeqCst), 2);
}

#[test]
fn pinned_scanned_apps_survive_rescans_and_unpin_restores_the_scan_entry() {
    let dir = tempfile::tempdir().unwrap();
    let path = fixture(dir.path(), "editor.exe")
        .canonicalize()
        .unwrap()
        .display()
        .to_string();
    let app = Application {
        id: app_id(&path),
        name: "Editor".into(),
        path,
        kind: Kind::Executable,
        source: "scan".into(),
        custom: false,
        available: true,
    };
    let id = app.id.clone();
    let launcher = Launcher::new(dir.path().join("catalog"));
    launcher
        .edit(
            |store| {
                store.scanned = vec![app];
                Ok(())
            },
            false,
        )
        .unwrap();
    assert!(
        launcher
            .apply(Action::Pin { id: id.clone() })
            .unwrap()
            .catalog
            .applications[0]
            .custom
    );
    assert_eq!(
        launcher
            .apply(Action::List)
            .unwrap()
            .catalog
            .applications
            .len(),
        1
    );
    let unpinned = launcher.apply(Action::Remove { id: id.clone() }).unwrap();
    assert!(!unpinned.catalog.applications[0].custom);
    launcher.apply(Action::Pin { id }).unwrap();
    launcher
        .edit(
            |store| {
                store.scanned.clear();
                Ok(())
            },
            true,
        )
        .unwrap();
    let reloaded = Launcher::new(dir.path().join("catalog"))
        .apply(Action::List)
        .unwrap();
    assert!(reloaded.catalog.applications[0].custom);
}

#[test]
#[ignore = "reads this machine's installed applications; explicit local probe only"]
fn system_scan_probe() {
    let dir = tempfile::tempdir().unwrap();
    let launcher = Launcher::new(dir.path().into());
    let start = std::time::Instant::now();
    let outcome = launcher.apply(Action::Scan).unwrap();
    let count = outcome.catalog.applications.len();
    println!(
        "platform={} applications={} elapsed_ms={} warnings={:?}",
        outcome.catalog.platform,
        count,
        start.elapsed().as_millis(),
        outcome.catalog.warnings
    );
    assert!(count <= MAX_APPS);
    assert!(outcome.catalog.last_scan_unix > 0);
    assert_eq!(
        Launcher::new(dir.path().into())
            .apply(Action::List)
            .unwrap()
            .catalog
            .applications
            .len(),
        count
    );
}

#[cfg(windows)]
#[test]
fn real_windows_launch_handles_spaces_unicode_and_shell_metacharacters() {
    let dir = tempfile::tempdir().unwrap();
    let marker = dir.path().join("launched.txt");
    let source = dir.path().join("helper.rs");
    let exe = dir.path().join("测试 & '$() 程序.exe");
    std::fs::write(&source, format!("#![windows_subsystem = \"windows\"]\nfn main() {{ std::fs::write({:?}, b\"opened\").unwrap(); }}", marker.display().to_string())).unwrap();
    let output = std::process::Command::new("rustc")
        .arg(&source)
        .arg("-o")
        .arg(&exe)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let launcher = Launcher::new(dir.path().join("catalog"));
    let saved = launcher
        .apply(Action::Add {
            name: "无界面启动测试".into(),
            path: exe.display().to_string(),
        })
        .unwrap();
    let id = saved.catalog.applications[0].id.clone();
    let outcome = launcher.apply(Action::Launch { id: id.clone() }).unwrap();
    assert_eq!(outcome.launched_id.as_deref(), Some(id.as_str()));
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while !marker.exists() && std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    assert_eq!(std::fs::read(marker).unwrap(), b"opened");
}
