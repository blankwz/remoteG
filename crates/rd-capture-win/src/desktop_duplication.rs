//! Explicit polling desktop backend. No monitor fallback or hidden queue.
//! Copy into leased textures before releasing DXGI frames; all consumer reads
//! must be submitted before dropping the returned GpuSurface lease.
use crate::{CapturedFrame, GpuSurface, Rect};
use anyhow::{bail, ensure, Context, Result};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::core::Interface;
use windows::Win32::Foundation::HMODULE;
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Graphics::Dxgi::*;
use windows::Win32::Graphics::Gdi::HMONITOR;

#[derive(Debug, Default, Clone, Copy)]
pub struct DuplicationCounters {
    pub polls: u64,
    pub acquired: u64,
    pub timeouts: u64,
    pub pointer_only: u64,
    pub pool_busy: u64,
    pub delivered: u64,
    pub accumulated_updates: u64,
}

pub struct DesktopDuplication {
    duplication: IDXGIOutputDuplication,
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    textures: Vec<Arc<ID3D11Texture2D>>,
    next_slot: usize,
    staging: Option<ID3D11Texture2D>,
    width: u32,
    height: u32,
    zero_copy: bool,
    counters: DuplicationCounters,
    adapter_name: String,
    output_name: String,
    held: Option<FrameLease>,
    mode_refresh: (u32, u32),
}

impl DesktopDuplication {
    pub fn new(hmonitor: isize) -> Result<Self> {
        ensure!(hmonitor != 0, "Desktop Duplication需要明确的HMONITOR");
        unsafe {
            let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
            let requested = HMONITOR(hmonitor as *mut core::ffi::c_void);
            let mut ai = 0;
            while let Ok(adapter) = factory.EnumAdapters1(ai) {
                ai += 1;
                let mut oi = 0;
                while let Ok(output) = adapter.EnumOutputs(oi) {
                    oi += 1;
                    let desc = output.GetDesc()?;
                    if desc.Monitor != requested {
                        continue;
                    }
                    ensure!(desc.AttachedToDesktop.as_bool(), "目标显示器未连接桌面");
                    let base: IDXGIAdapter = adapter.cast()?;
                    let (mut device, mut context) = (None, None);
                    D3D11CreateDevice(
                        &base,
                        D3D_DRIVER_TYPE_UNKNOWN,
                        HMODULE::default(),
                        D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                        None,
                        D3D11_SDK_VERSION,
                        Some(&mut device),
                        None,
                        Some(&mut context),
                    )
                    .context("创建目标适配器D3D11设备失败")?;
                    let device = device.context("D3D11设备为空")?;
                    let context: ID3D11DeviceContext = context.context("D3D11上下文为空")?;
                    let multithread: ID3D11Multithread =
                        context.cast().context("GPU共享需要D3D11多线程保护")?;
                    let _ = multithread.SetMultithreadProtected(true);
                    let output1: IDXGIOutput1 = output.cast()?;
                    let duplication = output1
                        .DuplicateOutput(&device)
                        .context("目标显示器不支持或暂不可用Desktop Duplication")?;
                    let mode = duplication.GetDesc();
                    ensure!(
                        mode.Rotation == DXGI_MODE_ROTATION_IDENTITY,
                        "Desktop Duplication对照尚不支持旋转输出"
                    );
                    ensure!(
                        mode.ModeDesc.Format == DXGI_FORMAT_B8G8R8A8_UNORM,
                        "Desktop Duplication需要BGRA8输出"
                    );
                    ensure!(
                        mode.ModeDesc.Width > 0 && mode.ModeDesc.Height > 0,
                        "Desktop Duplication输出尺寸为空"
                    );
                    let adapter_desc = adapter.GetDesc1()?;
                    return Ok(Self {
                        duplication,
                        device,
                        context,
                        textures: Vec::new(),
                        next_slot: 0,
                        staging: None,
                        width: mode.ModeDesc.Width,
                        height: mode.ModeDesc.Height,
                        zero_copy: false,
                        counters: DuplicationCounters::default(),
                        adapter_name: String::from_utf16_lossy(&adapter_desc.Description)
                            .trim_end_matches('\0')
                            .to_owned(),
                        output_name: String::from_utf16_lossy(&desc.DeviceName)
                            .trim_end_matches('\0')
                            .to_owned(),
                        held: None,
                        mode_refresh: (
                            mode.ModeDesc.RefreshRate.Numerator,
                            mode.ModeDesc.RefreshRate.Denominator,
                        ),
                    });
                }
            }
        }
        bail!("未找到请求HMONITOR的DXGI输出，未改捕其他显示器")
    }
    pub fn d3d_device(&self) -> ID3D11Device {
        self.device.clone()
    }
    pub fn set_gpu_zero_copy(&mut self, enabled: bool) {
        self.zero_copy = enabled;
    }
    pub fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }
    pub fn adapter_name(&self) -> &str {
        &self.adapter_name
    }
    pub fn output_name(&self) -> &str {
        &self.output_name
    }
    pub fn counters(&self) -> DuplicationCounters {
        self.counters
    }
    pub fn mode_refresh(&self) -> (u32, u32) {
        self.mode_refresh
    }

    /// A bounded wait. None means timeout, pointer-only update, or leased pool
    /// backpressure; no duplicate frame or estimated timestamp is synthesized.
    pub fn acquire_next(&mut self, timeout: Duration) -> Result<Option<CapturedFrame>> {
        // Minimize the ReleaseFrame -> AcquireNextFrame interval, as DXGI
        // recommends. Consumers read the independent leased texture instead.
        if let Some(previous) = self.held.take() {
            previous.release().context("释放上一DXGI帧失败")?;
        }
        let wait = timeout.as_millis().min(50) as u32;
        self.counters.polls += 1;
        let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
        let mut resource = None;
        let result = unsafe {
            self.duplication
                .AcquireNextFrame(wait, &mut info, &mut resource)
        };
        if let Err(error) = result {
            if error.code() == DXGI_ERROR_WAIT_TIMEOUT {
                self.counters.timeouts += 1;
                return Ok(None);
            }
            return Err(error)
                .context("Desktop Duplication取帧失败；须重建同一目标（未回退其他屏）");
        }
        let held = FrameLease {
            duplication: self.duplication.clone(),
            released: false,
        };
        self.counters.acquired += 1;
        self.counters.accumulated_updates += u64::from(info.AccumulatedFrames);
        ensure!(
            !info.ProtectedContentMaskedOut.as_bool(),
            "桌面包含被保护且已遮蔽内容，未视为完整画面"
        );
        if info.LastPresentTime == 0 && self.counters.delivered > 0 {
            self.counters.pointer_only += 1;
            held.release()?;
            return Ok(None);
        }
        let captured_at = Instant::now();
        let clock = crate::clock::sample_ticks(info.LastPresentTime);
        let texture: ID3D11Texture2D = resource.context("DXGI返回空桌面资源")?.cast()?;
        let mut desc = D3D11_TEXTURE2D_DESC::default();
        unsafe { texture.GetDesc(&mut desc) };
        ensure!(
            (desc.Width, desc.Height) == (self.width, self.height)
                && desc.Format == DXGI_FORMAT_B8G8R8A8_UNORM,
            "Desktop Duplication尺寸/格式改变；须重建原目标"
        );
        let readback_start = Instant::now();
        if self.textures.is_empty() {
            let own_desc = D3D11_TEXTURE2D_DESC {
                Usage: D3D11_USAGE_DEFAULT,
                BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32,
                CPUAccessFlags: 0,
                MiscFlags: 0,
                ..desc
            };
            let mut pool = Vec::new();
            for _ in 0..4 {
                let mut item = None;
                unsafe {
                    self.device
                        .CreateTexture2D(&own_desc, None, Some(&mut item))
                }?;
                pool.push(Arc::new(item.context("创建租约纹理失败")?));
            }
            self.textures = pool;
        }
        let Some(slot) = available_slot(&self.textures, self.next_slot) else {
            self.counters.pool_busy += 1;
            held.release()?;
            return Ok(None);
        };
        self.next_slot = (slot + 1) % self.textures.len();
        let owned = self.textures[slot].clone();
        unsafe { self.context.CopyResource(owned.as_ref(), &texture) };
        let data = if self.zero_copy {
            Vec::new()
        } else {
            if self.staging.is_none() {
                let mut staging = None;
                let stage_desc = D3D11_TEXTURE2D_DESC {
                    Usage: D3D11_USAGE_STAGING,
                    BindFlags: 0,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    MiscFlags: 0,
                    ..desc
                };
                unsafe {
                    self.device
                        .CreateTexture2D(&stage_desc, None, Some(&mut staging))
                }?;
                self.staging = staging;
            }
            let staging = self.staging.as_ref().context("CPU读回纹理为空")?;
            unsafe { self.context.CopyResource(staging, owned.as_ref()) };
            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
            unsafe {
                self.context
                    .Map(staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
            }?;
            let map = MappedTexture {
                context: self.context.clone(),
                texture: staging.clone(),
            };
            let row = self.width as usize * 4;
            ensure!(
                !mapped.pData.is_null() && mapped.RowPitch as usize >= row,
                "CPU读回布局无效"
            );
            let mut data = Vec::with_capacity(row * self.height as usize);
            for y in 0..self.height as usize {
                let p = unsafe { (mapped.pData as *const u8).add(y * mapped.RowPitch as usize) };
                data.extend_from_slice(unsafe { std::slice::from_raw_parts(p, row) });
            }
            drop(map);
            data
        };
        self.held = Some(held);
        self.counters.delivered += 1;
        Ok(Some(CapturedFrame {
            width: self.width,
            height: self.height,
            stride: self.width * 4,
            data,
            gpu: Some(GpuSurface::from_lease(
                self.device.clone(),
                self.context.clone(),
                owned,
                Rect {
                    x: 0,
                    y: 0,
                    w: self.width,
                    h: self.height,
                },
            )),
            dirty: None,
            resized: false,
            captured_at,
            clock,
            capture_ready_unix_us: SystemTime::now().duration_since(UNIX_EPOCH)?.as_micros() as u64,
            readback: readback_start.elapsed(),
        }))
    }
}

fn available_slot<T>(pool: &[Arc<T>], start: usize) -> Option<usize> {
    (0..pool.len())
        .map(|n| (start + n) % pool.len())
        .find(|i| Arc::strong_count(&pool[*i]) == 1)
}
struct FrameLease {
    duplication: IDXGIOutputDuplication,
    released: bool,
}
impl FrameLease {
    fn release(mut self) -> windows::core::Result<()> {
        let result = unsafe { self.duplication.ReleaseFrame() };
        self.released = true;
        result
    }
}
impl Drop for FrameLease {
    fn drop(&mut self) {
        if !self.released {
            let _ = unsafe { self.duplication.ReleaseFrame() };
        }
    }
}
struct MappedTexture {
    context: ID3D11DeviceContext,
    texture: ID3D11Texture2D,
}
impl Drop for MappedTexture {
    fn drop(&mut self) {
        unsafe { self.context.Unmap(&self.texture, 0) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn leased_pool_never_reuses_a_texture_held_by_a_consumer_or_cached_clone() {
        let pool: Vec<_> = (0..4).map(Arc::new).collect();
        let mut consumers = pool.clone();
        assert_eq!(available_slot(&pool, 0), None);
        let cached = consumers[2].clone();
        consumers.remove(2);
        assert_eq!(available_slot(&pool, 0), None);
        drop(cached);
        assert_eq!(available_slot(&pool, 3), Some(2));
    }
}
