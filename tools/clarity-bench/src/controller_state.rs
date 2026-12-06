//! Read-only OS predicates for the owned controller PID; no titles or other PIDs are exported.
use anyhow::{ensure, Result};
use serde::Serialize;
use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetForegroundWindow, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    expected_process_id: u32,
    visible_window_count: u32,
    non_minimized_visible_window_count: u32,
    foreground_belongs_to_controller: bool,
}

unsafe extern "system" fn count_owned(hwnd: HWND, param: LPARAM) -> BOOL {
    let state = &mut *(param.0 as *mut Snapshot);
    let mut pid = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if pid == state.expected_process_id && IsWindowVisible(hwnd).as_bool() {
        state.visible_window_count += 1;
        if !IsIconic(hwnd).as_bool() {
            state.non_minimized_visible_window_count += 1;
        }
    }
    BOOL(1)
}

fn inspect(expected_process_id: u32) -> Result<Snapshot> {
    let mut state = Snapshot {
        expected_process_id,
        visible_window_count: 0,
        non_minimized_visible_window_count: 0,
        foreground_belongs_to_controller: false,
    };
    unsafe {
        EnumWindows(
            Some(count_owned),
            LPARAM(&mut state as *mut Snapshot as isize),
        )?;
        let foreground = GetForegroundWindow();
        let mut pid = 0;
        if !foreground.0.is_null() {
            GetWindowThreadProcessId(foreground, Some(&mut pid));
        }
        state.foreground_belongs_to_controller = pid == expected_process_id;
    }
    Ok(state)
}

pub fn run(args: &[String]) -> Result<()> {
    ensure!(args.len() == 1, "window-state需要一个自建控制端进程PID");
    let pid: u32 = args[0].parse()?;
    ensure!(pid > 0, "控制端PID必须大于0");
    println!(
        "RD_CONTROLLER_STATE={}",
        serde_json::to_string(&inspect(pid)?)?
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn an_absent_pid_cannot_be_reported_as_visible_or_foreground() {
        // Negative-control PID on this Windows test fixture.
        let state = inspect(u32::MAX).unwrap();
        assert_eq!(state.visible_window_count, 0);
        assert_eq!(state.non_minimized_visible_window_count, 0);
        assert!(!state.foreground_belongs_to_controller);
    }
}
