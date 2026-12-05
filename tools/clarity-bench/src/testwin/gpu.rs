//! Hardware D3D11 source: upload static GDI art once, GPU copy + two batched
//! rectangle clears per frame. Present(0) is submission, never scan-out proof.
use anyhow::{ensure, Context, Result};
use windows::core::Interface;
use windows::Win32::Foundation::{HMODULE, HWND, RECT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Graphics::Dxgi::*;

pub(super) struct GpuClock {
    context: ID3D11DeviceContext1,
    swap: IDXGISwapChain1,
    target: ID3D11Texture2D,
    view: ID3D11RenderTargetView,
    background: ID3D11Texture2D,
    width: i32,
    height: i32,
    sync_interval: u32,
    stats: bool,
    submissions: std::cell::Cell<u64>,
}
impl GpuClock {
    pub(super) unsafe fn new(
        hwnd: HWND,
        width: i32,
        height: i32,
        bgra: &[u8],
        sync_interval: u32,
        stats: bool,
    ) -> Result<Self> {
        ensure!(
            bgra.len() == width as usize * height as usize * 4,
            "GPU背景尺寸不符"
        );
        let (mut device, mut context) = (None, None);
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
        .context("创建硬件GPU源失败（不回退WARP）")?;
        let device = device.context("GPU源设备为空")?;
        let context: ID3D11DeviceContext1 = context.context("GPU源上下文为空")?.cast()?;
        let dxgi: IDXGIDevice = device.cast()?;
        let adapter = dxgi.GetAdapter()?;
        let factory: IDXGIFactory2 = adapter.GetParent()?;
        let swap = factory.CreateSwapChainForHwnd(
            &device,
            hwnd,
            &DXGI_SWAP_CHAIN_DESC1 {
                Width: width as u32,
                Height: height as u32,
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC {
                    Count: 1,
                    Quality: 0,
                },
                BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
                BufferCount: 2,
                Scaling: DXGI_SCALING_STRETCH,
                SwapEffect: DXGI_SWAP_EFFECT_FLIP_DISCARD,
                AlphaMode: DXGI_ALPHA_MODE_IGNORE,
                ..Default::default()
            },
            None,
            None,
        )?;
        factory.MakeWindowAssociation(hwnd, DXGI_MWA_NO_ALT_ENTER)?;
        let adapter_desc = adapter.GetDesc()?;
        let output = swap.GetContainingOutput().and_then(|o| o.GetDesc()).ok();
        println!(
            "RD_SOURCE_GPU_CONFIG={}",
            serde_json::json!({
            "adapter":String::from_utf16_lossy(&adapter_desc.Description).trim_end_matches('\0'),
            "outputRect":output.map(|d|[d.DesktopCoordinates.left,d.DesktopCoordinates.top,d.DesktopCoordinates.right,d.DesktopCoordinates.bottom]),
            "outputName":output.map(|d|String::from_utf16_lossy(&d.DeviceName).trim_end_matches('\0').to_owned())})
        );
        let target: ID3D11Texture2D = swap.GetBuffer(0)?;
        let mut view = None;
        device.CreateRenderTargetView(&target, None, Some(&mut view))?;
        let mut background = None;
        device.CreateTexture2D(
            &D3D11_TEXTURE2D_DESC {
                Width: width as u32,
                Height: height as u32,
                MipLevels: 1,
                ArraySize: 1,
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC {
                    Count: 1,
                    Quality: 0,
                },
                Usage: D3D11_USAGE_IMMUTABLE,
                BindFlags: D3D11_BIND_SHADER_RESOURCE.0 as u32,
                ..Default::default()
            },
            Some(&D3D11_SUBRESOURCE_DATA {
                pSysMem: bgra.as_ptr().cast(),
                SysMemPitch: width as u32 * 4,
                SysMemSlicePitch: 0,
            }),
            Some(&mut background),
        )?;
        Ok(Self {
            context,
            swap,
            target,
            view: view.context("GPU源RTV为空")?,
            background: background.context("GPU源背景为空")?,
            width,
            height,
            sync_interval,
            stats,
            submissions: std::cell::Cell::new(0),
        })
    }
    pub(super) fn matches(&self, width: i32, height: i32) -> bool {
        (self.width, self.height) == (width, height)
    }
    pub(super) unsafe fn draw(&self, bytes: &[u8; 12]) {
        self.context.CopyResource(&self.target, &self.background);
        let mut white = Vec::with_capacity(96);
        let mut black = Vec::with_capacity(96);
        let y0 = self.height - 16 - crate::latency_code::ROWS as i32 * crate::latency_code::CELL;
        for bit in 0..96 {
            let x = 16 + (bit % crate::latency_code::COLS) as i32 * crate::latency_code::CELL;
            let y = y0 + (bit / crate::latency_code::COLS) as i32 * crate::latency_code::CELL;
            let rect = RECT {
                left: x,
                top: y,
                right: x + crate::latency_code::CELL,
                bottom: y + crate::latency_code::CELL,
            };
            if bytes[bit / 8] & (1 << (7 - bit % 8)) != 0 {
                white.push(rect);
            } else {
                black.push(rect);
            }
        }
        if !white.is_empty() {
            self.context
                .ClearView(&self.view, &[1., 1., 1., 1.], Some(&white));
        }
        if !black.is_empty() {
            self.context
                .ClearView(&self.view, &[0., 0., 0., 1.], Some(&black));
        }
    }
    pub(super) unsafe fn present(&self) -> Result<()> {
        // DXGI may discard queued frames. Caller must count actual captured codes.
        let status = self.swap.Present(self.sync_interval, DXGI_PRESENT(0));
        ensure!(
            status == windows::core::HRESULT(0),
            "GPU源Present返回{status:?}（遮挡也不当成功）"
        );
        let count = self.submissions.get() + 1;
        self.submissions.set(count);
        if self.stats && (count == 1 || count.is_multiple_of(144)) {
            let mut statistics = DXGI_FRAME_STATISTICS::default();
            let result = self.swap.GetFrameStatistics(&mut statistics);
            let unix_ms = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_millis() as u64;
            println!(
                "RD_SOURCE_PRESENT_STATS={}",
                serde_json::json!({"sourceUnixMs":unix_ms,"submissions":count,
                "syncInterval":self.sync_interval,"scope":"DXGI statistics are diagnostic and can be unreliable on multiple monitors; not physical scan-out proof",
                "error":result.as_ref().err().map(|e|e.to_string()),
                "statistics":result.ok().map(|_|serde_json::json!({"presentCount":statistics.PresentCount,
                    "presentRefreshCount":statistics.PresentRefreshCount,"syncRefreshCount":statistics.SyncRefreshCount,
                    "syncQpcTime":statistics.SyncQPCTime}))})
            );
        }
        Ok(())
    }
}
