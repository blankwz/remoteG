//! 剪贴板同步(文本起步,v0.1/D-013 包4)。
//!
//! 控制端→Agent `ClipboardData{write:true}` → 写本机剪贴板;
//! `write:false` → 读本机剪贴板回发(控制端写入其本机剪贴板)。
//! 首版不含「Agent 剪贴板变化主动推送」(需要消息窗口线程,v0.2 候选)。
//!
//! 日志只记录操作与字节数,**绝不记录剪贴板内容**(DoD 同按键纪律)。

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

/// 最近一次由本程序写入剪贴板后的系统序号（用于自动同步防回环）。
static LAST_WRITTEN_SEQ: AtomicU32 = AtomicU32::new(0);

/// 查询系统剪贴板版本号（Windows 纳秒级无锁整数查询；变更即递增）。
#[cfg(windows)]
pub fn sequence_number() -> u32 {
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
    unsafe { GetClipboardSequenceNumber() }
}

#[cfg(not(windows))]
pub fn sequence_number() -> u32 {
    0
}

/// 启动被控端剪贴板变更自动推送任务（每 400ms 检查序号，仅真实变化且非本端写入时推送文本）。
pub fn spawn_auto_sync(
    ctx: Arc<crate::session::SessionCtx>,
    cancel: tokio_util::sync::CancellationToken,
) {
    #[cfg(not(windows))]
    {
        let _ = (ctx, cancel);
        return;
    }
    #[cfg(windows)]
    tokio::spawn(async move {
        let mut last_seq = sequence_number();
        let mut ticker = tokio::time::interval(Duration::from_millis(400));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                _ = cancel.cancelled() => break,
                _ = ticker.tick() => {}
            }
            let seq = sequence_number();
            if seq == 0 || seq == last_seq {
                continue;
            }
            last_seq = seq;
            if seq == LAST_WRITTEN_SEQ.load(Ordering::Relaxed) {
                continue;
            }
            // 在阻塞线程池读取剪贴板，避免占用 tokio worker；自动推送限制 <= 256 KiB 文本
            let text_opt = tokio::task::spawn_blocking(read_text).await.ok().flatten();
            if let Some(text) = text_opt {
                if !text.is_empty() && text.len() <= 256 * 1024 {
                    if ctx
                        .send(
                            rd_proto::v0::envelope::Msg::Clipboard(rd_proto::v0::ClipboardData {
                                write: false,
                                text,
                            }),
                            0,
                        )
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
            }
        }
    });
}

/// 带短重试的 OpenClipboard（Windows 剪贴板为全局独占锁，短暂被其他进程占用时重试 8 次 × 15ms）。
#[cfg(windows)]
fn open_clipboard_with_retry() -> bool {
    use windows::Win32::System::DataExchange::OpenClipboard;
    for _ in 0..8 {
        if unsafe { OpenClipboard(None) }.is_ok() {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(15));
    }
    false
}

/// 读本机剪贴板文本(CF_UNICODETEXT;打开失败/无文本/非 UTF-16 均返回 None)。
#[cfg(windows)]
pub fn read_text() -> Option<String> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData};
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    use windows::Win32::System::Ole::CF_UNICODETEXT;

    if !open_clipboard_with_retry() {
        return None;
    }
    unsafe {
        let out = (|| {
            let h = GetClipboardData(u32::from(CF_UNICODETEXT.0)).ok()?;
            let p = GlobalLock(HGLOBAL(h.0)) as *const u16;
            if p.is_null() {
                return None;
            }
            // 以 NUL 截断(GLOBALAlloc 的剪贴板文本保证 NUL 结尾,但防御性扫描)
            let mut len = 0usize;
            while *p.add(len) != 0 {
                len += 1;
                if len > 8 * 1024 * 1024 {
                    return None; // 8 MiB 上限,防异常剪贴板内容
                }
            }
            let slice = std::slice::from_raw_parts(p, len);
            let text = String::from_utf16_lossy(slice);
            let _ = GlobalUnlock(HGLOBAL(h.0));
            if text.is_empty() {
                None
            } else {
                Some(text)
            }
        })();
        let _ = CloseClipboard();
        out
    }
}

/// 写本机剪贴板文本(失败返回 false;内容不落日志)。
#[cfg(windows)]
pub fn write_text(text: &str) -> bool {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    use windows::Win32::System::Ole::CF_UNICODETEXT;

    if !open_clipboard_with_retry() {
        return false;
    }
    unsafe {
        let ok = (|| {
            let _ = EmptyClipboard();
            let mut utf16: Vec<u16> = text.encode_utf16().collect();
            utf16.push(0); // NUL 结尾
            let bytes = utf16.len() * 2;
            let h = GlobalAlloc(GMEM_MOVEABLE, bytes).ok()?;
            let p = GlobalLock(h) as *mut u16;
            if p.is_null() {
                return None;
            }
            std::ptr::copy_nonoverlapping(utf16.as_ptr(), p, utf16.len());
            let _ = GlobalUnlock(h);
            SetClipboardData(u32::from(CF_UNICODETEXT.0), Some(HANDLE(h.0))).ok()?;
            Some(())
        })()
        .is_some();
        let _ = CloseClipboard();
        if ok {
            LAST_WRITTEN_SEQ.store(sequence_number(), Ordering::Relaxed);
        }
        ok
    }
}

#[cfg(target_os = "macos")]
pub fn read_text() -> Option<String> {
    let out = std::process::Command::new("pbpaste").output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

#[cfg(target_os = "macos")]
pub fn write_text(text: &str) -> bool {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let Ok(mut child) = Command::new("pbcopy").stdin(Stdio::piped()).spawn() else {
        return false;
    };
    if let Some(mut stdin) = child.stdin.take() {
        if stdin.write_all(text.as_bytes()).is_err() {
            return false;
        }
    }
    child.wait().is_ok_and(|s| s.success())
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn read_text() -> Option<String> {
    None
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn write_text(_text: &str) -> bool {
    false
}
