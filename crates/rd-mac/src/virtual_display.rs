//! macOS 后台软件虚拟副屏管理（基于 Apple `CGVirtualDisplay` 动态运行时 SPI，免装内核驱动）。
//!
//! 隔离封装 Objective-C Runtime 调用，零私有头文件、零外部 ObjC/Swift 构建依赖。
//! 用于将远控单应用或特定分辨率会话隔离到后台虚拟显示器，避免打扰物理主屏。

#![allow(non_camel_case_types)]

/// 虚拟显示器配置。
#[derive(Debug, Clone, PartialEq)]
pub struct VirtualDisplayConfig {
    pub name: String,
    pub max_pixels_wide: u32,
    pub max_pixels_high: u32,
    pub logical_width: u32,
    pub logical_height: u32,
    pub hi_dpi: bool,
    pub refresh_hz: f64,
}

impl Default for VirtualDisplayConfig {
    fn default() -> Self {
        Self {
            name: "remoteG Virtual Display".to_string(),
            max_pixels_wide: 3840,
            max_pixels_high: 2400,
            logical_width: 1920,
            logical_height: 1200,
            hi_dpi: true,
            refresh_hz: 60.0,
        }
    }
}

/// 虚拟屏窗口可放置安全区域（扣除顶部菜单栏与边缘留白）。
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlacementArea {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// 默认菜单栏安全顶边距与侧边距（px）。
pub const DEFAULT_TOP_MARGIN: f64 = 40.0;
pub const DEFAULT_SIDE_MARGIN: f64 = 16.0;

/// 根据虚拟屏边界计算窗口摆放安全区域。
pub fn compute_placement_area(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    top_margin: f64,
    side_margin: f64,
) -> Option<PlacementArea> {
    if width <= side_margin * 2.0 || height <= top_margin + side_margin {
        return None;
    }
    Some(PlacementArea {
        x: x + side_margin,
        y: y + top_margin,
        width: width - side_margin * 2.0,
        height: height - top_margin - side_margin,
    })
}

/// 检测当前系统是否支持 `CGVirtualDisplay` SPI（macOS 14+ 原生支持，非 macOS 返回 `false`）。
pub fn is_supported() -> bool {
    #[cfg(target_os = "macos")]
    {
        macos_impl::classes_available()
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

/// macOS 虚拟显示器管理器（持有强引用并在 `Drop` 时自动撤销虚拟屏，绝不泄漏幽灵屏）。
#[derive(Default)]
pub struct VirtualDisplayManager {
    #[cfg(target_os = "macos")]
    handle: Option<macos_impl::ObjcDisplayHandle>,
    #[cfg(not(target_os = "macos"))]
    display_id: Option<u32>,
}

impl VirtualDisplayManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn display_id(&self) -> Option<u32> {
        #[cfg(target_os = "macos")]
        {
            self.handle.as_ref().map(|h| h.display_id)
        }
        #[cfg(not(target_os = "macos"))]
        {
            self.display_id
        }
    }

    pub fn is_active(&self) -> bool {
        self.display_id().is_some()
    }

    /// 返回当前虚拟屏在全局桌面坐标系中的边界 `(x, y, width, height)`。
    pub fn display_bounds(&self) -> Option<(i32, i32, u32, u32)> {
        let id = self.display_id()?;
        #[cfg(target_os = "macos")]
        {
            let rect = unsafe { crate::ffi::CGDisplayBounds(id) };
            if rect.size.width <= 0.0 || rect.size.height <= 0.0 {
                return None;
            }
            Some((
                rect.origin.x.round() as i32,
                rect.origin.y.round() as i32,
                rect.size.width.round() as u32,
                rect.size.height.round() as u32,
            ))
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = id;
            None
        }
    }

    /// 确保虚拟屏已激活并返回 `CGDirectDisplayID`。
    pub fn ensure_active(&mut self, cfg: &VirtualDisplayConfig) -> anyhow::Result<u32> {
        if let Some(id) = self.display_id() {
            return Ok(id);
        }
        #[cfg(target_os = "macos")]
        {
            let h = macos_impl::create_virtual_display(cfg)?;
            let id = h.display_id;
            self.handle = Some(h);
            Ok(id)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = cfg;
            anyhow::bail!("CGVirtualDisplay 仅在 macOS 14+ 可用")
        }
    }

    /// 主动销毁虚拟屏（释放 ObjC 对象）。
    pub fn destroy(&mut self) {
        #[cfg(target_os = "macos")]
        {
            self.handle = None;
        }
        #[cfg(not(target_os = "macos"))]
        {
            self.display_id = None;
        }
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use std::ffi::{c_char, c_void, CString};

    use super::VirtualDisplayConfig;

    type Id = *mut c_void;
    type Class = *mut c_void;
    type Sel = *mut c_void;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    #[link(name = "objc", kind = "dylib")]
    extern "C" {
        fn objc_getClass(name: *const c_char) -> Class;
        fn sel_registerName(name: *const c_char) -> Sel;
        fn objc_msgSend();
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: *const c_void);
    }

    pub struct ObjcDisplayHandle {
        obj: Id,
        pub display_id: u32,
    }

    // CGVirtualDisplay ObjC 对象由 VirtualDisplayManager 在互斥槽位中独占持有并在 Drop 释放，可安全跨线程转移所有权。
    unsafe impl Send for ObjcDisplayHandle {}

    impl Drop for ObjcDisplayHandle {
        fn drop(&mut self) {
            if !self.obj.is_null() {
                unsafe {
                    let release_sel = sel("release");
                    msg0_void(self.obj, release_sel);
                }
                self.obj = std::ptr::null_mut();
            }
        }
    }

    unsafe fn cls(name: &str) -> Class {
        let c = CString::new(name).unwrap_or_default();
        objc_getClass(c.as_ptr())
    }

    unsafe fn sel(name: &str) -> Sel {
        let c = CString::new(name).unwrap_or_default();
        sel_registerName(c.as_ptr())
    }

    unsafe fn msg0_id(target: Id, s: Sel) -> Id {
        let f: extern "C" fn(Id, Sel) -> Id = std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s)
    }

    unsafe fn msg0_u32(target: Id, s: Sel) -> u32 {
        let f: extern "C" fn(Id, Sel) -> u32 = std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s)
    }

    unsafe fn msg0_void(target: Id, s: Sel) {
        let f: extern "C" fn(Id, Sel) = std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s);
    }

    unsafe fn msg1_id(target: Id, s: Sel, a1: Id) -> Id {
        let f: extern "C" fn(Id, Sel, Id) -> Id = std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s, a1)
    }

    unsafe fn msg1_void(target: Id, s: Sel, a1: Id) {
        let f: extern "C" fn(Id, Sel, Id) = std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s, a1);
    }

    unsafe fn msg1_bool(target: Id, s: Sel, a1: Id) -> bool {
        let f: extern "C" fn(Id, Sel, Id) -> bool =
            std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s, a1)
    }

    unsafe fn msg1_u32_void(target: Id, s: Sel, a1: u32) {
        let f: extern "C" fn(Id, Sel, u32) = std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s, a1);
    }

    unsafe fn msg1_size_void(target: Id, s: Sel, a1: CGSize) {
        let f: extern "C" fn(Id, Sel, CGSize) = std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s, a1);
    }

    unsafe fn msg3_mode_init(target: Id, s: Sel, w: u32, h: u32, hz: f64) -> Id {
        let f: extern "C" fn(Id, Sel, u32, u32, f64) -> Id =
            std::mem::transmute(objc_msgSend as *const c_void);
        f(target, s, w, h, hz)
    }

    unsafe fn ns_string(s: &str) -> Id {
        let ns_str_cls = cls("NSString");
        let alloc = msg0_id(ns_str_cls, sel("alloc"));
        let c = CString::new(s).unwrap_or_default();
        let f: extern "C" fn(Id, Sel, *const c_char) -> Id =
            std::mem::transmute(objc_msgSend as *const c_void);
        f(alloc, sel("initWithUTF8String:"), c.as_ptr())
    }

    pub fn classes_available() -> bool {
        unsafe {
            !cls("CGVirtualDisplayDescriptor").is_null()
                && !cls("CGVirtualDisplay").is_null()
                && !cls("CGVirtualDisplaySettings").is_null()
                && !cls("CGVirtualDisplayMode").is_null()
        }
    }

    pub fn create_virtual_display(cfg: &VirtualDisplayConfig) -> anyhow::Result<ObjcDisplayHandle> {
        if !classes_available() {
            anyhow::bail!("当前 macOS 系统未暴露 CGVirtualDisplay SPI");
        }
        unsafe {
            let desc_cls = cls("CGVirtualDisplayDescriptor");
            let disp_cls = cls("CGVirtualDisplay");
            let settings_cls = cls("CGVirtualDisplaySettings");
            let mode_cls = cls("CGVirtualDisplayMode");

            let desc = msg0_id(msg0_id(desc_cls, sel("alloc")), sel("init"));
            if desc.is_null() {
                anyhow::bail!("创建 CGVirtualDisplayDescriptor 失败");
            }
            let name_ns = ns_string(&cfg.name);
            msg1_void(desc, sel("setName:"), name_ns);
            CFRelease(name_ns);
            msg1_u32_void(desc, sel("setMaxPixelsWide:"), cfg.max_pixels_wide);
            msg1_u32_void(desc, sel("setMaxPixelsHigh:"), cfg.max_pixels_high);
            msg1_size_void(
                desc,
                sel("setSizeInMillimeters:"),
                CGSize {
                    width: 600.0,
                    height: 375.0,
                },
            );

            let display = msg1_id(
                msg0_id(disp_cls, sel("alloc")),
                sel("initWithDescriptor:"),
                desc,
            );
            msg0_void(desc, sel("release"));
            if display.is_null() {
                anyhow::bail!("CGVirtualDisplay 初始化失败");
            }

            let mode = msg3_mode_init(
                msg0_id(mode_cls, sel("alloc")),
                sel("initWithWidth:height:refreshRate:"),
                cfg.logical_width,
                cfg.logical_height,
                cfg.refresh_hz,
            );
            if mode.is_null() {
                msg0_void(display, sel("release"));
                anyhow::bail!("CGVirtualDisplayMode 初始化失败");
            }

            let ns_array_cls = cls("NSArray");
            let array_with_obj: extern "C" fn(Id, Sel, Id) -> Id =
                std::mem::transmute(objc_msgSend as *const c_void);
            let modes = array_with_obj(ns_array_cls, sel("arrayWithObject:"), mode);
            msg0_void(mode, sel("release"));

            let settings = msg0_id(msg0_id(settings_cls, sel("alloc")), sel("init"));
            msg1_u32_void(settings, sel("setHiDPI:"), u32::from(cfg.hi_dpi));
            msg1_void(settings, sel("setModes:"), modes);

            let ok = msg1_bool(display, sel("applySettings:"), settings);
            msg0_void(settings, sel("release"));
            if !ok {
                msg0_void(display, sel("release"));
                anyhow::bail!("CGVirtualDisplay applySettings 失败");
            }

            let display_id = msg0_u32(display, sel("displayID"));
            if display_id == 0 {
                msg0_void(display, sel("release"));
                anyhow::bail!("CGVirtualDisplay 返回无效 displayID=0");
            }
            tracing::info!(display_id, name = %cfg.name, "macOS 后台虚拟副屏已创建");
            Ok(ObjcDisplayHandle {
                obj: display,
                display_id,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_config_and_placement_area_work() {
        let cfg = VirtualDisplayConfig::default();
        assert_eq!(cfg.logical_width, 1920);
        assert_eq!(cfg.logical_height, 1200);
        assert!(cfg.hi_dpi);

        let area = compute_placement_area(
            0.0,
            0.0,
            1920.0,
            1200.0,
            DEFAULT_TOP_MARGIN,
            DEFAULT_SIDE_MARGIN,
        )
        .expect("valid placement area");
        assert_eq!(area.x, 16.0);
        assert_eq!(area.y, 40.0);
        assert_eq!(area.width, 1888.0);
        assert_eq!(area.height, 1144.0);

        assert!(compute_placement_area(0.0, 0.0, 20.0, 20.0, 40.0, 16.0).is_none());
    }

    #[test]
    fn probe_is_supported_does_not_panic() {
        let _ = is_supported();
        let mut mgr = VirtualDisplayManager::new();
        assert!(!mgr.is_active());
        assert_eq!(mgr.display_id(), None);
        mgr.destroy();
    }
}
