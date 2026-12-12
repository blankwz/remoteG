//! rd-app（融合版，D-013 F-2）：Tauri 壳 = 控制端 UI + 被控核心（agent lib）。
//!
//! 被控核心在 setup 阶段启动（融合身份目录 `%APPDATA%\rd\app\`），托盘/主窗口
//! 由本壳承担；单实例靠端口 21118 绑定失败判定（提示已有实例后退出）。

mod commands;
mod conn;
mod frame_ipc;
mod platform;
#[cfg(any(windows, target_os = "macos"))]
mod tray_fusion;
mod video_pump;

#[cfg(any(windows, target_os = "macos"))]
use std::sync::Arc;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri::Emitter;
use tauri::Manager;
use tracing_subscriber::prelude::*;

/// 隐藏主窗口至系统托盘（保留后台被控核心与空间站心跳）。
#[tauri::command]
fn hide_main_to_tray(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

/// 优雅退出整个程序：主动断开被控会话、立即移除托盘图标（防残留）并退出进程。
#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    #[cfg(any(windows, target_os = "macos"))]
    {
        tray_fusion::cleanup_and_exit(&app, "本机主动退出程序");
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        app.exit(0);
    }
}

fn initialize_logging() -> Option<tracing_appender::non_blocking::WorkerGuard> {
    // 日志：stdout + 按天滚动文件双写（保留 7 天）。RUST_LOG=debug 可看更多细节。
    // Desktop retains the guard in run(); mobile manages it after sandbox setup.
    let log_dir = platform::app_log_dir();
    // 崩溃上报（T-040）：panic hook → logs/crash/*.json（元数据，无内存转储）
    rd_crash::install_panic_hook(
        "rd-controller",
        env!("CARGO_PKG_VERSION"),
        rd_crash::crash_dir(&log_dir),
    );
    // 人为崩溃测试开关（T-040 验收）：RD_TEST_CRASH=1 验证 dump 落盘。
    // 仅 debug 构建可达（code-review LOW：release 收紧）
    #[cfg(debug_assertions)]
    if std::env::var("RD_TEST_CRASH").as_deref() == Ok("1") {
        panic!("RD_TEST_CRASH 触发的测试崩溃（验证 dump 落盘）");
    }
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"));
    match std::fs::create_dir_all(&log_dir).ok().and_then(|()| {
        tracing_appender::rolling::RollingFileAppender::builder()
            .rotation(tracing_appender::rolling::Rotation::DAILY)
            .filename_prefix("rd-app")
            .filename_suffix("log")
            .max_log_files(7)
            .build(&log_dir)
            .ok()
    }) {
        Some(appender) => {
            let (writer, guard) = tracing_appender::non_blocking(appender);
            tracing_subscriber::registry()
                .with(filter)
                .with(
                    tracing_subscriber::fmt::layer()
                        .with_ansi(false)
                        .with_writer(writer),
                )
                .with(tracing_subscriber::fmt::layer().with_writer(std::io::stdout))
                .init();
            Some(guard)
        }
        None => {
            tracing_subscriber::fmt().with_env_filter(filter).init();
            None
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Mobile paths are only available in setup; do not write files before then.
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let _log_guard = initialize_logging();

    let builder = frame_ipc::configure(tauri::Builder::default())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(commands::network::init())
        .plugin(commands::android_host::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = {
        let builder = if platform::test_config_root().is_some() {
            builder
        } else {
            builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }))
        };
        builder.plugin(tauri_plugin_updater::Builder::new().build())
    };

    builder
        .manage(commands::apple_screen::AppleScreenManager::default())
        .manage(commands::tunnels::TunnelManager::default())
        .manage(commands::launcher::LauncherManager::default())
        .setup(|_app| {
            #[cfg(any(target_os = "android", target_os = "ios"))]
            {
                let dir = _app.path().app_config_dir()?;
                std::fs::create_dir_all(&dir)?;
                platform::init_config_dir(dir)?;
                _app.manage(std::sync::Mutex::new(initialize_logging()));
            }
            #[cfg(any(target_os = "android", target_os = "ios"))]
            let state = conn::ConnManager::new_at(_app.path().app_data_dir()?)?;
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            let state = conn::ConnManager::new()?;
            tracing::info!(fingerprint = %state.identity().fingerprint().short_hex(), "controller identity ready (persisted)");
            _app.manage(state);
            if let Err(error) = commands::devices::restore_relay_credential() {
                tracing::warn!("恢复中继凭据失败：{error}");
            }
            // 被控核心启动（Windows 与 macOS 融合版均内嵌 rd-agent；iOS / Android 作为纯控制端运行）
            #[cfg(any(windows, target_os = "macos"))]
            {
                let config_dir = platform::app_config_dir();
                let agent = tauri::async_runtime::block_on(async {
                    rd_agent::start(&config_dir, None, None)
                });
                match agent {
                    Ok(runtime) => {
                        tracing::info!(
                            listen = ?runtime.bound,
                            "被控核心已启动(融合模式)"
                        );
                        _app.manage(Arc::clone(&runtime.state));
                        #[cfg(any(windows, target_os = "macos"))]
                        {
                            let state_for_tray = Arc::clone(&runtime.state);
                            if let Err(err) = tray_fusion::build(_app.handle(), state_for_tray) {
                                tracing::warn!("托盘初始化失败（不影响主窗口使用）: {err:#}");
                            }
                        }
                        // AgentRuntime 保活(常驻到 app 退出;丢句柄=状态与 peers 表引用断)
                        _app.manage(runtime);
                    }
                    Err(err) => {
                        // 优雅降级：端口被占时控制端照常可用，绝不闪退
                        tracing::warn!(
                            "被控核心未启动(已有实例或端口/目录冲突)，本窗口仅作为控制端: {err:#}"
                        );
                    }
                }
            }
            // 启动后台 STUN 自动拉取与并发测速优选（先秒加载本地缓存，再静默刷新并持久化）
            {
                let stun_cfg_dir = platform::app_config_dir();
                tauri::async_runtime::spawn(async move {
                    commands::lab::init_background_stun_pool(stun_cfg_dir).await;
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // T-040：崩溃报告
            commands::crash::crash_dumps,
            commands::crash::crash_clear,
            commands::crash::crash_report_url,
            // T-005：视频链路 spike（真实实现）
            commands::spike::spike_connect,
            // T-019：设备
            commands::devices::list_devices,
            commands::devices::discover_devices,
            commands::network::network_access,
            commands::android_host::android_host_action,
            commands::preferences::get_advanced_mode,
            commands::preferences::set_advanced_mode,
            commands::preferences::get_legacy_connect,
            commands::preferences::set_legacy_connect,
            commands::lab::open_switchboard_studio,
            commands::devices::pair_device,
            commands::devices::remove_device,
            commands::devices::connect_device,
            commands::devices::disconnect_device,
            commands::devices::probe_device,
            commands::devices::set_decode_caps,
            commands::devices::send_clipboard,
            commands::devices::request_clipboard,
            commands::devices::send_clipboard_image,
            commands::devices::request_clipboard_image,
            commands::devices::local_clipboard_read,
            commands::devices::local_clipboard_write,
            commands::devices::local_clipboard_write_image,
            commands::devices::set_remote_audio,
            commands::devices::win_service_status,
            commands::devices::win_service_install,
            commands::devices::win_service_uninstall,
            commands::devices::open_studio,
            commands::devices::set_media_fec,
            commands::devices::get_media_fec,
            commands::devices::get_relay_addr,
            commands::devices::set_relay_addr,
            commands::devices::get_easytier,
            commands::devices::set_easytier,
            commands::devices::get_license_status,
            commands::devices::activate_license,
            commands::devices::host_status,
            commands::devices::generate_pair_code,
            commands::devices::set_host_paused,
            commands::devices::edit_device,
            commands::devices::tailscale_ping,
            commands::devices::wake_device,
            // T-031：文件传输
            commands::files::file_list,
            commands::files::file_local_list,
            commands::files::file_local_mkdir,
            commands::files::file_send,
            commands::files::file_pull,
            commands::files::file_cancel,
            // T-020：窗口
            commands::windows::list_windows,
            commands::windows::subscribe_window_events,
            // T-021：会话
            commands::session::open_window,
            commands::session::close_window,
            commands::session::request_keyframe,
            commands::session::report_frame_ack,
            commands::session::set_viewport,
            commands::session::set_quality,
            commands::session::set_privacy,
            commands::session::subscribe_group_events,
            commands::session::subscribe_session_state,
            // T-022：输入
            commands::input::mouse_move,
            commands::input::mouse_move_relative,
            commands::input::mouse_button,
            commands::input::mouse_wheel,
            commands::touch::touch_gesture,
            commands::session::subscribe_vdisplay_state,
            commands::session::set_display_width,
            commands::input::key_event,
            commands::input::text_input,
            // T-023：终端
            commands::term::open_terminal,
            commands::term::term_input,
            commands::term::term_resize,
            // T-038：更新
            commands::update::restart_app,
            // macOS 首次隐私权限检测与一键直达《隐私与安全性》
            platform::get_mac_permissions,
            platform::open_mac_privacy_settings,
            platform::reset_mac_permissions,
            // Apple 原生屏幕共享（RFB 3.889 + High Performance）新方案探测与完整会话
            commands::apple_screen::probe_apple_screen,
            commands::apple_screen::apple_screen_connect,
            commands::apple_screen::apple_screen_poll_frame,
            commands::apple_screen::apple_screen_pointer,
            commands::apple_screen::apple_screen_key,
            commands::apple_screen::apple_screen_clipboard,
            commands::apple_screen::apple_screen_disconnect,
            // 宪法 #3：SSH 一键部署自建中转服务器
            commands::relay_deploy::deploy_relay_ssh,
            commands::relay_deploy::inspect_ssh_host,
            // 后台隔离沙箱：独立会话 / 轻量级 VM（Docker / Win 多会话 / Parallels / UTM）
            commands::sandbox::sandbox_probe,
            commands::tunnels::tunnel_list,
            commands::launcher::launcher_action,
            commands::frame_trace::frame_trace,
            commands::tunnels::tunnel_save,
            commands::tunnels::tunnel_start,
            commands::tunnels::tunnel_stop,
            commands::tunnels::tunnel_delete,
            commands::sandbox::sandbox_list,
            commands::sandbox::sandbox_presets,
            commands::sandbox::sandbox_create,
            commands::sandbox::sandbox_action,
            // v0.4：方案实验室（RD Geek Lab 原生极客台）
            commands::lab::lab_get_state,
            commands::lab::lab_apply_tuning,
            commands::lab::lab_apply_transport,
            commands::lab::lab_set_netem,
            commands::lab::lab_panic_reset,
            commands::lab::lab_start_sandbox,
            commands::lab::lab_stop_sandbox,
            commands::lab::lab_run_ab_bench,
            commands::lab::lab_benchmark_all_routes,
            commands::lab::lab_list_profiles,
            commands::lab::lab_save_profile,
            commands::lab::lab_delete_profile,
            commands::lab::lab_probe_target_plan,
            commands::lab::lab_fetch_public_nodes,
            commands::lab::lab_probe_node,
            commands::lab::lab_diagnose_nat,
            commands::lab::lab_p2p_host_open,
            commands::lab::lab_p2p_host_punch_peer,
            commands::lab::lab_p2p_connect_token,
            commands::lab::lab_p2p_check_status,
            commands::lab::lab_iroh_host_open,
            commands::lab::lab_iroh_connect_ticket,
            commands::lab::lab_export_diagnostic_log,
            commands::lab::lab_scan_mesh_peers,
            commands::lab::lab_stun_auto_status,
            commands::lab::lab_stun_auto_refresh,
            commands::speedtest::lab_run_route_speedtest,
            // 方案 B：EasyTier 一键组网口令 & 在线成员探测 & 任意方案一键配对直连
            commands::devices::easytier_detect_status,
            commands::devices::easytier_generate_invite,
            commands::devices::easytier_join_invite,
            commands::devices::easytier_auto_install,
            commands::devices::easytier_bind_local_path,
            commands::devices::lab_connect_direct_or_mesh,
            // 方案 A：自建中转 9 位 ID 码状态、在线探测与一键直连
            commands::devices::relay_id_status,
            commands::devices::relay_resolve_id,
            commands::devices::connect_by_relay_id,
            // 《空间站》（Waystation）：用户专属房间、9 位短码与双击自动极速连接
            commands::waystation::waystation_local_profile,
            commands::waystation::waystation_sync,
            commands::waystation::waystation_leave,
            commands::waystation::waystation_resolve_code,
            commands::waystation::waystation_auto_connect,
            commands::waystation::waystation_deploy_cf,
            // 托盘与主窗口关闭控制
            hide_main_to_tray,
            quit_app,
        ])
        .on_window_event(|window, event| {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            if window.label() == "main"
                && let tauri::WindowEvent::CloseRequested { api, .. } = event
            {
                #[cfg(any(windows, target_os = "macos"))]
                let quitting = tray_fusion::APP_QUITTING.load(std::sync::atomic::Ordering::Acquire);
                #[cfg(not(any(windows, target_os = "macos")))]
                let quitting = false;
                if !quitting {
                    api.prevent_close();
                    let _ = window.emit("main-close-requested", ());
                }
            }
            #[cfg(any(target_os = "android", target_os = "ios"))]
            let _ = (window, event);
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                #[cfg(any(windows, target_os = "macos"))]
                tray_fusion::cleanup_tray(app_handle);
                #[cfg(not(any(windows, target_os = "macos")))]
                let _ = app_handle;
            }
        });
}
