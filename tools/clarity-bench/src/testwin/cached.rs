//! Two persistent GDI buffers. Static artwork is rendered once per size.
use anyhow::{ensure, Result};
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, ReleaseDC,
    SelectObject, HBITMAP, HDC, HGDIOBJ, SRCCOPY,
};

struct Buffer {
    dc: HDC,
    bitmap: HBITMAP,
    original: HGDIOBJ,
}
impl Buffer {
    unsafe fn new(reference: HDC, w: i32, h: i32) -> Result<Self> {
        let dc = CreateCompatibleDC(Some(reference));
        ensure!(!dc.0.is_null(), "创建测试源缓存DC失败");
        let bitmap = CreateCompatibleBitmap(reference, w, h);
        if bitmap.0.is_null() {
            let _ = DeleteDC(dc);
            anyhow::bail!("创建测试源缓存位图失败");
        }
        let original = SelectObject(dc, bitmap.into());
        if original.0.is_null() || original.0 as isize == -1 {
            let _ = DeleteObject(bitmap.into());
            let _ = DeleteDC(dc);
            anyhow::bail!("选择测试源缓存位图失败");
        }
        Ok(Self {
            dc,
            bitmap,
            original,
        })
    }
}
impl Drop for Buffer {
    fn drop(&mut self) {
        unsafe {
            let _ = SelectObject(self.dc, self.original);
            let _ = DeleteObject(self.bitmap.into());
            let _ = DeleteDC(self.dc);
        }
    }
}

pub(super) struct SceneCache {
    background: Buffer,
    frame: Buffer,
    w: i32,
    h: i32,
}
impl SceneCache {
    pub(super) unsafe fn new(hwnd: HWND, w: i32, h: i32) -> Result<Self> {
        let reference = GetDC(Some(hwnd));
        ensure!(!reference.0.is_null(), "获取测试窗口DC失败");
        let result = (|| {
            Ok(Self {
                background: Buffer::new(reference, w, h)?,
                frame: Buffer::new(reference, w, h)?,
                w,
                h,
            })
        })();
        // Do not hold the window's front DC while building the static artwork.
        ReleaseDC(Some(hwnd), reference);
        result
    }
    pub(super) fn matches(&self, w: i32, h: i32) -> bool {
        self.w == w && self.h == h
    }
    pub(super) fn background_dc(&self) -> HDC {
        self.background.dc
    }
    pub(super) fn frame_dc(&self) -> HDC {
        self.frame.dc
    }
    pub(super) unsafe fn reset_frame(&self) -> Result<()> {
        BitBlt(
            self.frame.dc,
            0,
            0,
            self.w,
            self.h,
            Some(self.background.dc),
            0,
            0,
            SRCCOPY,
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::System::Threading::{GetCurrentProcess, GetGuiResources, GR_GDIOBJECTS};

    #[test]
    fn repeated_cache_recreation_releases_its_actual_gdi_objects() {
        unsafe {
            // A compatibility DC only: no desktop pixels are read or output.
            let warmup = SceneCache::new(HWND::default(), 64, 64).unwrap();
            warmup.reset_frame().unwrap();
            drop(warmup);
            let process = GetCurrentProcess();
            let before = GetGuiResources(process, GR_GDIOBJECTS);
            for (w, h) in [(64, 64), (800, 600), (1280, 720)]
                .into_iter()
                .cycle()
                .take(24)
            {
                let cache = SceneCache::new(HWND::default(), w, h).unwrap();
                cache.reset_frame().unwrap();
                let live = GetGuiResources(process, GR_GDIOBJECTS);
                assert!(
                    live >= before + 4,
                    "native counter must observe two DCs and two bitmaps"
                );
                drop(cache);
            }
            assert_eq!(GetGuiResources(process, GR_GDIOBJECTS), before);
        }
    }
}
