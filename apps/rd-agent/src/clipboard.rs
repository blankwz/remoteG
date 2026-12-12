//! 剪贴板同步(文本起步,v0.1/D-013 包4)。
//!
//! 控制端→Agent `ClipboardData{write:true}` → 写本机剪贴板;
//! `write:false` → 读本机剪贴板回发(控制端写入其本机剪贴板)。
//! 首版不含「Agent 剪贴板变化主动推送」(需要消息窗口线程,v0.2 候选)。
//!
//! 日志只记录操作与字节数,**绝不记录剪贴板内容**(DoD 同按键纪律)。

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
#[cfg(any(windows, target_os = "macos"))]
use std::time::Duration;

/// 最近一次由本程序写入剪贴板后的系统序号（用于自动同步防回环）。
static LAST_WRITTEN_SEQ: AtomicU32 = AtomicU32::new(0);

#[derive(Default)]
struct EchoState {
    last_written_text_hash: String,
    last_written_img_hash: String,
}

fn echo_state() -> &'static Mutex<EchoState> {
    static STATE: OnceLock<Mutex<EchoState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(EchoState::default()))
}

fn record_remote_written_text(text: &str) {
    if text.is_empty() {
        return;
    }
    let hash = sha256_hex(text.as_bytes());
    let mut guard = echo_state().lock().expect("clipboard echo 锁中毒");
    guard.last_written_text_hash = hash;
}

fn record_remote_written_image(png_bytes: &[u8]) {
    if png_bytes.is_empty() {
        return;
    }
    let hash = sha256_hex(png_bytes);
    let mut guard = echo_state().lock().expect("clipboard echo 锁中毒");
    guard.last_written_img_hash = hash;
}

/// 比较当前剪贴板摘要与上次已见值及远端回写值；仅本地真实变更时返回 `true`。
#[cfg(any(target_os = "macos", test))]
fn should_push_hash(last_seen: &mut String, remote_written: &str, current_hash: &str) -> bool {
    if current_hash.is_empty() || current_hash == *last_seen {
        return false;
    }
    *last_seen = current_hash.to_string();
    if !remote_written.is_empty() && current_hash == remote_written {
        return false;
    }
    true
}

/// 剪贴板图片传输上限（8 MiB）。
pub const MAX_CLIPBOARD_IMAGE_BYTES: usize = 8 * 1024 * 1024;
/// 剪贴板自动推送图片上限（4 MiB，控制流量）。
#[cfg(any(windows, target_os = "macos"))]
const MAX_AUTO_PUSH_IMAGE_BYTES: usize = 4 * 1024 * 1024;
/// 剪贴板图片宽高安全上限，防恶意超大图 OOM。
const MAX_CLIPBOARD_IMAGE_DIM: u32 = 8192;

/// 计算字节切片的 SHA-256 十六进制摘要（用于剪贴板图片去重）。
pub fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

/// 将 RGBA 像素缓冲编码为 PNG 字节流。
pub fn encode_rgba_to_png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    if width == 0
        || height == 0
        || width > MAX_CLIPBOARD_IMAGE_DIM
        || height > MAX_CLIPBOARD_IMAGE_DIM
    {
        return None;
    }
    let expected = (width as usize).checked_mul(height as usize)?.checked_mul(4)?;
    if rgba.len() != expected {
        return None;
    }
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    if out.len() > MAX_CLIPBOARD_IMAGE_BYTES {
        return None;
    }
    Some(out)
}

/// 将 PNG 字节流解码为 `(width, height, rgba8)`（自动处理 RGB / Grayscale / Indexed 等色彩格式）。
pub fn decode_png_to_rgba(png_bytes: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    if png_bytes.is_empty() || png_bytes.len() > MAX_CLIPBOARD_IMAGE_BYTES {
        return None;
    }
    let mut decoder = png::Decoder::new(std::io::Cursor::new(png_bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
    let mut reader = decoder.read_info().ok()?;
    let info = reader.info();
    if info.width == 0
        || info.height == 0
        || info.width > MAX_CLIPBOARD_IMAGE_DIM
        || info.height > MAX_CLIPBOARD_IMAGE_DIM
    {
        return None;
    }
    let buf_size = reader.output_buffer_size();
    if buf_size == 0 || buf_size > (MAX_CLIPBOARD_IMAGE_DIM as usize) * (MAX_CLIPBOARD_IMAGE_DIM as usize) * 4 {
        return None;
    }
    let mut buf = vec![0u8; buf_size];
    let frame = reader.next_frame(&mut buf).ok()?;
    let data = &buf[..frame.buffer_size()];
    let rgba = match frame.color_type {
        png::ColorType::Rgba => data.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity((frame.width * frame.height * 4) as usize);
            for px in data.chunks_exact(3) {
                out.extend_from_slice(&[px[0], px[1], px[2], 255]);
            }
            out
        }
        png::ColorType::GrayscaleAlpha => {
            let mut out = Vec::with_capacity((frame.width * frame.height * 4) as usize);
            for px in data.chunks_exact(2) {
                out.extend_from_slice(&[px[0], px[0], px[0], px[1]]);
            }
            out
        }
        png::ColorType::Grayscale => {
            let mut out = Vec::with_capacity((frame.width * frame.height * 4) as usize);
            for &g in data {
                out.extend_from_slice(&[g, g, g, 255]);
            }
            out
        }
        png::ColorType::Indexed => return None,
    };
    Some((frame.width, frame.height, rgba))
}

/// 读取本机剪贴板图片并编码为 PNG（基于跨平台 `arboard`）。
pub fn read_image_png() -> Option<Vec<u8>> {
    let mut cb = arboard::Clipboard::new().ok()?;
    let img = cb.get_image().ok()?;
    let width = u32::try_from(img.width).ok()?;
    let height = u32::try_from(img.height).ok()?;
    encode_rgba_to_png(width, height, img.bytes.as_ref())
}

/// 将 PNG 图片写入本机剪贴板（基于跨平台 `arboard`；Windows 上记录序号防自同步回环）。
pub fn write_image_png(png_bytes: &[u8]) -> bool {
    let Some((width, height, rgba)) = decode_png_to_rgba(png_bytes) else {
        return false;
    };
    let Ok(mut cb) = arboard::Clipboard::new() else {
        return false;
    };
    let ok = cb
        .set_image(arboard::ImageData {
            width: width as usize,
            height: height as usize,
            bytes: std::borrow::Cow::Owned(rgba),
        })
        .is_ok();
    if ok {
        LAST_WRITTEN_SEQ.store(sequence_number(), Ordering::Relaxed);
        record_remote_written_image(png_bytes);
    }
    ok
}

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

/// 启动被控端剪贴板变更自动推送任务（Windows 依赖系统序号，macOS 轮询并带 SHA-256 防回环守卫）。
pub fn spawn_auto_sync(
    ctx: Arc<crate::session::SessionCtx>,
    cancel: tokio_util::sync::CancellationToken,
) {
    #[cfg(all(not(windows), not(target_os = "macos")))]
    {
        let _ = (ctx, cancel);
        return;
    }
    #[cfg(target_os = "macos")]
    tokio::spawn(async move {
        let mut initialized = false;
        let mut last_text_hash = String::new();
        let mut last_img_hash = String::new();
        let mut ticker = tokio::time::interval(Duration::from_millis(700));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            tokio::select! {
                _ = cancel.cancelled() => break,
                _ = ticker.tick() => {}
            }

            let text_opt = tokio::task::spawn_blocking(read_text).await.ok().flatten();
            if !initialized {
                initialized = true;
                if let Some(ref txt) = text_opt {
                    if !txt.is_empty() && txt.len() <= 256 * 1024 {
                        last_text_hash = sha256_hex(txt.as_bytes());
                    }
                } else if let Some(img) = tokio::task::spawn_blocking(read_image_png).await.ok().flatten() {
                    if !img.is_empty() && img.len() <= MAX_AUTO_PUSH_IMAGE_BYTES {
                        last_img_hash = sha256_hex(&img);
                    }
                }
                continue;
            }

            if let Some(text) = text_opt {
                if !text.is_empty() && text.len() <= 256 * 1024 {
                    let hash = sha256_hex(text.as_bytes());
                    let remote_written = echo_state()
                        .lock()
                        .expect("clipboard echo 锁中毒")
                        .last_written_text_hash
                        .clone();
                    if should_push_hash(&mut last_text_hash, &remote_written, &hash) {
                        if ctx
                            .send(
                                rd_proto::v0::envelope::Msg::Clipboard(rd_proto::v0::ClipboardData {
                                    write: false,
                                    text,
                                    ..Default::default()
                                }),
                                0,
                            )
                            .await
                            .is_err()
                        {
                            break;
                        }
                    }
                    continue;
                }
            }

            if let Some(image_png) = tokio::task::spawn_blocking(read_image_png).await.ok().flatten() {
                if !image_png.is_empty() && image_png.len() <= MAX_AUTO_PUSH_IMAGE_BYTES {
                    let hash = sha256_hex(&image_png);
                    let remote_written = echo_state()
                        .lock()
                        .expect("clipboard echo 锁中毒")
                        .last_written_img_hash
                        .clone();
                    if should_push_hash(&mut last_img_hash, &remote_written, &hash) {
                        if ctx
                            .send(
                                rd_proto::v0::envelope::Msg::Clipboard(rd_proto::v0::ClipboardData {
                                    write: false,
                                    text: String::new(),
                                    image_png,
                                    mime_type: "image/png".to_string(),
                                    content_hash: hash,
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
        }
    });
    #[cfg(windows)]
    tokio::spawn(async move {
        let mut last_seq = sequence_number();
        let mut last_img_hash = String::new();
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
                                ..Default::default()
                            }),
                            0,
                        )
                        .await
                        .is_err()
                    {
                        break;
                    }
                    continue;
                }
            }
            // 无文本时尝试读取图片（<= 4 MiB 且 SHA-256 变化才推送）
            if let Some(image_png) = tokio::task::spawn_blocking(read_image_png).await.ok().flatten()
            {
                if !image_png.is_empty() && image_png.len() <= MAX_AUTO_PUSH_IMAGE_BYTES {
                    let hash = sha256_hex(&image_png);
                    if hash != last_img_hash {
                        last_img_hash = hash.clone();
                        if ctx
                            .send(
                                rd_proto::v0::envelope::Msg::Clipboard(
                                    rd_proto::v0::ClipboardData {
                                        write: false,
                                        text: String::new(),
                                        image_png,
                                        mime_type: "image/png".to_string(),
                                        content_hash: hash,
                                    },
                                ),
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
    use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, SetClipboardData};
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
    let ok = child.wait().is_ok_and(|s| s.success());
    if ok {
        record_remote_written_text(text);
    }
    ok
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn read_text() -> Option<String> {
    None
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn write_text(_text: &str) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_roundtrip_and_hash_work() {
        let rgba = vec![
            255, 0, 0, 255, // red
            0, 255, 0, 255, // green
            0, 0, 255, 255, // blue
            255, 255, 255, 128, // translucent white
        ];
        let png_bytes = encode_rgba_to_png(2, 2, &rgba).expect("encode 2x2 png");
        assert!(!png_bytes.is_empty());
        let h1 = sha256_hex(&png_bytes);
        let h2 = sha256_hex(&png_bytes);
        assert_eq!(h1.len(), 64);
        assert_eq!(h1, h2);

        let (w, h, decoded) = decode_png_to_rgba(&png_bytes).expect("decode 2x2 png");
        assert_eq!((w, h), (2, 2));
        assert_eq!(decoded, rgba);
    }

    #[test]
    fn reject_invalid_or_oversized_png_inputs() {
        assert!(encode_rgba_to_png(0, 10, &[]).is_none());
        assert!(encode_rgba_to_png(9000, 10, &[]).is_none());
        assert!(encode_rgba_to_png(2, 2, &[0u8; 4]).is_none());
        assert!(decode_png_to_rgba(b"not a png").is_none());
        assert!(decode_png_to_rgba(&[]).is_none());
    }

    #[test]
    fn echo_guard_suppresses_remote_writes_and_emits_local_changes() {
        let mut last_seen = String::from("h0");
        assert!(!should_push_hash(&mut last_seen, "", ""));
        assert!(!should_push_hash(&mut last_seen, "", "h0"));

        // 远端刚刚写入的摘要不应再次回推给控制端
        assert!(!should_push_hash(&mut last_seen, "remote-h1", "remote-h1"));
        assert_eq!(last_seen, "remote-h1");

        // 同一内容轮询不重复触发
        assert!(!should_push_hash(&mut last_seen, "remote-h1", "remote-h1"));

        // 本机用户在主机侧新复制了内容时立即推送
        assert!(should_push_hash(&mut last_seen, "remote-h1", "local-h2"));
        assert_eq!(last_seen, "local-h2");
    }
}
