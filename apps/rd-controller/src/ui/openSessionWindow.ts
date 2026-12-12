/**
 * 连接设备入口（对标 RustDesk / ToDesk）：
 * - 桌面 Tauri 客户端下：开启独立新窗口显示远程桌面（主窗口保留在设备列表），且会话窗口无顶部主导航栏；
 * - 尊重「默认进入完整桌面」偏好设置（true → 直达完整桌面，false → 窗口列表）；
 * - 浏览器演示/移动端环境：优雅降级为当前窗口 hash 跳转。
 */
import { isTauriRuntime } from "../api/bridge";
import { isMobileOS } from "../mobile/ios";
import { detectMobileViewport } from "../mobile/viewport";
import { loadDefaultFullDesktop } from "./sessionPrefs";

/** 完整桌面（主显示器）虚拟 window_id：0xFFFF_0000_0000_0000。 */
export const DESKTOP_PRIMARY_ID = "18446462598732840960";

export async function openDeviceSession(
  deviceId: string,
  deviceName?: string,
  forceFullDesktop?: boolean,
): Promise<void> {
  const fullDesktop = forceFullDesktop ?? loadDefaultFullDesktop();
  const hash = fullDesktop
    ? `#/session/${encodeURIComponent(deviceId)}?open=${DESKTOP_PRIMARY_ID}`
    : `#/windows/${encodeURIComponent(deviceId)}`;

  // iOS / iPadOS / Android 均为单 WebView 容器，严禁调用桌面多窗口 WebviewWindow API（含横屏 iPhone 与大屏 iPad）
  const isMobileTarget = isMobileOS() || detectMobileViewport();

  if (!isTauriRuntime() || isMobileTarget) {
    window.location.hash = hash;
    return;
  }

  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const safeId = deviceId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "remote";
    const label = `session-${safeId}`;
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) {
      await existing.setDecorations(false).catch(() => undefined);
      await existing.setFocus();
      return;
    }
    const win = new WebviewWindow(label, {
      url: `index.html${hash}`,
      title: deviceName ? `${deviceName} — 远程桌面` : "远程桌面",
      width: 1280,
      height: 800,
      center: true,
      decorations: false,
    });
    win.once("tauri://error", () => {
      // 兜底：若创建新窗口被策略拦截，无缝切回当前窗口进入
      window.location.hash = hash;
    });
  } catch {
    window.location.hash = hash;
  }
}

/**
 * 将会话内的单个应用窗口标签拆出为独立的无边框操作系统窗口（借鉴 OpenUU 独立 Window 体验）。
 * 返回 `true` 表示已在 Tauri 桌面端成功拉起或聚焦独立窗口，调用方可以安全关闭原窗口内的对应标签。
 */
export async function openWindowTabPopout(
  deviceId: string,
  windowId: string,
  windowTitle: string,
  deviceName?: string,
): Promise<boolean> {
  const isMobileTarget = isMobileOS() || detectMobileViewport();
  if (!isTauriRuntime() || isMobileTarget) {
    return false;
  }
  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const safeDev = deviceId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 18) || "remote";
    const safeWin = windowId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "win";
    const label = `session-${safeDev}-w-${safeWin}`;
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) {
      await existing.setDecorations(false).catch(() => undefined);
      await existing.setFocus();
      return true;
    }
    const hash = `#/session/${encodeURIComponent(deviceId)}?open=${encodeURIComponent(windowId)}&popout=1`;
    new WebviewWindow(label, {
      url: `index.html${hash}`,
      title: deviceName ? `${windowTitle} — ${deviceName}` : windowTitle,
      width: 1080,
      height: 740,
      center: true,
      decorations: false,
    });
    return true;
  } catch {
    return false;
  }
}
