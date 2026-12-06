//! WGC 会话：按 HWND 建立捕获流，输出客户区 BGRA 帧。
//!
//! 管线：`D3D11CreateDevice`（BGRA_SUPPORT）→ `CreateDirect3D11DeviceFromDXGIDevice`
//! → `IGraphicsCaptureItemInterop::CreateForWindow` → `Direct3D11CaptureFramePool::
//! CreateFreeThreaded`（BGRA8、2 缓冲）→ `FrameArrived` 回调中取纹理 → staging
//! 拷贝 → `Map` 读回 → 按 `crop` 裁客户区 → `crossbeam_channel::bounded(1)`
//! 满则丢旧帧。

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use anyhow::{anyhow, bail, Context, Result};
use crossbeam_channel::{Receiver, Sender, TrySendError};
use windows::core::{factory, IInspectable, Interface};
use windows::Foundation::TypedEventHandler;
use windows::Graphics::Capture::{
    Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureDirtyRegionMode,
    GraphicsCaptureItem, GraphicsCaptureSession,
};
use windows::Graphics::DirectX::Direct3D11::{IDirect3DDevice, IDirect3DSurface};
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::{HMODULE, HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_UNKNOWN};
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Multithread, ID3D11Texture2D,
    D3D11_BIND_RENDER_TARGET, D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
    D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC,
    D3D11_USAGE_DEFAULT, D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Dxgi::Common::DXGI_SAMPLE_DESC;
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter, IDXGIDevice, IDXGIFactory1,
};
use windows::Win32::Graphics::Gdi::{
    ClientToScreen, EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW,
};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
use windows::Win32::System::WinRT::Direct3D11::{
    CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::UI::HiDpi::{
    SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClientRect, GetCursorPos, GetWindowRect, IsIconic, IsWindow, SetCursorPos,
};

use crate::crop::{client_rect_in_frame, Rect};

const FORMAT: DirectXPixelFormat = DirectXPixelFormat::B8G8R8A8UIntNormalized;
const BUFFER_COUNT: i32 = 2;

/// `IDirect3DDevice` 包装。WGC 的 `Direct3D11CaptureFramePool`（free-threaded）设计上
/// 允许跨线程 Recreate，其包装的 D3D 设备对象为 agile 对象；windows-rs 0.62 未为该
/// WinRT 接口生成 Send/Sync，这里显式声明以跨回调线程共享。
#[derive(Clone)]
struct AgileDevice(IDirect3DDevice);
unsafe impl Send for AgileDevice {}
unsafe impl Sync for AgileDevice {}

/// 捕获配置。
pub struct CaptureOptions {
    /// 帧率上限（每秒最多投递多少帧；WGC 只在窗口有更新时推帧，静止窗口无帧）。
    pub max_fps: u32,
}

impl Default for CaptureOptions {
    fn default() -> Self {
        Self { max_fps: 144 }
    }
}

/// GPU 显存内捕获帧（零拷贝直通给硬编 `ID3D11VideoProcessor` → `AV_PIX_FMT_D3D11`）。
#[derive(Clone)]
pub struct GpuSurface {
    pub device: ID3D11Device,
    pub context: ID3D11DeviceContext,
    /// 已从 WGC 帧池显存内 `CopyResource` 出的独立 `DEFAULT` 纹理（BGRA8），可安全跨线程消费。
    texture: Arc<ID3D11Texture2D>,
    /// 源纹理内客户区物理裁剪区域（全屏为 `0,0,w,h`；单窗口为客户区矩形）。
    pub crop_rect: Rect,
}

impl GpuSurface {
    pub(crate) fn from_lease(
        device: ID3D11Device,
        context: ID3D11DeviceContext,
        texture: Arc<ID3D11Texture2D>,
        crop_rect: Rect,
    ) -> Self {
        Self {
            device,
            context,
            texture,
            crop_rect,
        }
    }
    /// Submit all reads on `context` before releasing this surface. The capture
    /// pool cannot overwrite the texture while any surface clone is held.
    pub fn texture(&self) -> &ID3D11Texture2D {
        &self.texture
    }
}

fn available_slot<T>(pool: &[Arc<T>], start: usize) -> Option<usize> {
    (0..pool.len())
        .map(|offset| (start + offset) % pool.len())
        .find(|&idx| Arc::strong_count(&pool[idx]) == 1)
}

/// 一帧客户区像素。`data` 为紧凑行排布（行距 = `stride`），BGRA8。
/// 当开启 `gpu_zero_copy` 且本帧未请求按需 CPU 读回时，`data` 为空、`gpu` 为 `Some(...)`。
pub struct CapturedFrame {
    pub width: u32,
    pub height: u32,
    pub stride: u32,
    /// BGRA，客户区尺寸；纯 GPU 零拷贝帧为空 `Vec`。
    pub data: Vec<u8>,
    /// GPU 显存纹理句柄（零拷贝模式为 `Some`）。
    pub gpu: Option<GpuSurface>,
    /// 相对客户区的脏区；系统不支持 WGC 脏区（Win11 24H2 前）时为 `None`（由 T-010 块比对兜底）。
    pub dirty: Option<Vec<Rect>>,
    /// 与上一投递帧相比窗口内容尺寸（WGC `ContentSize`，含非客户区边框）发生了
    /// 变化（首帧为 false）。信号为粘性：通道满丢旧帧时，未送达的 `resized`
    /// 会转移到后续帧，消费端不会因背压而错过。
    pub resized: bool,
    pub captured_at: Instant,
    /// Compositor QPC projected onto this host's wall clock; missing on API failure.
    pub clock: Option<crate::clock::CaptureClock>,
    pub capture_ready_unix_us: u64,
    /// GPU→CPU 读回耗时（CopyResource + Map + 行拷贝），供 DoD「60fps 单帧读回 <8ms」验证。
    /// 纯 GPU 零拷贝帧记录显存内 `CopyResource` 耗时（通常 <0.1ms）。
    pub readback: Duration,
}

/// 窗口捕获会话。`stop(self)` 或 Drop 时关闭会话并停止推帧。
pub struct WindowCapture {
    session: GraphicsCaptureSession,
    pool: Direct3D11CaptureFramePool,
    frame_arrived_token: i64,
    // 持有 Shared 强引用：回调闭包只持 Weak，Drop（先移除回调再 Close）后回调不会再复活它。
    _shared: Arc<Shared>,
}

/// 已连接的显示器信息（主显示器排在索引 0）。
#[derive(Debug, Clone)]
pub struct MonitorInfo {
    /// 排序后的显示器序号（0 = 主显示器）。
    pub index: u32,
    /// Win32 `HMONITOR` 句柄值。
    pub hmonitor: isize,
    /// 显示名称（如 `主显示器`、`显示器 2`）。
    pub name: String,
    /// 屏幕物理像素坐标与尺寸。
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub primary: bool,
}

/// 枚举当前所有活动显示器（Per-Monitor-V2 物理像素；主显示器固定排首位）。
pub fn list_monitors() -> Vec<MonitorInfo> {
    let old = unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let mut raw: Vec<MonitorInfo> = Vec::new();
    unsafe extern "system" fn enum_proc(
        hmon: HMONITOR,
        _hdc: HDC,
        _rc: *mut RECT,
        data: LPARAM,
    ) -> windows::core::BOOL {
        let out = &mut *(data.0 as *mut Vec<MonitorInfo>);
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmon, &mut info.monitorInfo as *mut _ as *mut _).as_bool() {
            let r = info.monitorInfo.rcMonitor;
            let primary = (info.monitorInfo.dwFlags & 1) != 0; // MONITORINFOF_PRIMARY = 1
            let w = (r.right - r.left).max(0) as u32;
            let h = (r.bottom - r.top).max(0) as u32;
            if w > 0 && h > 0 {
                out.push(MonitorInfo {
                    index: 0,
                    hmonitor: hmon.0 as isize,
                    name: String::new(),
                    x: r.left,
                    y: r.top,
                    width: w,
                    height: h,
                    primary,
                });
            }
        }
        windows::core::BOOL(1)
    }
    unsafe {
        let _ = EnumDisplayMonitors(
            None,
            None,
            Some(enum_proc),
            LPARAM(&mut raw as *mut Vec<MonitorInfo> as isize),
        );
        SetThreadDpiAwarenessContext(old);
    }
    raw.sort_by(|a, b| {
        b.primary
            .cmp(&a.primary)
            .then(a.x.cmp(&b.x))
            .then(a.y.cmp(&b.y))
    });
    for (i, m) in raw.iter_mut().enumerate() {
        m.index = i as u32;
        m.name = if m.primary {
            format!("完整桌面（主显示器 {}×{}）", m.width, m.height)
        } else {
            format!("完整桌面（显示器 {} · {}×{}）", i + 1, m.width, m.height)
        };
    }
    raw
}

/// WGC 是否可用（Win10 1903+ 且未被策略禁用）。
pub fn is_supported() -> bool {
    GraphicsCaptureSession::IsSupported().unwrap_or(false)
}

impl WindowCapture {
    /// 开始捕获整块显示器（完整桌面模式，宪法 #5）。返回会话句柄与帧接收端。
    pub fn start_monitor(
        hmonitor: isize,
        opts: CaptureOptions,
    ) -> Result<(Self, Receiver<CapturedFrame>)> {
        if !is_supported() {
            bail!("Windows.Graphics.Capture 不受支持（需 Windows 10 1903+）");
        }
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let hmon = HMONITOR(hmonitor as *mut core::ffi::c_void);
        // Keep the requested capture scope. A stale secondary-monitor handle
        // must never silently expose the user's primary desktop instead.
        let item = create_item_for_monitor(hmon)?;
        // 双显卡（Intel/AMD 核显 + NVIDIA/AMD 独显 Optimus）关键兼容：
        // 优先在物理驱动该 HMONITOR 的同一块 DXGI Adapter 上创建 D3D11Device，避免跨卡全屏捕获黑屏或 0 帧。
        let (device, context) =
            create_d3d11_device_for_monitor(hmon).or_else(|_| create_d3d11_device())?;
        let winrt_device = create_winrt_device(&device)?;
        Self::start_with_item(item, device, context, winrt_device, 0, true, opts)
    }

    /// 开始捕获 `hwnd` 的客户区。返回会话句柄与帧接收端。
    ///
    /// 最小化窗口不视为错误：会话正常建立，但窗口还原前不产出帧。
    pub fn start(hwnd: isize, opts: CaptureOptions) -> Result<(Self, Receiver<CapturedFrame>)> {
        if !is_supported() {
            bail!("Windows.Graphics.Capture 不受支持（需 Windows 10 1903+）");
        }

        // 调用线程未初始化 COM 时兜底为 MTA；已初始化（STA/MTA）则保持原样，失败忽略。
        // 进程生命周期内不再 CoUninitialize（rd-agent 场景可接受）。
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }

        let hwnd = HWND(hwnd as *mut core::ffi::c_void);
        unsafe {
            if !IsWindow(Some(hwnd)).as_bool() {
                bail!("无效 HWND: {:#x}", hwnd.0 as usize);
            }
        }

        let (device, context) = create_d3d11_device()?;
        let winrt_device = create_winrt_device(&device)?;
        let item = create_item_for_window(hwnd)?;
        Self::start_with_item(
            item,
            device,
            context,
            winrt_device,
            hwnd.0 as isize,
            false,
            opts,
        )
    }

    fn start_with_item(
        item: GraphicsCaptureItem,
        device: ID3D11Device,
        context: ID3D11DeviceContext,
        winrt_device: IDirect3DDevice,
        hwnd: isize,
        is_monitor: bool,
        opts: CaptureOptions,
    ) -> Result<(Self, Receiver<CapturedFrame>)> {
        let item_size = item.Size().context("获取 GraphicsCaptureItem.Size 失败")?;
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &winrt_device,
            FORMAT,
            BUFFER_COUNT,
            item_size,
        )
        .context("创建 Direct3D11CaptureFramePool 失败")?;
        let session = pool
            .CreateCaptureSession(&item)
            .context("创建 CaptureSession 失败")?;

        // 关闭 WGC 光标叠加（避免控制端本地 0ms 光标与视频流中滞后 1 RTT 的远端光标叠成「双鼠标」）。
        // Win11 去黄框；脏区报告（Win11 24H2+）。不支持的系统上失败均忽略。
        let _ = session.SetIsCursorCaptureEnabled(false);
        let _ = session.SetIsBorderRequired(false);
        let _ = session.SetDirtyRegionMode(GraphicsCaptureDirtyRegionMode::ReportOnly);

        // 容量 1 最新帧覆盖槽（对标 Sunshine/Moonlight）：捕获侧绝不囤积旧帧，
        // 消除 2 槽队列在 60Hz 下引入的额外 16.6ms 隐藏延迟感。
        let (tx, rx) = crossbeam_channel::bounded(1);
        let shared = Arc::new(Shared {
            d3d_device: device,
            context,
            winrt_device: AgileDevice(winrt_device),
            tx,
            // crossbeam 为 MPMC：回调在通道满时用它丢最旧一帧（用户端 recv 与之竞争，正常只有一个消费端）。
            rx: rx.clone(),
            hwnd,
            is_monitor,
            // 留 10% DWM VSync 回调抖动容差（对标 Sunshine/OBS），防止 144Hz 屏幕
            // 因 ±0.5ms 拍频抖动连续丢隔帧导致实测帧率被腰斩为 72Hz。
            min_interval: Duration::from_secs_f64(0.9 / opts.max_fps.max(1) as f64),
            gpu_zero_copy: AtomicBool::new(false),
            cpu_readback_once: AtomicBool::new(false),
            counters: ProbeCounters::default(),
            state: Mutex::new(State {
                staging: None,
                staging_size: (0, 0),
                gpu_pool: Vec::new(),
                gpu_pool_size: (0, 0),
                gpu_pool_idx: 0,
                pool_size: item_size,
                delivery: DeliveryState::default(),
                last_sent: None,
                dirty_supported: None,
            }),
        });

        let handler = TypedEventHandler::<Direct3D11CaptureFramePool, IInspectable>::new({
            let shared = Arc::downgrade(&shared);
            move |sender, _args| {
                let Some(shared) = shared.upgrade() else {
                    return Ok(());
                };
                if let Ok(pool) = sender.ok() {
                    on_frame_arrived(&shared, pool);
                }
                Ok(())
            }
        });
        let frame_arrived_token = pool
            .FrameArrived(&handler)
            .context("注册 FrameArrived 失败")?;

        session.StartCapture().context("StartCapture 失败")?;

        // 整屏捕获首帧唤醒：远端桌面完全静止（或笔记本面板自刷新 PSR 休眠）时，
        // WGC 帧池可能迟迟不触发首次 FrameArrived 导致控制端卡在「等待远端画面…」。
        // 原地 0 像素刷新一次光标图层即可触发 DWM 立即合成推出首帧，且不改变鼠标位置。
        if is_monitor {
            unsafe {
                let mut pt = POINT::default();
                if GetCursorPos(&mut pt).is_ok() {
                    let _ = SetCursorPos(pt.x, pt.y);
                }
            }
        }

        Ok((
            Self {
                session,
                pool,
                frame_arrived_token,
                _shared: shared,
            },
            rx,
        ))
    }

    /// 获取本捕获会话绑定的 D3D11Device（供下游 `rd-encode` 零拷贝硬编共享同一 GPU 设备）。
    pub fn d3d_device(&self) -> ID3D11Device {
        self._shared.d3d_device.clone()
    }

    /// Runtime API readback in 100ns units, not an observed frame rate.
    /// Older Windows may not implement this optional WGC interface.
    pub fn min_update_interval_100ns(&self) -> windows::core::Result<i64> {
        self.session.MinUpdateInterval().map(|value| value.Duration)
    }

    /// Opt-in aggregate diagnostics; no per-frame logging or pacing changes.
    pub fn enable_counters(&self) {
        self._shared.counters.enabled.store(true, Ordering::Relaxed);
    }
    /// Separate relaxed loads, so an in-flight callback can cross a snapshot.
    pub fn counters(&self) -> CaptureCounters {
        let c = &self._shared.counters;
        CaptureCounters {
            callbacks: c.callbacks.load(Ordering::Relaxed),
            frames_drained: c.frames_drained.load(Ordering::Relaxed),
            throttled: c.throttled.load(Ordering::Relaxed),
            delivered: c.delivered.load(Ordering::Relaxed),
            processing_failed: c.processing_failed.load(Ordering::Relaxed),
            gpu_pool_busy: c.gpu_pool_busy.load(Ordering::Relaxed),
        }
    }

    /// 运行时开启/关闭 GPU 显存零拷贝模式：
    /// - `true`：跳过 staging `Map` 读回，直接通过显存内 `CopyResource` 投递 `GpuSurface`；
    /// - `false`：回退常规 CPU `data` 读回（用于软编或不支持 D3D11 硬编时无缝切换）。
    pub fn set_gpu_zero_copy(&self, enabled: bool) {
        self._shared.gpu_zero_copy.store(enabled, Ordering::Release);
    }

    /// 获取 GPU 零拷贝开关的共享句柄（供编码线程在不持有 `WindowCapture` 时动态切换）。
    pub fn gpu_zero_copy_control(&self) -> (Arc<SharedControl>, ID3D11Device) {
        (
            Arc::new(SharedControl {
                shared: Arc::clone(&self._shared),
            }),
            self._shared.d3d_device.clone(),
        )
    }

    /// 停止捕获。实际清理在 Drop 中完成（先移除回调，再关闭帧池与会话）。
    pub fn stop(self) {}
}

/// 跨线程控制句柄：供编码线程在运行中切换零拷贝模式或触发按需单帧 CPU 读回（QOI 瓦片用）。
pub struct SharedControl {
    shared: Arc<Shared>,
}

impl SharedControl {
    pub fn set_gpu_zero_copy(&self, enabled: bool) {
        self.shared.gpu_zero_copy.store(enabled, Ordering::Release);
    }

    /// 请求下一捕获帧附带一次 CPU BGRA 读回（消费后自动复位，用于静止期 QOI 无损文字精修）。
    pub fn request_cpu_readback(&self) {
        self.shared.cpu_readback_once.store(true, Ordering::Release);
    }
}

impl Drop for WindowCapture {
    fn drop(&mut self) {
        let _ = self.pool.RemoveFrameArrived(self.frame_arrived_token);
        let _ = self.pool.Close();
        let _ = self.session.Close();
    }
}

/// 跨回调共享的不可变资源与可变状态。COM 接口均为自由线程对象（Send + Sync）。
struct Shared {
    d3d_device: ID3D11Device,
    context: ID3D11DeviceContext,
    winrt_device: AgileDevice,
    tx: Sender<CapturedFrame>,
    rx: Receiver<CapturedFrame>,
    hwnd: isize,
    is_monitor: bool,
    min_interval: Duration,
    gpu_zero_copy: AtomicBool,
    cpu_readback_once: AtomicBool,
    counters: ProbeCounters,
    state: Mutex<State>,
}

#[derive(Debug, Clone, Copy)]
pub struct CaptureCounters {
    pub callbacks: u64,
    pub frames_drained: u64,
    pub throttled: u64,
    pub delivered: u64,
    pub processing_failed: u64,
    pub gpu_pool_busy: u64,
}
#[derive(Default)]
struct ProbeCounters {
    enabled: AtomicBool,
    callbacks: AtomicU64,
    frames_drained: AtomicU64,
    throttled: AtomicU64,
    delivered: AtomicU64,
    processing_failed: AtomicU64,
    gpu_pool_busy: AtomicU64,
}

struct State {
    staging: Option<ID3D11Texture2D>,
    staging_size: (u32, u32),
    /// Bounded leases: two queued frames, one cached still frame, one encoding.
    /// A slot is reusable only after all consumer surface clones are dropped.
    gpu_pool: Vec<Arc<ID3D11Texture2D>>,
    gpu_pool_size: (u32, u32),
    gpu_pool_idx: usize,
    pool_size: SizeInt32,
    delivery: DeliveryState,
    last_sent: Option<Instant>,
    /// `None` = 尚未探测；`Some(true/false)` = 系统是否支持 frame.DirtyRegions（Win11 24H2+）。
    dirty_supported: Option<bool>,
}

/// `resized` 信号的判定与背压状态。
///
/// - `prev_content`：上一**投递成功**帧的 `ContentSize`（基线）。帧池纹理尺寸
///   滞后 `ContentSize` 一帧（Recreate 后才追平）且受系统对齐影响，不能作为
///   基线——基线必须用内容尺寸，resize 瞬间即置位、无过渡误报。
/// - `pending_resize`：已有尺寸变化信号进入通道但尚未确定被消费端取走。通道
///   满丢旧帧时被丢帧的信号转移到顶替帧，避免 T-006 实证过的「信号被挤掉」。
#[derive(Default)]
struct DeliveryState {
    prev_content: Option<(u32, u32)>,
    pending_resize: bool,
}

fn lock_state(state: &Mutex<State>) -> MutexGuard<'_, State> {
    // 回调线程 panic 不应毒化捕获状态。
    state.lock().unwrap_or_else(|p| p.into_inner())
}

fn on_frame_arrived(shared: &Shared, pool: &Direct3D11CaptureFramePool) {
    let count = shared.counters.enabled.load(Ordering::Relaxed);
    if count {
        shared.counters.callbacks.fetch_add(1, Ordering::Relaxed);
    }
    // 关键：无论是否节流都必须排空帧池——WGC 池（2 缓冲）满后不再触发
    // FrameArrived，一旦某次回调不取帧，事件流就会永久停止。
    // 只保留最后一帧做处理，其余（过时）帧直接丢弃。
    let mut latest = None;
    let mut drained = 0;
    while let Ok(f) = pool.TryGetNextFrame() {
        drained += 1;
        latest = Some(f);
    }
    if count {
        shared
            .counters
            .frames_drained
            .fetch_add(drained, Ordering::Relaxed);
    }
    let Some(frame) = latest else { return };

    let now = Instant::now();
    {
        let st = lock_state(&shared.state);
        if let Some(t) = st.last_sent {
            if now.duration_since(t) < shared.min_interval {
                if count {
                    shared.counters.throttled.fetch_add(1, Ordering::Relaxed);
                }
                tracing::debug!("frame arrived but throttled");
                return; // 超出 max_fps，丢弃本次更新
            }
        }
    }

    tracing::debug!("frame arrived, processing");
    if process_frame(shared, pool, &frame, now) {
        if count {
            shared.counters.delivered.fetch_add(1, Ordering::Relaxed);
        }
        lock_state(&shared.state).last_sent = Some(now);
    } else if count {
        shared
            .counters
            .processing_failed
            .fetch_add(1, Ordering::Relaxed);
    }
}

/// 处理一帧：必要时 Recreate 池 → staging 读回 → 裁客户区 → 投递。
/// 返回是否成功投递了一帧。
fn process_frame(
    shared: &Shared,
    pool: &Direct3D11CaptureFramePool,
    frame: &Direct3D11CaptureFrame,
    now: Instant,
) -> bool {
    let clock = frame
        .SystemRelativeTime()
        .ok()
        .and_then(|time| crate::clock::sample(time.Duration));
    let content = match frame.ContentSize() {
        Ok(s) => s,
        Err(e) => {
            tracing::warn!("ContentSize 失败: {e}");
            return false;
        }
    };
    if content.Width <= 0 || content.Height <= 0 {
        tracing::warn!("ContentSize 为空: {content:?}");
        return false;
    }

    // 帧尺寸变化：按新尺寸 Recreate 帧池。
    {
        let mut st = lock_state(&shared.state);
        if content.Width != st.pool_size.Width || content.Height != st.pool_size.Height {
            match pool.Recreate(&shared.winrt_device.0, FORMAT, BUFFER_COUNT, content) {
                Ok(()) => st.pool_size = content,
                Err(error) => {
                    tracing::warn!("帧池 Recreate 失败，将在后续帧重试: {error}");
                    return false;
                }
            }
        }
    }

    let surface: IDirect3DSurface = match frame.Surface() {
        Ok(s) => s,
        Err(e) => {
            tracing::warn!("Surface 失败: {e}");
            return false;
        }
    };
    let access: IDirect3DDxgiInterfaceAccess = match surface.cast() {
        Ok(a) => a,
        Err(e) => {
            tracing::warn!("cast IDirect3DDxgiInterfaceAccess 失败: {e}");
            return false;
        }
    };
    let src: ID3D11Texture2D = match unsafe { access.GetInterface() } {
        Ok(t) => t,
        Err(e) => {
            tracing::warn!("GetInterface(ID3D11Texture2D) 失败: {e}");
            return false;
        }
    };

    let mut desc = D3D11_TEXTURE2D_DESC::default();
    unsafe { src.GetDesc(&mut desc) };
    let Some(bounds) = valid_content_rect((desc.Width, desc.Height), content) else {
        // Resize can leave a clipped old surface or undefined padding. Never
        // label a clipped texture as a complete new desktop frame.
        return false;
    };

    let client = if shared.is_monitor {
        Some(bounds)
    } else {
        client_rect_physical(
            HWND(shared.hwnd as *mut core::ffi::c_void),
            bounds.w,
            bounds.h,
        )
    };
    let Some(rect) = client else {
        tracing::debug!("窗口最小化/无效，跳帧");
        return false; // 最小化 / 窗口销毁：不出帧
    };

    let t0 = Instant::now();
    let zero_copy = shared.gpu_zero_copy.load(Ordering::Acquire);
    let mut gpu_surface = None;

    if zero_copy {
        // 显存内极速拷贝到独立 DEFAULT 纹理（~0.03ms），立刻归还 WGC 帧池。
        let gpu_dst = {
            let mut st = lock_state(&shared.state);
            if st.gpu_pool_size != (desc.Width, desc.Height) {
                let gpu_desc = D3D11_TEXTURE2D_DESC {
                    Width: desc.Width,
                    Height: desc.Height,
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: desc.Format,
                    SampleDesc: DXGI_SAMPLE_DESC {
                        Count: 1,
                        Quality: 0,
                    },
                    Usage: D3D11_USAGE_DEFAULT,
                    BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32,
                    CPUAccessFlags: 0,
                    MiscFlags: 0,
                };
                let mut textures = Vec::with_capacity(4);
                for _ in 0..4 {
                    let mut texture = None;
                    if unsafe {
                        shared
                            .d3d_device
                            .CreateTexture2D(&gpu_desc, None, Some(&mut texture))
                    }
                    .is_err()
                    {
                        break;
                    }
                    if let Some(texture) = texture {
                        textures.push(Arc::new(texture));
                    }
                }
                if textures.len() == 4 {
                    st.gpu_pool = textures;
                    st.gpu_pool_size = (desc.Width, desc.Height);
                    st.gpu_pool_idx = 0;
                } else {
                    st.gpu_pool.clear();
                    st.gpu_pool_size = (0, 0);
                }
            }
            if let Some(idx) = available_slot(&st.gpu_pool, st.gpu_pool_idx) {
                st.gpu_pool_idx = idx + 1;
                Some(Arc::clone(&st.gpu_pool[idx]))
            } else if st.gpu_pool.is_empty() {
                None // Allocation failed: retain the existing CPU fallback.
            } else {
                if shared.counters.enabled.load(Ordering::Relaxed) {
                    shared
                        .counters
                        .gpu_pool_busy
                        .fetch_add(1, Ordering::Relaxed);
                }
                return false; // Bounded backpressure; never overwrite a leased image.
            }
        };
        if let Some(dst_tex) = gpu_dst {
            unsafe { shared.context.CopyResource(dst_tex.as_ref(), &src) };
            gpu_surface = Some(GpuSurface {
                device: shared.d3d_device.clone(),
                context: shared.context.clone(),
                texture: dst_tex,
                crop_rect: rect,
            });
        }
    }

    // 非零拷贝、零拷贝纹理创建失败、或编码线程按需请求 QOI 瓦片采样时执行 CPU staging 读回。
    let need_cpu = !zero_copy
        || gpu_surface.is_none()
        || shared.cpu_readback_once.swap(false, Ordering::AcqRel);
    let data = if need_cpu {
        // staging 纹理：随源尺寸变化重建。
        let staging = {
            let mut st = lock_state(&shared.state);
            if st.staging_size != (desc.Width, desc.Height) {
                let staging_desc = D3D11_TEXTURE2D_DESC {
                    Width: desc.Width,
                    Height: desc.Height,
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: desc.Format,
                    SampleDesc: DXGI_SAMPLE_DESC {
                        Count: 1,
                        Quality: 0,
                    },
                    Usage: D3D11_USAGE_STAGING,
                    BindFlags: 0,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    MiscFlags: 0,
                };
                let mut staging = None;
                if unsafe {
                    shared
                        .d3d_device
                        .CreateTexture2D(&staging_desc, None, Some(&mut staging))
                }
                .is_err()
                {
                    tracing::warn!("创建 staging 纹理失败 ({}x{})", desc.Width, desc.Height);
                    return false;
                }
                let Some(staging) = staging else { return false };
                st.staging = Some(staging.clone());
                st.staging_size = (desc.Width, desc.Height);
                staging
            } else {
                match st.staging.clone() {
                    Some(t) => t,
                    None => return false,
                }
            }
        };

        unsafe { shared.context.CopyResource(&staging, &src) };
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        if unsafe {
            shared
                .context
                .Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
        }
        .is_err()
        {
            tracing::warn!("Map staging 失败");
            return false;
        }

        let pitch = mapped.RowPitch as usize;
        let bytes = pitch * desc.Height as usize;
        let buf = unsafe { std::slice::from_raw_parts(mapped.pData.cast::<u8>(), bytes) };
        let bw = rect.w as usize * 4;
        let mut out = Vec::with_capacity(bw * rect.h as usize);
        for row in 0..rect.h as usize {
            let off = (rect.y as usize + row) * pitch + rect.x as usize * 4;
            out.extend_from_slice(&buf[off..off + bw]);
        }
        unsafe { shared.context.Unmap(&staging, 0) };
        out
    } else {
        Vec::new()
    };
    let readback = t0.elapsed();

    let dirty = extract_dirty(shared, frame, rect);

    let mut st = lock_state(&shared.state);
    deliver(
        &mut st.delivery,
        &shared.tx,
        &shared.rx,
        (content.Width.max(0) as u32, content.Height.max(0) as u32),
        CapturedFrame {
            width: rect.w,
            height: rect.h,
            stride: rect.w * 4,
            data,
            gpu: gpu_surface,
            dirty,
            resized: false,
            captured_at: now,
            clock,
            capture_ready_unix_us: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|time| time.as_micros() as u64)
                .unwrap_or(0),
            readback,
        },
    )
}

fn valid_content_rect(texture: (u32, u32), content: SizeInt32) -> Option<Rect> {
    let (w, h) = (
        u32::try_from(content.Width).ok()?,
        u32::try_from(content.Height).ok()?,
    );
    (w > 0 && h > 0 && w <= texture.0 && h <= texture.1).then_some(Rect { x: 0, y: 0, w, h })
}

/// 投递一帧并维护 `resized` 信号基线（纯逻辑，`wgc.rs` 内单测覆盖）。
///
/// 判定：本帧内容尺寸 != 基线（上一投递帧），或存在挂起信号。投递成功后更新
/// 基线并清除挂起；通道满丢最旧一帧时，其未送达的 `resized` 转移到本帧。
/// 返回是否成功投递（决定是否刷新 `last_sent` 节流时钟）。
fn deliver(
    st: &mut DeliveryState,
    tx: &Sender<CapturedFrame>,
    rx: &Receiver<CapturedFrame>,
    content: (u32, u32),
    mut frame: CapturedFrame,
) -> bool {
    let size_changed = st.prev_content.map(|p| p != content).unwrap_or(false);
    frame.resized = size_changed || st.pending_resize;
    if frame.resized {
        tracing::debug!(
            content = ?content,
            prev = ?st.prev_content,
            size_changed,
            pending = st.pending_resize,
            "resized 置位"
        );
    }

    match tx.try_send(frame) {
        Ok(()) => {
            st.prev_content = Some(content);
            st.pending_resize = false;
            true
        }
        Err(TrySendError::Full(mut frame)) => {
            // 通道满：丢最旧一帧；它尚未被消费端取走，其 resized 信号转移到本帧。
            tracing::debug!("channel 满，丢旧帧（信号转移）");
            if let Ok(dropped) = rx.try_recv() {
                frame.resized |= dropped.resized;
            }
            match tx.try_send(frame) {
                Ok(()) => {
                    st.prev_content = Some(content);
                    st.pending_resize = false;
                    true
                }
                // 理论不可达（刚腾出一格）；防御性挂起信号，等通道恢复后随帧送达。
                Err(TrySendError::Full(_)) => {
                    st.pending_resize = true;
                    false
                }
                Err(TrySendError::Disconnected(_)) => false,
            }
        }
        Err(TrySendError::Disconnected(_)) => false,
    }
}

/// 提取脏区并换算为客户区相对坐标；系统不支持（首次 QI IDirect3D11CaptureFrame2
/// 失败）则缓存结果、之后不再尝试，恒返回 `None`。
fn extract_dirty(
    shared: &Shared,
    frame: &Direct3D11CaptureFrame,
    client: Rect,
) -> Option<Vec<Rect>> {
    {
        let st = lock_state(&shared.state);
        if st.dirty_supported == Some(false) {
            return None;
        }
    }
    let regions = match frame.DirtyRegions() {
        Ok(r) => r,
        Err(_) => {
            lock_state(&shared.state).dirty_supported = Some(false);
            return None;
        }
    };
    lock_state(&shared.state).dirty_supported = Some(true);

    let count = regions.Size().unwrap_or(0);
    if count == 0 {
        return None;
    }
    let mut out = Vec::with_capacity(count as usize);
    for i in 0..count {
        let Ok(r) = regions.GetAt(i) else { continue };
        // 帧坐标 → 客户区坐标，并与客户区求交裁剪。
        let left = r.X.max(client.x);
        let top = r.Y.max(client.y);
        let right = (r.X + r.Width).min(client.x + client.w as i32);
        let bottom = (r.Y + r.Height).min(client.y + client.h as i32);
        if right <= left || bottom <= top {
            continue;
        }
        out.push(Rect {
            x: left - client.x,
            y: top - client.y,
            w: (right - left) as u32,
            h: (bottom - top) as u32,
        });
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

/// 查询客户区在捕获帧内的矩形（物理像素）。最小化 / 窗口无效返回 None。
fn client_rect_physical(hwnd: HWND, frame_w: u32, frame_h: u32) -> Option<Rect> {
    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() || IsIconic(hwnd).as_bool() {
            return None;
        }
    }
    // 临时切换为 per-monitor v2，保证 GetClientRect/ClientToScreen 返回物理像素；
    // DWMWA_EXTENDED_FRAME_BOUNDS 本身总是物理像素。
    let old = unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let result = query_client_geometry(hwnd).and_then(|g| {
        client_rect_in_frame(
            (frame_w, frame_h),
            g.bounds_origin,
            g.client_origin,
            g.client_size,
        )
    });
    unsafe { SetThreadDpiAwarenessContext(old) };
    result
}

/// 窗口几何（均物理像素）。
struct WindowGeometry {
    /// 窗口视觉边界（`DWMWA_EXTENDED_FRAME_BOUNDS`）左上角屏幕坐标。
    bounds_origin: (i32, i32),
    /// 客户区左上角屏幕坐标。
    client_origin: (i32, i32),
    /// 客户区尺寸。
    client_size: (u32, u32),
}

fn query_client_geometry(hwnd: HWND) -> Option<WindowGeometry> {
    unsafe {
        let mut crect = RECT::default();
        if GetClientRect(hwnd, &mut crect).is_err() {
            return None;
        }
        let mut origin = POINT { x: 0, y: 0 };
        if !ClientToScreen(hwnd, &mut origin).as_bool() {
            return None;
        }
        let bounds_origin = frame_bounds_origin(hwnd).unwrap_or_else(|| {
            // DWM 失败时回退 GetWindowRect（有细小偏差但可用）。
            let mut wrect = RECT::default();
            if GetWindowRect(hwnd, &mut wrect).is_ok() {
                (wrect.left, wrect.top)
            } else {
                (origin.x, origin.y)
            }
        });
        Some(WindowGeometry {
            bounds_origin,
            client_origin: (origin.x, origin.y),
            client_size: (
                (crect.right - crect.left).max(0) as u32,
                (crect.bottom - crect.top).max(0) as u32,
            ),
        })
    }
}

fn frame_bounds_origin(hwnd: HWND) -> Option<(i32, i32)> {
    let mut rect = RECT::default();
    unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut RECT as *mut core::ffi::c_void,
            std::mem::size_of::<RECT>() as u32,
        )
    }
    .ok()
    .map(|_| (rect.left, rect.top))
}

/// 查找物理挂载 `hmon` 的 DXGI 显卡适配器并在其上创建 D3D11Device（解决双显卡笔记本全屏捕获不出帧）。
fn create_d3d11_device_for_monitor(hmon: HMONITOR) -> Result<(ID3D11Device, ID3D11DeviceContext)> {
    let factory: IDXGIFactory1 =
        unsafe { CreateDXGIFactory1() }.context("CreateDXGIFactory1 失败")?;
    let mut adapter_idx = 0u32;
    while let Ok(adapter1) = unsafe { factory.EnumAdapters1(adapter_idx) } {
        adapter_idx += 1;
        let mut out_idx = 0u32;
        while let Ok(output) = unsafe { adapter1.EnumOutputs(out_idx) } {
            out_idx += 1;
            if let Ok(desc) = unsafe { output.GetDesc() } {
                if desc.Monitor == hmon {
                    let base_adapter: IDXGIAdapter =
                        adapter1.cast().context("QI IDXGIAdapter 失败")?;
                    let mut device: Option<ID3D11Device> = None;
                    let mut context: Option<ID3D11DeviceContext> = None;
                    // MSDN 规定：指定非空 pAdapter 时 DriverType 必须传 D3D_DRIVER_TYPE_UNKNOWN
                    unsafe {
                        D3D11CreateDevice(
                            &base_adapter,
                            D3D_DRIVER_TYPE_UNKNOWN,
                            HMODULE::default(),
                            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                            None,
                            D3D11_SDK_VERSION,
                            Some(&mut device),
                            None,
                            Some(&mut context),
                        )
                    }
                    .context("在显示器所属 Adapter 上创建 D3D11Device 失败")?;
                    let device =
                        device.ok_or_else(|| anyhow!("Adapter D3D11CreateDevice 返回空设备"))?;
                    let context =
                        context.ok_or_else(|| anyhow!("Adapter D3D11CreateDevice 返回空上下文"))?;
                    enable_multithread_protection(&device);
                    return Ok((device, context));
                }
            }
        }
    }
    bail!("未找到归属该 HMONITOR 的 DXGI Output")
}

fn create_d3d11_device() -> Result<(ID3D11Device, ID3D11DeviceContext)> {
    let mut device: Option<ID3D11Device> = None;
    let mut context: Option<ID3D11DeviceContext> = None;
    unsafe {
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )
    }
    .context("D3D11CreateDevice 失败")?;
    let device = device.ok_or_else(|| anyhow!("D3D11CreateDevice 返回空设备"))?;
    let context = context.ok_or_else(|| anyhow!("D3D11CreateDevice 返回空上下文"))?;
    enable_multithread_protection(&device);
    Ok((device, context))
}

/// 启用 D3D11 多线程保护，确保 WGC 回调线程（CopyResource）与下游零拷贝硬编线程
/// （ID3D11VideoProcessor + FFmpeg D3D11VA）共享同一 `ID3D11Device` 时并发安全。
fn enable_multithread_protection(device: &ID3D11Device) {
    if let Ok(mt) = device.cast::<ID3D11Multithread>() {
        unsafe {
            let _ = mt.SetMultithreadProtected(true);
        }
    }
}

fn create_winrt_device(device: &ID3D11Device) -> Result<IDirect3DDevice> {
    let dxgi: IDXGIDevice = device.cast().context("QI IDXGIDevice 失败")?;
    let inspectable = unsafe { CreateDirect3D11DeviceFromDXGIDevice(&dxgi) }
        .context("CreateDirect3D11DeviceFromDXGIDevice 失败")?;
    inspectable.cast().context("QI IDirect3DDevice 失败")
}

fn create_item_for_window(hwnd: HWND) -> Result<GraphicsCaptureItem> {
    let interop: IGraphicsCaptureItemInterop =
        factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()
            .context("获取 IGraphicsCaptureItemInterop 工厂失败")?;
    // 新建窗口（如资源管理器双击刚拉起的应用）前几百毫秒内可能尚未完成可见/布局初始化，
    // CreateForWindow 会短暂返回 E_INVALIDARG (0x80070057)；短暂退避重试 3 次可平滑规避。
    let mut last_err = None;
    for attempt in 0..3 {
        match unsafe { interop.CreateForWindow(hwnd) } {
            Ok(item) => return Ok(item),
            Err(err) => {
                let code = err.code().0 as u32;
                last_err = Some(err);
                if code == 0x8007_0057 && attempt < 2 {
                    std::thread::sleep(std::time::Duration::from_millis(180));
                    continue;
                }
                break;
            }
        }
    }
    Err(last_err.unwrap()).context("CreateForWindow 失败")
}

fn create_item_for_monitor(hmon: HMONITOR) -> Result<GraphicsCaptureItem> {
    let interop: IGraphicsCaptureItemInterop =
        factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()
            .context("获取 IGraphicsCaptureItemInterop 工厂失败")?;
    retry_requested_monitor(hmon, |requested| unsafe {
        interop.CreateForMonitor(requested)
    })
    .context("CreateForMonitor 失败（未切换到其他显示器）")
}

fn retry_requested_monitor<T>(
    requested: HMONITOR,
    mut create: impl FnMut(HMONITOR) -> windows::core::Result<T>,
) -> windows::core::Result<T> {
    for attempt in 0..3 {
        match create(requested) {
            Err(error) if error.code().0 as u32 == 0x8007_0057 && attempt < 2 => {
                std::thread::sleep(Duration::from_millis(180))
            }
            result => return result,
        }
    }
    unreachable!("the final attempt always returns")
}

#[cfg(test)]
mod delivery_tests {
    use super::*;
    #[test]
    fn actual_content_excludes_padding_and_rejects_clipped_resize_surfaces() {
        let full = SizeInt32 {
            Width: 3840,
            Height: 2160,
        };
        assert_eq!(
            valid_content_rect((4096, 2304), full),
            Some(Rect {
                x: 0,
                y: 0,
                w: 3840,
                h: 2160
            })
        );
        assert_eq!(
            valid_content_rect((3840, 2160), full),
            Some(Rect {
                x: 0,
                y: 0,
                w: 3840,
                h: 2160
            })
        );
        assert_eq!(valid_content_rect((1920, 1080), full), None);
        for content in [
            SizeInt32 {
                Width: 0,
                Height: 2160,
            },
            SizeInt32 {
                Width: -1,
                Height: 2160,
            },
            SizeInt32 {
                Width: 3840,
                Height: 0,
            },
        ] {
            assert_eq!(valid_content_rect((4096, 2304), content), None);
        }
    }

    #[test]
    fn monitor_retry_keeps_the_requested_target_on_transient_errors() {
        let requested = HMONITOR(0x1234usize as *mut core::ffi::c_void);
        let mut calls = Vec::new();
        let result = retry_requested_monitor(requested, |target| {
            calls.push(target);
            if calls.len() < 3 {
                Err(windows::core::Error::from_hresult(windows::core::HRESULT(
                    0x80070057u32 as i32,
                )))
            } else {
                Ok(target)
            }
        })
        .unwrap();
        assert_eq!(result, requested);
        assert_eq!(calls, vec![requested; 3]);
    }

    #[test]
    fn invalid_or_denied_monitor_never_changes_capture_scope() {
        let requested = HMONITOR(0x1234usize as *mut core::ffi::c_void);
        for (code, count) in [(0x80070057u32, 3), (0x80070005u32, 1)] {
            let mut calls = Vec::new();
            let result: windows::core::Result<()> = retry_requested_monitor(requested, |target| {
                calls.push(target);
                Err(windows::core::Error::from_hresult(windows::core::HRESULT(
                    code as i32,
                )))
            });
            assert_eq!(result.unwrap_err().code().0 as u32, code);
            assert_eq!(calls, vec![requested; count]);
        }
    }

    #[test]
    fn slow_consumer_and_cached_clone_keep_texture_slots_leased() {
        let pool: Vec<_> = (0..4).map(Arc::new).collect();
        let queued: Vec<_> = pool.iter().map(Arc::clone).collect();
        let cached = Arc::clone(&queued[0]);
        assert_eq!(available_slot(&pool, 0), None);
        let (released, wait) = std::sync::mpsc::channel();
        let slow = std::thread::spawn(move || {
            wait.recv().unwrap();
            assert_eq!(*queued[0], 0); // Original frame survives later captures.
            drop(queued);
        });
        assert_eq!(available_slot(&pool, 3), None);
        released.send(()).unwrap();
        slow.join().unwrap();
        assert_eq!(available_slot(&pool, 0), Some(1));
        drop(cached);
        assert_eq!(available_slot(&pool, 0), Some(0));
        assert_eq!(available_slot::<usize>(&[], 0), None);
    }

    fn frame(resized: bool) -> CapturedFrame {
        CapturedFrame {
            width: 10,
            height: 10,
            stride: 40,
            data: Vec::new(),
            gpu: None,
            dirty: None,
            resized,
            captured_at: Instant::now(),
            clock: None,
            capture_ready_unix_us: 0,
            readback: Duration::ZERO,
        }
    }

    /// 正常速率：尺寸变化帧恰好置位一次，恢复旧尺寸再次置位。
    #[test]
    fn resize_sets_flag_once_each_direction() {
        // 容量 1 最新帧覆盖槽（对标 Sunshine/Moonlight）：捕获侧绝不囤积旧帧，
        // 消除 2 槽队列在 60Hz 下引入的额外 16.6ms 隐藏延迟感。
        let (tx, rx) = crossbeam_channel::bounded(1);
        let mut st = DeliveryState::default();

        assert!(deliver(&mut st, &tx, &rx, (640, 480), frame(false)));
        assert!(!rx.try_recv().unwrap().resized, "首帧为 false");

        assert!(deliver(&mut st, &tx, &rx, (884, 561), frame(false)));
        assert!(rx.try_recv().unwrap().resized, "放大置位");

        assert!(deliver(&mut st, &tx, &rx, (884, 561), frame(false)));
        assert!(!rx.try_recv().unwrap().resized, "同尺寸不重复置位");

        assert!(deliver(&mut st, &tx, &rx, (640, 480), frame(false)));
        assert!(rx.try_recv().unwrap().resized, "缩回再次置位");
    }

    /// T-006 背压场景：通道恒满、消费端慢取——resized 信号必须转移到存活帧，
    /// 不被「丢最旧」策略挤掉。
    #[test]
    fn flag_survives_backpressure_drop() {
        // 容量 1 最新帧覆盖槽（对标 Sunshine/Moonlight）：捕获侧绝不囤积旧帧，
        // 消除 2 槽队列在 60Hz 下引入的额外 16.6ms 隐藏延迟感。
        let (tx, rx) = crossbeam_channel::bounded(1);
        let mut st = DeliveryState::default();
        let rx = rx.clone();

        // 通道塞满两帧同尺寸（模拟 resize 前的稳定流，消费端未取）。
        assert!(deliver(&mut st, &tx, &rx, (640, 480), frame(false)));
        assert!(deliver(&mut st, &tx, &rx, (640, 480), frame(false)));

        // resize 后连续投递 4 帧，期间消费端不取（编码慢）。
        for _ in 0..4 {
            assert!(deliver(&mut st, &tx, &rx, (624, 441), frame(false)));
        }

        // drain：必须存在 resized=true 的帧，且只投出信号不重复堆积。
        let flags: Vec<bool> = rx.try_iter().map(|f| f.resized).collect();
        assert!(
            flags.iter().any(|&r| r),
            "背压下 resized 信号被丢帧策略挤掉: {flags:?}"
        );
        assert_eq!(
            flags.iter().filter(|&&r| r).count(),
            1,
            "信号恰好一份: {flags:?}"
        );
    }
}
