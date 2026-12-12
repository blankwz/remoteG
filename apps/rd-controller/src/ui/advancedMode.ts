/**
 * 全局「简洁模式（小白）/ 高级模式（极客）」开关存储（宪法 #2）。
 *
 * 默认关闭（false = 简洁模式）：主界面与设置页只保留高频基础项，零术语干扰；
 * 开启后（true = 高级模式）：解锁自建中继 SSH 一键部署、EasyTier、FEC、方案实验室等底层能力。
 */

import { call, isTauriRuntime } from "../api/bridge";

export const ADVANCED_MODE_KEY = "rd.advancedMode";
const EVENT_NAME = "rd:advanced-mode-change";
let nativeMode: boolean | undefined;
let initializationError: string | null = null;
let saves: Promise<void> = Promise.resolve();

export function loadAdvancedModeError(): string | null { return initializationError; }

export function loadAdvancedMode(): boolean {
  if (nativeMode !== undefined) return nativeMode;
  try {
    return window.localStorage.getItem(ADVANCED_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

function publishMode(enabled: boolean): void {
  if (nativeMode !== undefined) nativeMode = enabled;
  try {
    window.localStorage.setItem(ADVANCED_MODE_KEY, enabled ? "1" : "0");
  } catch {
    // 存储不可用时仅在内存态生效
  }
  window.dispatchEvent(new CustomEvent<boolean>(EVENT_NAME, { detail: enabled }));
}

/** Run before first render; native storage wins over a stale WebView mirror. */
export async function initializeAdvancedMode(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    let saved = await call<boolean | null>("get_advanced_mode");
    if (saved === null) {
      saved = loadAdvancedMode();
      await call("set_advanced_mode", { enabled: saved });
    }
    if (typeof saved !== "boolean") throw new Error("Invalid saved UI mode");
    nativeMode = saved;
    initializationError = null;
    publishMode(saved);
  } catch (error) {
    console.error("Initialize UI mode failed", error);
    nativeMode = false;
    publishMode(false);
    initializationError = "无法读取已保存的界面模式，暂用简洁模式。可再次切换以重试保存。";
  }
}

/** No visible success/event until the native file has been synced and renamed. */
export function saveAdvancedMode(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) { publishMode(enabled); return Promise.resolve(); }
  const saved = saves.catch(() => undefined).then(async () => {
    await call("set_advanced_mode", { enabled });
    initializationError = null;
    publishMode(enabled);
  });
  saves = saved;
  return saved;
}

export function subscribeAdvancedMode(cb: (enabled: boolean) => void): () => void {
  const onCustom = (ev: Event) => {
    const ce = ev as CustomEvent<boolean>;
    cb(Boolean(ce.detail));
  };
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === ADVANCED_MODE_KEY) {
      if (nativeMode !== undefined) nativeMode = ev.newValue === "1";
      cb(ev.newValue === "1");
    }
  };
  window.addEventListener(EVENT_NAME, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

/** T7.4 故障回退开关：读取是否强制使用旧版连接调度器（Legacy）。 */
export async function getLegacyConnect(): Promise<boolean> {
  if (!isTauriRuntime()) {
    try {
      return window.localStorage.getItem("rd.legacyConnect") === "1";
    } catch {
      return false;
    }
  }
  try {
    return Boolean(await call<boolean>("get_legacy_connect"));
  } catch {
    return false;
  }
}

/** T7.4 故障回退开关：保存后下一次连接立即生效，无需重编。 */
export async function setLegacyConnect(enabled: boolean): Promise<void> {
  try {
    window.localStorage.setItem("rd.legacyConnect", enabled ? "1" : "0");
  } catch {
    // ignore storage errors
  }
  if (isTauriRuntime()) {
    await call("set_legacy_connect", { enabled });
  }
}
