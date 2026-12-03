/**
 * 会话体验偏好（持久化于 localStorage）：
 * - defaultFullDesktop：连接设备后默认直达完整桌面（true）还是先进入窗口列表挑选（false）；
 * - toolbarAutoHide：全屏顶部工具条是否默认自动隐藏（true=移开鼠标隐藏，false=常驻固定）。
 */

const KEY_DEFAULT_FULL_DESKTOP = "rd.pref.defaultFullDesktop";
const KEY_TOOLBAR_AUTO_HIDE = "rd.pref.toolbarAutoHide";

export function loadDefaultFullDesktop(): boolean {
  try {
    const v = window.localStorage.getItem(KEY_DEFAULT_FULL_DESKTOP);
    return v === null ? true : v !== "0";
  } catch {
    return true;
  }
}

export function saveDefaultFullDesktop(on: boolean): void {
  try {
    window.localStorage.setItem(KEY_DEFAULT_FULL_DESKTOP, on ? "1" : "0");
  } catch {
    // 忽略受限存储
  }
}

export function loadToolbarAutoHide(): boolean {
  try {
    const v = window.localStorage.getItem(KEY_TOOLBAR_AUTO_HIDE);
    return v === null ? true : v !== "0";
  } catch {
    return true;
  }
}

export function saveToolbarAutoHide(on: boolean): void {
  try {
    window.localStorage.setItem(KEY_TOOLBAR_AUTO_HIDE, on ? "1" : "0");
  } catch {
    // 忽略受限存储
  }
}
