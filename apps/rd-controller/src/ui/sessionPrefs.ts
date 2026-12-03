/**
 * 会话体验偏好（持久化于 localStorage）：
 * - defaultFullDesktop：连接设备后默认直达完整桌面（true）还是先进入窗口列表挑选（false）；
 * - toolbarAutoHide：全屏顶部工具条是否默认自动隐藏（true=移开鼠标隐藏，false=常驻固定）。
 */

const KEY_DEFAULT_FULL_DESKTOP = "rd.pref.defaultFullDesktop";
const KEY_TOOLBAR_AUTO_HIDE = "rd.pref.toolbarAutoHide";
const KEY_HUD_CONFIG = "rd.pref.hudConfig.v1";

/** 画面信息 HUD 可选指标键 */
export type HudFieldKey =
  | "fps"
  | "decode"
  | "resolution"
  | "codec"
  | "rtt"
  | "bitrate"
  | "display"
  | "version";

export interface HudFieldMeta {
  key: HudFieldKey;
  label: string;
}

export const ALL_HUD_FIELDS: readonly HudFieldMeta[] = [
  { key: "fps", label: "帧率" },
  { key: "decode", label: "解码" },
  { key: "resolution", label: "分辨率" },
  { key: "codec", label: "编码与色彩" },
  { key: "rtt", label: "延迟" },
  { key: "bitrate", label: "码率" },
  { key: "display", label: "显示缩放" },
  { key: "version", label: "被控端版本" },
];

export interface HudConfig {
  /** 是否显示指标名称（如 false 时直接显示 "60 fps" 而非 "帧率 60"）。 */
  showKeys: boolean;
  /** 勾选要显示的指标顺序列表。 */
  fields: HudFieldKey[];
}

export const DEFAULT_HUD_CONFIG: HudConfig = {
  showKeys: true,
  fields: ["fps", "decode", "resolution", "codec", "rtt", "bitrate", "display"],
};

const HUD_CHANGE_EVENT = "rd:hud-config-changed";

export function loadHudConfig(): HudConfig {
  try {
    const raw = window.localStorage.getItem(KEY_HUD_CONFIG);
    if (!raw) return DEFAULT_HUD_CONFIG;
    const parsed = JSON.parse(raw) as Partial<HudConfig>;
    const validKeys = new Set<string>(ALL_HUD_FIELDS.map((f) => f.key));
    const fields = Array.isArray(parsed.fields)
      ? parsed.fields.filter((k): k is HudFieldKey => typeof k === "string" && validKeys.has(k))
      : DEFAULT_HUD_CONFIG.fields;
    return {
      showKeys: typeof parsed.showKeys === "boolean" ? parsed.showKeys : true,
      fields,
    };
  } catch {
    return DEFAULT_HUD_CONFIG;
  }
}

export function saveHudConfig(cfg: HudConfig): void {
  try {
    window.localStorage.setItem(KEY_HUD_CONFIG, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent(HUD_CHANGE_EVENT, { detail: cfg }));
  } catch {
    // 忽略受限存储
  }
}

export function subscribeHudConfig(cb: (cfg: HudConfig) => void): () => void {
  const onEvt = (e: Event) => {
    const detail = (e as CustomEvent<HudConfig>).detail;
    cb(detail ?? loadHudConfig());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY_HUD_CONFIG) {
      cb(loadHudConfig());
    }
  };
  window.addEventListener(HUD_CHANGE_EVENT, onEvt);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(HUD_CHANGE_EVENT, onEvt);
    window.removeEventListener("storage", onStorage);
  };
}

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

/** 主窗口点击关闭按钮（×）时的行为：每次询问 / 最小化到托盘 / 直接退出程序。 */
export type MainCloseAction = "ask" | "tray" | "exit";

const KEY_MAIN_CLOSE_ACTION = "rd.mainCloseAction";
const MAIN_CLOSE_ACTION_EVENT = "rd:main-close-action-change";

export function loadMainCloseAction(): MainCloseAction {
  try {
    const v = window.localStorage.getItem(KEY_MAIN_CLOSE_ACTION);
    if (v === "tray" || v === "exit" || v === "ask") return v;
    return "ask";
  } catch {
    return "ask";
  }
}

export function saveMainCloseAction(action: MainCloseAction): void {
  try {
    window.localStorage.setItem(KEY_MAIN_CLOSE_ACTION, action);
    window.dispatchEvent(new CustomEvent<MainCloseAction>(MAIN_CLOSE_ACTION_EVENT, { detail: action }));
  } catch {
    // 忽略受限存储
  }
}

export function subscribeMainCloseAction(cb: (action: MainCloseAction) => void): () => void {
  const onEvt = (e: Event) => {
    const detail = (e as CustomEvent<MainCloseAction>).detail;
    cb(detail ?? loadMainCloseAction());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY_MAIN_CLOSE_ACTION) cb(loadMainCloseAction());
  };
  window.addEventListener(MAIN_CLOSE_ACTION_EVENT, onEvt);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(MAIN_CLOSE_ACTION_EVENT, onEvt);
    window.removeEventListener("storage", onStorage);
  };
}
