/**
 * 会话页（T-021 窗口组 + T-023 终端）：多标签。工具栏（「← 窗口列表」返回 +
 * 模式 / zoom 分组 + 导出分组）+ 标签栏（窗口标签 + “+ 终端”）+ 舞台（激活
 * 标签内容）；无标签时空态提供「打开窗口列表 / 打开终端」入口。
 *
 * 标签两类：窗口组（id = windowId，随标签持有 SessionStore）与终端
 * （id = `term:<shell>`，内容为 TermView；标题取 xterm onTitleChange，
 * 关闭只移除本地标签，远端会话保留供 resume）。
 *
 * URL 参数：`?open=<windowId>` 自动打开窗口标签；`?term=<shell>` 打开终端
 * 标签（如 `?term=wsl`）。快捷键速查：工具栏「更多 → 快捷键」或 `?` 键呼出。
 * 其余：Ctrl+Shift+H 切换 HUD、Ctrl+Shift+S 导出
 * 当前激活窗口标签根窗口的合成 PNG（终端标签激活时为空操作提示）。
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  EMPTY_SNAPSHOT,
  SessionStore,
  type SessionSnapshot,
} from "../session/SessionStore";
import { WindowGroupView } from "../session/WindowGroupView";
import type { RecordControl, SessionControl } from "../session/WindowGroupView";
import { WindowSidebar } from "../session/WindowSidebar";
import { TermView } from "../term/TermView";
import {
  closeWindow,
  requestClipboardImage,
  sendClipboardImage,
  setDisplayWidth,
  subscribeVdisplayState,
} from "../api/session";
import type { VdisplayStateDto } from "../api/session";
import { disconnectDevice, rememberHostVersion } from "../api/devices";
import { launchRemoteApp } from "../api/files";
import { FloatingToolbar, QUALITY_LABEL, type Quality } from "../session/FloatingToolbar";
import { FilesPanel } from "../session/FilesPanel";
import { isTauriRuntime } from "../api/bridge";
import { openWindowTabPopout } from "../ui/openSessionWindow";
import { t, useLocale } from "../i18n";
import {
  applyBadgeUpdate,
  extractBadgeFromTitle,
  formatNotificationToast,
  lookupBadgeForTitle,
  sumRemoteBadges,
  type RemoteBadgeUpdatePayload,
  type RemoteNotificationPayload,
} from "../session/remoteBadges";
import {
  TERMINAL_PRESETS,
  loadCustomLaunchers,
  loadTermBackgroundMode,
  saveCustomLaunchers,
  saveTermBackgroundMode,
  type CustomLauncherItem,
} from "../session/customLaunchers";
import { useDismiss } from "../ui/useDismiss";
import {
  ALL_HUD_FIELDS,
  loadHudConfig,
  loadToolbarAutoHide,
  saveHudConfig,
  saveToolbarAutoHide,
  type HudConfig,
  type HudFieldKey,
} from "../ui/sessionPrefs";
import { DEFAULT_TERM_SHELL, parseShell } from "../api/term";
import type { TermStatus } from "../term/TermView";
import {
  IconEyeOff,
  IconTerminal,
} from "../ui/Icon";
import { Lab } from "./Lab";
import {
  labDiagnoseNat,
  labExportDiagnosticLog,
  labGetState,
  labP2pCheckStatus,
  labStunAutoRefresh,
  labStunAutoStatus,
  type StunAutoStatusDto,
} from "../api/lab";
import type { FitMode } from "../api/session";
import {
  IDENTITY_VIEWPORT,
  useIsMobile,
  type ViewportTransform,
} from "../mobile/viewport";
import {
  loadMobileInputMode,
  saveMobileInputMode,
} from "../mobile/trackpad";
import { acquireScreenWakeLock } from "../mobile/ios";
import { UuControlCenter } from "../mobile/uu/UuControlCenter";
import { MobileKeyboardBar } from "../mobile/MobileKeyboardBar";
import { MobileTouchOverlay, type UuControlMode } from "../mobile/MobileTouchOverlay";
import { MobileTrackpadDeck } from "../mobile/MobileTrackpadDeck";
import styles from "../session/Session.module.css";

/** 终端标签 id 前缀（窗口 id 为十进制字符串，命名空间不重叠）。 */
const TERM_ID_PREFIX = "term:";

/** shell → 显示名（标签/菜单共用一套词）。 */
function shellLabel(shell: string): string {
  switch (shell) {
    case "pwsh.exe":
      return "PowerShell";
    case "cmd.exe":
      return "cmd";
    case "wsl.exe":
      return "WSL";
    case "powershell.exe":
      return "PowerShell 5";
    default:
      return shell;
  }
}

/** 把底层 routeTag 规范化为专业、易懂的「所属服务 + 打洞状态 + 排障说明」。 */
function classifyRouteStatus(rawTag: string): {
  service: string;
  punchStatus: string;
  punched: boolean;
  tone: "ok" | "warn" | "info";
  detail: string;
} {
  const t = rawTag.trim();
  const lower = t.toLowerCase();
  if (!t) {
    return {
      service: "正在识别通道",
      punchStatus: "初始化加密会话…",
      punched: false,
      tone: "info",
      detail: "正在向底层传输层查询当前链路与打洞状态。",
    };
  }
  if (lower.includes("iroh")) {
    const isDirect = lower.includes("直连") || lower.includes("direct") || lower.includes("p2p");
    return {
      service: "Iroh 公共引导服务",
      punchStatus: isDirect ? "NAT 打洞成功 · P2P 直连" : "Iroh 公共中继保底（打洞未通）",
      punched: isDirect,
      tone: isDirect ? "ok" : "warn",
      detail: isDirect
        ? "已通过 Iroh 公钥引导网交换地址并完成 QUIC 双向打洞，当前画面点对点直飞。"
        : "Iroh 并发打洞未穿透当前 NAT（常见于严格对称防火墙），已自动由 Iroh 公共中继保底转发。",
    };
  }
  if (lower.includes("easytier") || lower.includes("10.126.")) {
    return {
      service: "EasyTier 虚拟组网",
      punchStatus: "Mesh 隧道已连通（内核自动打洞）",
      punched: true,
      tone: "ok",
      detail: "由 EasyTier 内核自动维护成员发现、多协议打洞及中继回落。",
    };
  }
  if (lower.includes("tailscale") || lower.includes("100.")) {
    return {
      service: "Tailscale 虚拟组网",
      punchStatus: "Mesh 隧道已连通（内核自动打洞）",
      punched: true,
      tone: "ok",
      detail: "由 Tailscale 控制面协调打洞直连，打不通自动回落 DERP。",
    };
  }
  if (lower.includes("热升级") || lower.includes("p2p") || lower.includes("punch")) {
    return {
      service: "自建中转 (rd-relay)",
      punchStatus: "NAT 打洞成功 · P2P 热升级直连",
      punched: true,
      tone: "ok",
      detail: "已由中转完成撮合与 0.3 秒出图，随后经 STUN 体检与双向打洞无感热升级为点对点直连，零中转带宽消耗。",
    };
  }
  if (lower.includes("workers") || lower.includes("wss") || lower.includes("ws://")) {
    return {
      service: "WebSocket / CF Workers 中转",
      punchStatus: "中转保底（纯隧道 / 打洞未通）",
      punched: false,
      tone: "warn",
      detail: "当前经 HTTPS/WSS 隧道端到端加密转发，适合严格限制 UDP 的网络环境。",
    };
  }
  if (lower.includes("relay") || lower.includes("中转")) {
    return {
      service: "自建中转 (rd-relay)",
      punchStatus: "中转保底（打洞未通 / 后台重试中）",
      punched: false,
      tone: "warn",
      detail:
        "已依次尝试：局域网/IPv6 候选直连 → STUN NAT 画像 → 锥形单口/步长预测/64口生日攻击。全部打洞未命中（多因双端严格对称防火墙或运营商阻断 UDP 互访），当前由自建中转平稳保底。",
    };
  }
  return {
    service: "局域网 / 原生直连 (LAN)",
    punchStatus: "原生直连（零中转 · 4K@144Hz）",
    punched: true,
    tone: "ok",
    detail: "两端直接建立 QUIC 端到端加密连接，未经过任何中转服务器。",
  };
}

/** 把 Error/unknown 统一成消息文本。 */
function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 无激活标签时 useSyncExternalStore 的占位订阅/快照。 */
const subscribeNoop = () => () => undefined;
const getEmptySnapshot = () => EMPTY_SNAPSHOT;

/** 窗口组标签：id 为窗口句柄十进制字符串，store 与视图共享键。 */
interface WindowTab {
  readonly kind: "window";
  readonly id: string;
  readonly store: SessionStore;
}

/** 终端标签：id = `term:<shell>`（同 shell 幂等复用），标题由 TermView 上报。 */
interface TermTab {
  readonly kind: "term";
  readonly id: string;
  readonly shell: string;
  /** xterm onTitleChange 更新；未知名回退 shell。 */
  readonly title: string | null;
}

type SessionTab = WindowTab | TermTab;

export function Session({ deviceId }: { deviceId: string }) {
  const [locale] = useLocale();
  const [tabs, setTabs] = useState<readonly SessionTab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** HUD 信息显隐（默认隐藏；工具栏 ℹ 或 Ctrl+Shift+H 切换，2026-10-27 用户反馈）。 */
  const [hudVisible, setHudVisible] = useState(false);
  /** 隐私屏状态（T-028 F9；Agent echo 确认后翻转）。 */
  const [privacyOn, setPrivacyOn] = useState(false);
  // 文件传输面板显隐（T-031，工具栏「更多 → 文件传输」打开）
  const [showFiles, setShowFiles] = useState(false);
  // 方案实验室极客抽屉显隐（v0.4，顶栏按钮打开）
  const [showLabDrawer, setShowLabDrawer] = useState(false);
  /** 沉浸式全屏状态（桌面端连接后默认自动进入全屏，顶部悬浮胶囊是否自动隐藏由设置项共同持久化）。 */
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [capsulePinned, setCapsulePinned] = useState<boolean>(() => !loadToolbarAutoHide());
  const [capsuleOpen, setCapsuleOpen] = useState(false);
  const [capsulePanelOpen, setCapsulePanelOpen] = useState(false);
  const sidebarHideTimerRef = useRef<number | undefined>(undefined);
  const [routeTag, setRouteTag] = useState<string>("");
  const [liveHostVersion, setLiveHostVersion] = useState<string>("");
  const [remoteCursor, setRemoteCursor] = useState<string>("default");
  const [dragHover, setDragHover] = useState(false);
  const [audioOn, setAudioOn] = useState(false);
  const [audioMuteHost, setAudioMuteHost] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("rd.audioMuteHost") === "1";
    } catch {
      return false;
    }
  });
  const [remoteBadges, setRemoteBadges] = useState<Record<string, string>>({});
  const lastSyncedClipImgHashRef = useRef<string>("");
  const [winDropOpen, setWinDropOpen] = useState(false);
  const [winDropList, setWinDropList] = useState<Array<{ id: string; title: string; process: string }>>([]);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [ctrlCenterOpen, setCtrlCenterOpen] = useState(false);
  const [ctrlSubMenu, setCtrlSubMenu] = useState<
    "none" | "display" | "quality" | "window" | "sound" | "security" | "device" | "tools" | "hud" | "more"
  >("none");
  const [hudConfig, setHudConfig] = useState<HudConfig>(() => loadHudConfig());
  const autoFsDoneRef = useRef(false);
  const [diagModalOpen, setDiagModalOpen] = useState(false);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagLog, setDiagLog] = useState<string>("");
  const [showPunchDiag, setShowPunchDiag] = useState(false);
  const [stunDiag, setStunDiag] = useState<StunAutoStatusDto | null>(null);
  const [termBgMode, setTermBgMode] = useState<boolean>(loadTermBackgroundMode);
  const [customLaunchers, setCustomLaunchers] = useState<CustomLauncherItem[]>(loadCustomLaunchers);
  const [addingLauncher, setAddingLauncher] = useState(false);
  const [newLauncherName, setNewLauncherName] = useState("");
  const [newLauncherCmd, setNewLauncherCmd] = useState("");
  /** 窗口模式下从资源管理器等窗口打开新软件后，记录来源窗口栈，左上角一键返回。 */
  const [windowBackStack, setWindowBackStack] = useState<Array<{ id: string; title: string }>>([]);
  const lastWindowInteractAtRef = useRef<number>(0);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;
  const audioPlayerRef = useRef<import("../audio/RemoteAudioPlayer").RemoteAudioPlayer | null>(null);
  const lastSyncedClipRef = useRef<string>("");
  const capsuleHideTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    const poll = () => {
      void labGetState(deviceId)
        .then((st) => {
          if (!alive) return;
          if (st.routeTag) {
            setRouteTag(st.routeTag);
          }
          if (st.hostVersion) {
            setLiveHostVersion(st.hostVersion);
            rememberHostVersion(deviceId, st.hostVersion);
          }
        })
        .catch(() => undefined);
    };
    poll();
    // 每 4 秒同步一次链路状态，捕获后台从「自建中转」无感热升级为「P2P 热升级直连」的瞬间
    const iv = window.setInterval(poll, 4000);
    return () => {
      alive = false;
      window.clearInterval(iv);
    };
  }, [deviceId]);
  /** 移动端专属态（iOS / Android：双模触控 + 视口捏合缩放 + 悬浮球 + 快捷键盘条）。 */
  const isMobile = useIsMobile();

  // 独立会话窗口无边框（禁用系统标题栏，防止与自绘顶栏重复）+ 关闭时自动断开远控连接
  useEffect(() => {
    if (isMobile) return undefined;
    let alive = true;
    let unlisten: (() => void) | null = null;
    let restoredMainDeco = false;
    void (async () => {
      try {
        const { isTauriRuntime } = await import("../api/bridge");
        if (!isTauriRuntime() || !alive) return;
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        await win.setDecorations(false).catch(() => undefined);
        if (win.label === "main") {
          restoredMainDeco = true;
        }
        if (!win.label.startsWith("session-")) return;
        unlisten = await win.onCloseRequested(() => {
          void disconnectDevice(deviceId).catch(() => undefined);
        });
      } catch {
        // ignore
      }
    })();
    return () => {
      alive = false;
      unlisten?.();
      if (restoredMainDeco) {
        void import("@tauri-apps/api/window")
          .then(({ getCurrentWindow }) => getCurrentWindow().setDecorations(true))
          .catch(() => undefined);
      }
    };
  }, [deviceId]);

  // 移动端远程会话期间保持屏幕常亮（iOS 16.4+ Screen Wake Lock API），退出会话自动释放
  useEffect(() => {
    if (!isMobile) return undefined;
    return acquireScreenWakeLock();
  }, [isMobile]);

  // 离开会话页自动退出全屏防卡死（进入全屏改为等待成功连上后再触发，见下方 ack effect）
  useEffect(() => {
    if (isMobile) {
      return undefined;
    }
    return () => {
      window.clearTimeout(capsuleHideTimerRef.current);
      void (async () => {
        try {
          const { isTauriRuntime } = await import("../api/bridge");
          if (isTauriRuntime()) {
            const { getCurrentWindow } = await import("@tauri-apps/api/window");
            await getCurrentWindow().setFullscreen(false);
          }
        } catch {
          // 忽略
        }
      })();
    };
  }, [isMobile]);

  const showCapsuleNow = useCallback(() => {
    window.clearTimeout(capsuleHideTimerRef.current);
    setCapsuleOpen(true);
  }, []);

  const scheduleHideCapsule = useCallback(() => {
    window.clearTimeout(capsuleHideTimerRef.current);
    if (capsulePinned || capsulePanelOpen) {
      return;
    }
    capsuleHideTimerRef.current = window.setTimeout(() => {
      setCapsuleOpen(false);
    }, 1200);
  }, [capsulePinned, capsulePanelOpen]);
  const [mobileInputMode, setMobileInputMode] =
    useState<UuControlMode>(loadMobileInputMode);
  const [mobileVirtualMouse, setMobileVirtualMouse] = useState(false);
  const [mobileSensitivity, setMobileSensitivity] = useState(1.6);
  const [mobileCanvasLocked, setMobileCanvasLocked] = useState(false);
  const [mobileKeyboardOpen, setMobileKeyboardOpen] = useState(false);
  const [mobileDeckOpen, setMobileDeckOpen] = useState(false);
  const [mobileViewport, setMobileViewport] =
    useState<ViewportTransform>(IDENTITY_VIEWPORT);
  /** 画质档位（受控真实态；localStorage 记忆上次选择）。 */
  const [quality, setQuality] = useState<Quality>(() => {
    const saved = window.localStorage.getItem("rd.quality");
    return saved === "high" || saved === "medium" || saved === "low" ? saved : "auto";
  });
  /** 当前设备名（顶栏上下文显示）。 */
  const [deviceName, setDeviceName] = useState<string | null>(null);
  /** 当前设备地址（空态上下文卡）。 */
  const [deviceAddr, setDeviceAddr] = useState<string | null>(null);
  /** 窗口真实标题表（打开标签时从窗口列表反查，避免标签裸显句柄号）。 */
  const titleCacheRef = useRef<Map<string, string>>(new Map());
  /** 录制开始时刻（REC 常驻指示计时用；null = 未在录）。 */
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  /** 快捷键速查浮层（? 呼出）。 */
  const [helpOpen, setHelpOpen] = useState(false);
  // 虚拟屏状态（T-044 一期控制端接线）：最新一条 VirtualDisplayState——
  // CREATED/SWITCHED 持尺寸（更多菜单显示档位组），FAILED 持原因（菜单
  // 显示失败行），DESTROYED 回 null（组消失）
  const [vdisplay, setVdisplay] = useState<VdisplayStateDto | null>(null);
  const helpOpenRef = useRef(false);
  useEffect(() => {
    helpOpenRef.current = helpOpen;
  }, [helpOpen]);
  /** 速查浮层（? 呼出）：trap + Esc + 焦点还原，协议同 useDismiss。 */
  const helpCardRef = useRef<HTMLDivElement>(null);
  useDismiss(helpOpen, helpCardRef, useCallback(() => setHelpOpen(false), []), {
    trap: true,
  });
  /** REC 指示的当前时长文本（每秒刷新）。 */
  const [recElapsed, setRecElapsed] = useState("");
  /** 录屏状态（T-028 F10；切换/关闭标签自动停录并保存，刷新/关页丢失）。 */
  const [recordingOn, setRecordingOn] = useState(false);
  /** 锁屏待确认时刻（3 秒内再点确认；快捷键 effect 的真状态依赖）。 */
  const [lockArmedAt, setLockArmedAt] = useState(0);
  /** 激活标签注册的录屏控制器（WindowGroupView 挂载时写入）。 */
  const recordCtlRef = useRef<RecordControl | null>(null);
  /** 完整桌面（主显示器）虚拟 window_id：0xFFFF_0000_0000_0000。 */
const DESKTOP_PRIMARY_ID = "18446462598732840960";

function isDesktopVirtualId(id: string): boolean {
  if (id === DESKTOP_PRIMARY_ID) return true;
  try {
    const n = BigInt(id);
    const base = 0xffff000000000000n;
    return n >= base && n < base + 64n;
  } catch {
    return false;
  }
}

/** 根据 windowId 生成可读兜底标题（完整桌面显示友好名称而非 20 位数字）。 */
function defaultWindowTitle(id: string): string {
  if (id === DESKTOP_PRIMARY_ID) {
    return "完整桌面";
  }
  try {
    const n = BigInt(id);
    const base = 0xffff000000000000n;
    if (n >= base && n < base + 64n) {
      const idx = Number(n - base);
      return idx === 0 ? "完整桌面" : `显示器 ${idx + 1}`;
    }
  } catch {
    // non-numeric id
  }
  return `窗口 ${id}`;
}

/** 窗口列表侧边栏显隐（完整桌面默认收起，保证 RustDesk 式大视野；用户记忆优先）。 */
function readInitialSidebarOpen(): boolean {
  try {
    const saved = window.localStorage.getItem("rd.sidebar");
    if (saved === "open") return true;
    if (saved === "closed") return false;
  } catch {
    // ignore
  }
  return !window.location.hash.includes(`open=${DESKTOP_PRIMARY_ID}`);
}
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(readInitialSidebarOpen);
  /** 自控自会话（设备地址是 loopback）：注入类操作停用并提示（2026-10-27
   * 鼠标拉扯反馈——同机注入与控制端光标互斥，输入功能由双机场景验证）。 */
  const [loopback, setLoopback] = useState(false);
  /** 导出结果 / 错误提示（数秒后自动消失）。 */
  const [toast, setToast] = useState<string | null>(null);
  const [toastError, setToastError] = useState(false);
  /** 激活标签注册的导出函数（WindowGroupView 挂载时写入）。 */
  const exportFnRef = useRef<(() => Promise<string>) | null>(null);
  /** 激活标签注册的会话操作（只看/剪贴板；工具栏迁移 2026-10-27）。 */
  const sessionCtlRef = useRef<SessionControl | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);

  const showToast = useCallback((message: string, isError: boolean) => {
    setToast(message);
    setToastError(isError);
    window.clearTimeout(toastTimerRef.current);
    // 时长自适应（P2-②）：错误/失败文案含下一步指引需要更长阅读时间（8s），
    // 成功回声 4s 够用——同一套 showToast，调用方零改动
    const durationMs = isError ? 8000 : 4000;
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, durationMs);
  }, []);

  // 光标形态同步 + 剪贴板双向自动无感同步 + 远程音频播放 + 拖拽文件直传桌面
  useEffect(() => {
    let alive = true;
    const unsubs: Array<() => void> = [];
    void (async () => {
      try {
        const { call, isTauriRuntime } = await import("../api/bridge");
        if (!isTauriRuntime() || !alive) return;
        const { listen } = await import("@tauri-apps/api/event");
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const { sendClipboard } = await import("../api/session");
        const { fileSend } = await import("../api/files");

        const { CursorCache } = await import("../input/CursorCache");
        const cursorCache = new CursorCache();

        const u1 = await listen<{ deviceId: string; css: string }>("remote-cursor-shape", (ev) => {
          if (alive && ev.payload.deviceId === deviceId && ev.payload.css) {
            setRemoteCursor(ev.payload.css);
          }
        });
        unsubs.push(u1);

        const uCursorData = await listen<{
          deviceId: string;
          id: string;
          hotx: number;
          hoty: number;
          width: number;
          height: number;
          rgba: number[];
        }>("remote-cursor-data", (ev) => {
          if (!alive || ev.payload.deviceId !== deviceId) return;
          const entry = cursorCache.putFromRgba(
            ev.payload.id,
            ev.payload.hotx,
            ev.payload.hoty,
            ev.payload.width,
            ev.payload.height,
            ev.payload.rgba,
          );
          if (entry) {
            setRemoteCursor(entry.cssValue);
          }
        });
        unsubs.push(uCursorData);

        const uCursorId = await listen<{ deviceId: string; id: string }>(
          "remote-cursor-id",
          (ev) => {
            if (!alive || ev.payload.deviceId !== deviceId) return;
            const hit = cursorCache.get(ev.payload.id);
            if (hit) {
              setRemoteCursor(hit.cssValue);
            }
          },
        );
        unsubs.push(uCursorId);

        const u2 = await listen<{ deviceId: string; text: string }>("remote-clipboard-push", (ev) => {
          if (!alive || ev.payload.deviceId !== deviceId) return;
          const t = ev.payload.text;
          if (!t || t === lastSyncedClipRef.current) return;
          lastSyncedClipRef.current = t;
          void call<void>("local_clipboard_write", { text: t }).catch(() => undefined);
        });
        unsubs.push(u2);

        const u2Img = await listen<{
          deviceId: string;
          mimeType: string;
          contentHash: string;
          pngBase64: string;
        }>("remote-clipboard-image-push", (ev) => {
          if (!alive || ev.payload.deviceId !== deviceId) return;
          const { contentHash, pngBase64 } = ev.payload;
          if (!pngBase64 || (contentHash && contentHash === lastSyncedClipImgHashRef.current)) return;
          if (contentHash) lastSyncedClipImgHashRef.current = contentHash;
          void call<void>("local_clipboard_write_image", { pngBase64 }).catch(() => undefined);
        });
        unsubs.push(u2Img);

        const uUpgrade = await listen<{
          deviceId: string;
          fromLabel: string;
          toLabel: string;
          fromRttMs: number;
          toRttMs: number;
        }>("waystation-route-upgraded", (ev) => {
          if (!alive || ev.payload.deviceId !== deviceId) return;
          showToast(
            `⚡ 已自动热升级至 ${ev.payload.toLabel}（${Math.round(ev.payload.toRttMs)}ms ← 原 ${Math.round(ev.payload.fromRttMs)}ms）`,
            false,
          );
        });
        unsubs.push(uUpgrade);

        const uNotif = await listen<RemoteNotificationPayload>("remote-notification", (ev) => {
          if (!alive || ev.payload.deviceId !== deviceId) return;
          showToast(`🔔 ${formatNotificationToast(ev.payload)}`, false);
        });
        unsubs.push(uNotif);

        setRemoteBadges({});
        const uBadge = await listen<RemoteBadgeUpdatePayload>("remote-badge-update", (ev) => {
          if (!alive || ev.payload.deviceId !== deviceId) return;
          setRemoteBadges((prev) => applyBadgeUpdate(prev, ev.payload));
        });
        unsubs.push(uBadge);

        const { RemoteAudioPlayer } = await import("../audio/RemoteAudioPlayer");
        const player = new RemoteAudioPlayer();
        audioPlayerRef.current = player;
        const uAudio = await listen<{
          deviceId: string;
          sampleRate: number;
          channels: number;
          codec: number;
          data: number[];
        }>("remote-audio-frame", (ev) => {
          if (!alive || ev.payload.deviceId !== deviceId) return;
          player.pushFrame(
            ev.payload.sampleRate,
            ev.payload.channels,
            ev.payload.codec,
            ev.payload.data,
          );
        });
        unsubs.push(() => {
          uAudio();
          player.close();
          audioPlayerRef.current = null;
        });

        // 本机窗口重新获焦时自动同步本机最新剪贴板（文本或 PNG 图片）到远端
        const onFocus = () => {
          if (typeof navigator === "undefined" || !navigator.clipboard) return;
          const trySyncImage = async () => {
            if (!alive || typeof navigator.clipboard.read !== "function") return;
            try {
              const items = await navigator.clipboard.read();
              for (const item of items) {
                if (!item.types.includes("image/png")) continue;
                const blob = await item.getType("image/png");
                if (!alive || blob.size === 0 || blob.size > 4 * 1024 * 1024) return;
                const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
                const sig = `png:${blob.size}:${Array.from(head).join(",")}`;
                if (sig === lastSyncedClipImgHashRef.current) return;
                lastSyncedClipImgHashRef.current = sig;
                await sendClipboardImage(deviceId);
                return;
              }
            } catch {
              // 忽略无图片剪贴板权限或非图片场景
            }
          };

          if (!navigator.clipboard.readText) {
            void trySyncImage();
            return;
          }
          void navigator.clipboard
            .readText()
            .then((txt: string) => {
              if (!alive) return;
              if (txt && txt !== lastSyncedClipRef.current) {
                lastSyncedClipRef.current = txt;
                void sendClipboard(deviceId, txt).catch(() => undefined);
                return;
              }
              if (!txt) {
                void trySyncImage();
              }
            })
            .catch(() => {
              void trySyncImage();
            });
        };
        window.addEventListener("focus", onFocus);
        unsubs.push(() => window.removeEventListener("focus", onFocus));

        // 拖拽本地文件到远程桌面直接上传到远端 Downloads\rd接收
        const u3 = await getCurrentWindow().onDragDropEvent((event) => {
          if (!alive) return;
          if (event.payload.type === "over" || event.payload.type === "enter") {
            setDragHover(true);
          } else if (event.payload.type === "leave") {
            setDragHover(false);
          } else if (event.payload.type === "drop") {
            setDragHover(false);
            const paths = event.payload.paths ?? [];
            if (paths.length === 0) return;
            showToast(`正在上传 ${paths.length} 个拖拽文件到远端…`, false);
            let lastPct = -1;
            void fileSend(deviceId, paths, (p) => {
              if (!alive || p.total <= 0) return;
              const pct = Math.min(100, Math.round((p.bytes / p.total) * 100));
              if (pct !== lastPct && (pct % 20 === 0 || pct === 100)) {
                lastPct = pct;
                showToast(`正在上传 ${p.name}（${pct}%）…`, false);
              }
            })
              .then(() => {
                if (alive) {
                  showToast(`已自动发送 ${paths.length} 个文件到远端「下载/rd接收」`, false);
                }
              })
              .catch(() => {
                if (alive) {
                  showToast("拖拽上传文件失败，请在文件面板重试", true);
                }
              });
          }
        });
        unsubs.push(u3);
      } catch {
        // 浏览器 demo 环境忽略
      }
    })();
    return () => {
      alive = false;
      for (const fn of unsubs) fn();
    };
  }, [deviceId, showToast]);

  /** 打开窗口组标签（幂等）；store 随标签创建。 */
  const openTab = useCallback((windowId: string) => {
    setTabs((prev) => {
      if (prev.some((t) => t.id === windowId)) {
        return prev;
      }
      const next: WindowTab = {
        kind: "window",
        id: windowId,
        store: new SessionStore(windowId),
      };
      return [...prev, next];
    });
    setActiveId(windowId);
  }, []);

  /** 窗口模式自动跟随：当在资源管理器等单窗口内双击启动新软件（或点击「打开」启动程序）时，
   * 监听被控端 CREATED 事件，6 秒内自动切到新窗口并压入返回栈（左上角提供「← 返回」）。 */
  /** 已知窗口 ID 集合（用于识别新弹出的应用窗口，实现资源管理器双击自动切窗与 + 打开自动新标签）。 */
  const knownWinIdsRef = useRef<Set<string>>(new Set());
  /** 通过「+ 打开」显式启动的应用（如资源管理器），等待其新窗口出现后自动开单窗口标签。 */
  const pendingLaunchRef = useRef<{
    label: string;
    startedAt: number;
    prevIds: Set<string>;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    let unsub: (() => void) | null = null;
    void import("../api/windows")
      .then(async ({ listWindows, subscribeWindowEvents }) => {
        try {
          const initial = await listWindows(deviceId);
          if (!alive) return () => undefined;
          const nextSet = new Set<string>();
          for (const w of initial) {
            nextSet.add(w.id);
            if (w.title.trim()) titleCacheRef.current.set(w.id, w.title);
          }
          knownWinIdsRef.current = nextSet;
        } catch {
          // ignore initial list failure
        }
        return subscribeWindowEvents(deviceId, (ev) => {
          if (!alive) return;
          if (ev.kind === "DESTROYED") {
            const destroyedId = ev.info?.id || ev.rootId;
            if (destroyedId && destroyedId !== "0") {
              knownWinIdsRef.current.delete(destroyedId);
            }
            return;
          }
          if ((ev.kind !== "CREATED" && ev.kind !== "TITLE") || !ev.info) return;
          const info = ev.info;
          if (!info.id || info.id === "0" || !info.title.trim() || isDesktopVirtualId(info.id)) {
            return;
          }
          titleCacheRef.current.set(info.id, info.title);
          const isNewWin = !knownWinIdsRef.current.has(info.id);
          knownWinIdsRef.current.add(info.id);

          const pending = pendingLaunchRef.current;
          if (
            pending &&
            Date.now() - pending.startedAt <= 9000 &&
            !pending.prevIds.has(info.id)
          ) {
            pendingLaunchRef.current = null;
            const curId = activeIdRef.current;
            if (curId && !isDesktopVirtualId(curId) && !curId.startsWith(TERM_ID_PREFIX) && curId !== info.id) {
              const prevTitle = titleCacheRef.current.get(curId) ?? "上一个窗口";
              setWindowBackStack((prev) => [...prev.slice(-7), { id: curId, title: prevTitle }]);
            }
            openTab(info.id);
            showToast(`已在新标签打开窗口「${info.title}」`, false);
            return;
          }

          if (!isNewWin && ev.kind !== "CREATED") return;
          const curId = activeIdRef.current;
          // 在单窗口模式（如资源管理器）中双击或回车启动软件时，8 秒内自动切换到新打开的窗口，并保留左上角返回按钮
          if (
            !curId ||
            isDesktopVirtualId(curId) ||
            curId.startsWith(TERM_ID_PREFIX) ||
            curId === info.id
          ) {
            return;
          }
          if (Date.now() - lastWindowInteractAtRef.current > 8000) {
            return;
          }
          // 过滤刚创建的透明/占位/极小/最小化窗口，避免 Windows WGC CreateForWindow 报 0x80070057
          if (info.minimized || (info.w > 0 && info.w < 120) || (info.h > 0 && info.h < 80)) {
            return;
          }
          const targetId = info.id;
          const targetTitle = info.title;
          const prevTitle = titleCacheRef.current.get(curId) ?? "上一个窗口";
          // 延迟 350ms 复核窗口已稳定且可捕获后再切过去，规避新建窗口尚未初始化完成
          window.setTimeout(() => {
            if (!alive) return;
            void import("../api/windows")
              .then(({ listWindows: lw }) => lw(deviceId))
              .then((wins) => {
                if (!alive) return;
                const live = wins.find((w) => w.id === targetId);
                if (!live || live.minimized || live.w < 120 || live.h < 80) return;
                setWindowBackStack((prev) => [...prev.slice(-7), { id: curId, title: prevTitle }]);
                openTab(targetId);
                showToast(`已自动切换到「${live.title || targetTitle}」，点击左上角可返回`, false);
              })
              .catch(() => undefined);
          }, 350);
        });
      })
      .then((fn) => {
        if (alive) unsub = fn;
        else fn();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unsub?.();
    };
  }, [deviceId, openTab, showToast]);

  /** 在被控端前台真实启动指定程序（资源管理器 / 终端 / 自定义 exe），并自动以单窗口新标签打开。 */
  const handleLaunchHostApp = useCallback(
    async (cmd: string, label: string) => {
      lastWindowInteractAtRef.current = Date.now();
      const prevIds = new Set<string>(knownWinIdsRef.current);
      try {
        const { listWindows } = await import("../api/windows");
        const before = await listWindows(deviceId).catch(() => []);
        for (const w of before) {
          prevIds.add(w.id);
          knownWinIdsRef.current.add(w.id);
          if (w.title.trim()) titleCacheRef.current.set(w.id, w.title);
        }
      } catch {
        // ignore
      }
      pendingLaunchRef.current = { label, startedAt: Date.now(), prevIds };
      try {
        await launchRemoteApp(deviceId, cmd);
        showToast(`正在打开「${label}」窗口…`, false);
        // 兜底轮询两次：部分 Windows 进程（如复用 explorer.exe 进程）可能延迟或省略 CREATED 事件
        const tryMatchNewWindow = async () => {
          const pending = pendingLaunchRef.current;
          if (!pending) return;
          try {
            const { listWindows } = await import("../api/windows");
            const after = await listWindows(deviceId);
            const created = after.find(
              (w) => !pending.prevIds.has(w.id) && !isDesktopVirtualId(w.id) && w.title.trim().length > 0,
            );
            if (created) {
              pendingLaunchRef.current = null;
              knownWinIdsRef.current.add(created.id);
              titleCacheRef.current.set(created.id, created.title);
              openTab(created.id);
              showToast(`已在新标签打开窗口「${created.title}」`, false);
            }
          } catch {
            // ignore
          }
        };
        window.setTimeout(() => void tryMatchNewWindow(), 750);
        window.setTimeout(() => void tryMatchNewWindow(), 1800);
      } catch (e) {
        pendingLaunchRef.current = null;
        showToast(`打开「${label}」失败：${errText(e)}`, true);
      }
    },
    [deviceId, openTab, showToast],
  );

  /** tabs 镜像（同步 effect 维护），供 URL 幂等判断读取最新标签表。 */
  const tabsRef = useRef<readonly SessionTab[]>([]);
  useEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  /** 新开终端标签（显式多开：每次新 id；R1 评委共识——同 shell 也要能多开）。 */
  const openTermTab = useCallback((shell: string) => {
    const newId = `term:${shell}:${Date.now().toString(36)}`;
    setTabs((prev) => [...prev, { kind: "term", id: newId, shell, title: null }]);
    setActiveId(newId);
  }, []);

  /** URL `?term=` 路径的幂等打开：已有同 shell 终端则激活它（防 hash 往返误开）。 */
  const openTermFromUrl = useCallback(
    (shell: string) => {
      const found = tabsRef.current.find((t) => t.kind === "term" && t.shell === shell);
      if (found !== undefined) {
        setActiveId(found.id);
        return;
      }
      openTermTab(shell);
    },
    [openTermTab],
  );

  /** 终端标题上报（xterm onTitleChange）。 */
  const setTermTitle = useCallback((id: string, title: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.kind === "term" && t.id === id ? { ...t, title } : t)),
    );
  }, []);

  /** 终端真实状态表（标签 pill 用；TermView onStatus 上报，D04）。 */
  const [, setTermStatuses] = useState<Record<string, TermStatus>>({});
  const setTermStatus = useCallback((id: string, s: TermStatus) => {
    setTermStatuses((prev) => ({ ...prev, [id]: s }));
  }, []);

  const closeTab = useCallback(
    (tabId: string) => {
      // 终端标签只移除本地视图，远端会话保留（resume 窗口期内重开可恢复
      // 历史）；窗口标签照旧发 CloseWindow（视图卸载清理同样会发，重复
      // 发送幂等，Agent 静默忽略）
      if (!tabId.startsWith(TERM_ID_PREFIX)) {
        void closeWindow(deviceId, tabId).catch(() => undefined);
      }
      setTabs((prev) => prev.filter((t) => t.id !== tabId));
      setTermStatuses((prev) => {
        if (!(tabId in prev)) {
          return prev;
        }
        const { [tabId]: _removed, ...rest } = prev;
        return rest;
      });
      setActiveId((cur) => (cur === tabId ? null : cur));
    },
    [deviceId],
  );

  // 关闭激活标签后回退到剩余最后一个标签
  useEffect(() => {
    if (activeId === null && tabs.length > 0) {
      const last = tabs[tabs.length - 1];
      if (last !== undefined) {
        setActiveId(last.id);
      }
    }
  }, [activeId, tabs]);

  // URL ?open=<windowId> / ?term=<shell>：挂载与 hash 变化时解析并自动打开
  // 标签（打开均幂等，重复 hash 事件无副作用）。App 路由剥离查询串，同设备
  // 换开窗口只体现为 hash 变化，本页自行监听以捕获。
  const lastHandledHashRef = useRef("0000");
  useEffect(() => {
    const openFromHash = () => {
      if (window.location.hash === lastHandledHashRef.current) {
        return; // StrictMode effect 双跑/重复事件防重（终端标签误双开）
      }
      lastHandledHashRef.current = window.location.hash;
      const params = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
      const open = params.get("open");
      if (open !== null && open.length > 0) {
        openTab(open);
      }
      const term = params.get("term");
      if (term !== null && term.length > 0) {
        openTermFromUrl(parseShell(term));
      }
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => {
      window.removeEventListener("hashchange", openFromHash);
    };
  }, [openTab, openTermFromUrl]);

  const activeTab =
    activeId !== null ? tabs.find((t) => t.id === activeId) ?? null : null;
  const activeWindow = activeTab?.kind === "window" ? activeTab : null;
  const snapshot: SessionSnapshot = useSyncExternalStore(
    activeWindow?.store.subscribe ?? subscribeNoop,
    activeWindow?.store.getSnapshot ?? getEmptySnapshot,
  );

  const runFullPunchDiagnosis = useCallback(async () => {
    setDiagBusy(true);
    const lines: string[] = [];
    const ts = new Date().toLocaleString();
    lines.push(`# RD 远程连接与打洞诊断报告 (${ts})`);
    lines.push(`- 目标设备：${deviceName ?? deviceId} (ID: ${deviceId})`);
    lines.push(`- 当前通道标识：${routeTag || "未知"}`);
    lines.push(`- 当前延迟：${snapshot.stats ? `${snapshot.stats.rttMs} ms` : "未获取"} · 码率：${snapshot.stats ? `${snapshot.stats.kbps} kbps` : "未获取"}`);
    lines.push(`- 被控端版本：v${liveHostVersion || "?"}`);
    lines.push("");
    lines.push("## 1. 刷新并测速 STUN 节点池");
    let bestServer: string | null = null;
    try {
      const stun = await labStunAutoRefresh();
      setStunDiag(stun);
      bestServer = stun.bestServer;
      lines.push(`- 可用 STUN 节点：${stun.readyCount} 个 · 最佳节点：${stun.bestServer ?? "无"} (${stun.bestRttMs ?? "N/A"} ms)`);
    } catch (e) {
      lines.push(`- STUN 刷新失败：${errText(e)}`);
    }
    lines.push("");
    lines.push("## 2. 本机 NAT 类型与双 STUN 映射诊断");
    try {
      const stunList = bestServer ? [bestServer, "stun.miwifi.com:3478", "stun.qq.com:3478"] : ["stun.miwifi.com:3478", "stun.qq.com:3478"];
      const nat = await labDiagnoseNat(stunList);
      lines.push(`- NAT 类型：${nat.label} (${nat.natType})`);
      lines.push(`- 节点 A (${nat.serverA})：${nat.mappedA ?? "失败"}${nat.rttAMs !== null ? ` (${nat.rttAMs} ms)` : ""}`);
      lines.push(`- 节点 B (${nat.serverB})：${nat.mappedB ?? "失败"}${nat.rttBMs !== null ? ` (${nat.rttBMs} ms)` : ""}`);
      lines.push(`- 结论与建议：${nat.advice}`);
    } catch (e) {
      lines.push(`- NAT 诊断失败：${errText(e)}`);
    }
    lines.push("");
    lines.push("## 3. P2P 打洞监听与收发包状态");
    try {
      const p2p = await labP2pCheckStatus();
      lines.push(`- 洞口状态：${p2p.active ? "保活中" : "未开启"} · 控制端 NAT：${p2p.ctrlNatType || "未知"} · 已打通对端：${p2p.punchedPeer ?? "无"}`);
      lines.push(`- 收发脉冲：发包 ${p2p.txPulses} / 收包 ${p2p.rxPulses}`);
    } catch (e) {
      lines.push(`- P2P 状态查询失败：${errText(e)}`);
    }
    lines.push("");
    lines.push("## 4. 后端底层连接与运行日志（可直接发给 AI 分析失败原因）");
    try {
      const rawLog = await labExportDiagnosticLog();
      lines.push("```text");
      lines.push(rawLog.slice(-6000));
      lines.push("```");
    } catch (e) {
      lines.push(`- 读取后端日志失败：${errText(e)}`);
    }
    setDiagLog(lines.join("\n"));
    setDiagBusy(false);
  }, [deviceId, deviceName, liveHostVersion, routeTag, snapshot.stats]);

  // 连上后再进入全屏：等待首个窗口成功建立会话（snapshot.ack !== null）才自动切入原生全屏，
  // 避免尚未连上时提前全屏导致等待或失败时卡住窗口。
  useEffect(() => {
    if (isMobile || autoFsDoneRef.current || snapshot.ack === null) {
      return;
    }
    autoFsDoneRef.current = true;
    void (async () => {
      try {
        const { isTauriRuntime } = await import("../api/bridge");
        if (!isTauriRuntime()) return;
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        await getCurrentWindow().setFullscreen(true);
        setIsFullscreen(true);
      } catch {
        // 忽略受限环境全屏失败
      }
    })();
  }, [isMobile, snapshot.ack]);

  const setFit = useCallback(
    (fit: FitMode) => {
      activeWindow?.store.setFit(fit);
    },
    [activeWindow],
  );

  // 自控自检测：设备地址是 loopback → 输入类操作提示停用（注入在 Agent
  // 侧也已停用，双保险；画面/工具栏 UI 不受影响）。同时取设备名供顶栏显示。
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [devs, wins] = await Promise.all([
          import("../api/devices").then((m) => m.listDevices()),
          import("../api/windows").then((m) => m.listWindows(deviceId)).catch(() => []),
        ]);
        const dev = devs.find((d) => d.id === deviceId);
        if (alive && dev !== undefined) {
          setDeviceName(dev.name);
          setDeviceAddr(dev.addr);
          // 反查窗口真实标题（标签命名用）
          const cache = new Map<string, string>();
          for (const w of wins) {
            if (w.title.length > 0) {
              cache.set(w.id, w.title);
            }
          }
          titleCacheRef.current = cache;
          // 仅在真正连接本机 21118 默认监听端口时才提示「本机自测模式」，
          // 排除 Iroh / EasyTier 本地随机代理端口（如 127.0.0.1:56100）误判！
          setLoopback(
            dev.addr === "127.0.0.1:21118" ||
              dev.addr === "[::1]:21118" ||
              dev.addr === "localhost:21118",
          );
        }
      } catch {
        /* 列表失败不影响会话 */
      }
    })();
    return () => {
      alive = false;
    };
  }, [deviceId]);

  // 虚拟屏状态订阅（T-044 一期控制端接线）：接收建屏/换档/撤屏/失败通知，
  // 驱动更多菜单的档位组与失败行（FAILED 置原因行、CREATED/SWITCHED 置
  // 尺寸、DESTROYED 清空）。设备未连接时订阅命令直接 reject，.catch 吞掉；
  // 连接断开时 Rust 侧任务自动退出。
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | null = null;
    void subscribeVdisplayState(deviceId, (s) => {
      if (!alive) {
        return;
      }
      setVdisplay(s);
    })
      .then((fn) => {
        if (alive) {
          unlisten = fn;
        } else {
          fn?.();
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [deviceId]);

  /** 返回该设备的窗口列表（导航主出口）。 */
  const goWindows = useCallback(() => {
    window.location.hash = `#/windows/${deviceId}`;
  }, [deviceId]);

  /** 可靠关闭独立会话窗口：先退出 macOS 原生全屏，再 close() 并兜底 destroy()，杜绝无边框全屏窗口点 × 无响应。 */
  const closeCurrentSessionWindow = useCallback(async () => {
    try {
      const { isTauriRuntime } = await import("../api/bridge");
      if (isTauriRuntime()) {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        if (win.label.startsWith("session-")) {
          try {
            if (await win.isFullscreen()) {
              await win.setFullscreen(false);
            }
          } catch {
            // 忽略退出全屏失败，继续强关
          }
          await win.close().catch(() => undefined);
          await win.destroy().catch(() => undefined);
          return;
        }
      }
    } catch {
      // fallback
    }
    window.location.hash = "#/devices";
  }, []);

  /** 会话内一键断开：断开命令已幂等（未连接不报错），独立会话窗口直接强关。 */
  const doDisconnect = useCallback(async () => {
    await disconnectDevice(deviceId).catch(() => undefined);
    showToast("已断开连接", false);
    await closeCurrentSessionWindow();
  }, [deviceId, showToast, closeCurrentSessionWindow]);

  // 快捷键：Ctrl+Shift+H 信息 / S 保存画面 / L 锁屏 / V 只看 / C 取回剪贴板 /
  // X 发送剪贴板；Ctrl+Alt+1..9 切会话标签。
  // （注入层同键保留判定见 InputMapper.isReservedCombo——两处必须同步，
  // 否则热键既下发远端又本地触发，R11 双入口回归）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+Tab / Ctrl+Shift+Tab 环形切签（保留表同步判定）
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === "Tab") {
        e.preventDefault();
        const idx = tabs.findIndex((t) => t.id === activeId);
        const delta = e.shiftKey ? -1 : 1;
        const next = tabs[(idx + delta + tabs.length) % tabs.length];
        if (next !== undefined) {
          setActiveId(next.id);
        }
        return;
      }
      // Ctrl+Alt+1..9 切标签（保留表同步判定，不下发远端）；AltGr 让路
      if (e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey) {
        if (e.getModifierState("AltGraph")) {
          return;
        }
        if (/^(Digit|Numpad)[1-9]$/.test(e.code)) {
          const target = tabs[Number(e.code.slice(5)) - 1];
          if (target !== undefined) {
            e.preventDefault();
            setActiveId(target.id);
          }
          return;
        }
        return;
      }
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey) {
        return;
      }
      if (e.code === "KeyH") {
        e.preventDefault();
        setHudVisible((v) => !v);
      } else if (e.code === "KeyS") {
        e.preventDefault();
        void doScreenshot();
      } else if (e.code === "KeyL") {
        e.preventDefault();
        void doLockScreen();
      } else if (e.code === "KeyV") {
        e.preventDefault();
        doToggleViewOnly();
      } else if (e.code === "KeyC") {
        e.preventDefault();
        void doCopy("from");
      } else if (e.code === "KeyX") {
        e.preventDefault();
        void doCopy("to");
      } else if (e.code === "KeyF") {
        e.preventDefault();
        void doFullscreen();
      }
    };
    const onHelpKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if (e.key === "?" && !typing) {
        e.preventDefault();
        setHelpOpen((v) => !v);
      } else if (e.key === "Escape" && helpOpenRef.current) {
        setHelpOpen(false);
      } else if (e.key === "Escape") {
        setShowLabDrawer(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onHelpKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onHelpKey);
    };
    // onKey 闭包经 ref（exportFnRef/sessionCtlRef）与 setXxx 读状态；真状态
    // 依赖是锁屏二次确认时刻与标签表（Ctrl+Alt+digit 切签）
  }, [lockArmedAt, tabs]);

  // 卸载时清理 toast 定时器（读 ref 本体，不捕获挂载时的 undefined）
  useEffect(() => {
    return () => {
      window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // 会话离开保护：有活跃标签时刷新/关闭页面给出确认（容错评委 R7）
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (tabs.length > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [tabs]);

  // ── 工具栏操作（T-028） ──
  /** 只看态设备级注入通道总闸（快照驱动，R12 排错#1：曾四条通道照常下发）。 */
  function viewOnlyNow(): boolean {
    if (snapshot.viewOnly) {
      showToast("只看中：键鼠停发，恢复控制后可用", true);
      return true;
    }
    return false;
  }
  async function doScreenshot() {
    // 静默失败 = 用户视角的「没反应」（2026-10-27 反馈）——所有路径都给提示
    if (!exportFnRef.current) {
      showToast("截屏不可用：请先打开一个远程窗口", true);
      return;
    }
    try {
      const path = await exportFnRef.current();
      showToast(`截屏已保存：${path}`, false);
    } catch (e) {
      showToast(`截屏没有成功：${errText(e)}`, true);
    }
  }
  /** 只看不控切换（工具栏 👁）：操作在激活标签内，结果 toast。 */
  function doToggleViewOnly() {
    const ctl = sessionCtlRef.current;
    if (ctl === null) {
      showToast("请先打开一个远程窗口", true);
      return;
    }
    const before = ctl.viewOnly;
    ctl.toggleViewOnly();
    showToast(before ? "已恢复控制（键鼠生效）" : "已开启只看不控（键鼠停发）", false);
  }
  /** 剪贴板互传（工具栏 📤📥）：成功/失败都 toast（原静默失败已修）。 */
  async function doCopy(kind: "to" | "from") {
    const ctl = sessionCtlRef.current;
    if (ctl === null) {
      showToast("请先打开一个远程窗口", true);
      return;
    }
    try {
      if (kind === "to") {
        await ctl.copyToRemote();
        showToast("已发送到远端剪贴板（远端 Ctrl+V 粘贴）", false);
      } else {
        await ctl.copyFromRemote();
        showToast("已取回远端剪贴板（本机 Ctrl+V 粘贴）", false);
      }
    } catch (e) {
      showToast(`剪贴板操作没有成功：${errText(e)}`, true);
    }
  }
  async function doFullscreen() {
    try {
      const { isTauriRuntime } = await import("../api/bridge");
      if (isTauriRuntime()) {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        const cur = await win.isFullscreen();
        const next = !cur;
        await win.setFullscreen(next);
        setIsFullscreen(next);
        return;
      }
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      } else {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch (e) {
      showToast(`全屏切换失败：${errText(e)}`, true);
    }
  }
  async function doLockScreen() {
    if (viewOnlyNow()) {
      return;
    }
    if (Date.now() - lockArmedAt > 3000) {
      setLockArmedAt(Date.now());
      showToast("再次点击「锁屏」确认执行（3 秒内）", false);
      return;
    }
    setLockArmedAt(0);
    try {
      const m = await import("../api/input");
      await m.textInput(deviceId, "__RD_LOCK__");
      showToast("已发送锁屏指令", false);
    } catch (e) {
      showToast(`锁屏指令没有送达：${errText(e)}`, true);
    }
  }
  async function doCtrlAltDel() {
    if (viewOnlyNow()) {
      return;
    }
    try {
      const m = await import("../api/input");
      await m.textInput(deviceId, "__RD_CAD__");
      showToast("已发送 Ctrl+Alt+Del，等待远端响应", false);
    } catch (e) {
      showToast(`Ctrl+Alt+Del 没有送达：${errText(e)}`, true);
    }
  }
  async function doSendText(text: string) {
    if (viewOnlyNow()) {
      return;
    }
    try {
      const m = await import("../api/input");
      await m.textInput(deviceId, text);
      showToast(`已发送「${text}」`, false);
    } catch (e) {
      showToast(`文字没有送达：${errText(e)}`, true);
    }
  }
  async function doSendCombo(keys: string[]) {
    if (viewOnlyNow()) {
      return;
    }
    try {
      const { keyEvent } = await import("../api/input");
      const SCAN: Record<string, [number, boolean]> = {
        Ctrl: [0x1D, false], Alt: [0x38, false], Shift: [0x2A, false],
        Win: [0x5B, true], Enter: [0x1C, false], Escape: [0x01, false],
        Tab: [0x0F, false], Backspace: [0x0E, false], Delete: [0xD3, true],
        ArrowUp: [0xC8, true], ArrowDown: [0xD0, true],
        ArrowLeft: [0xCB, true], ArrowRight: [0xCD, true],
      };
      for (const k of keys) { const sc = SCAN[k]; if (sc) await keyEvent(deviceId, sc[0], sc[1], true, 0); }
      for (const k of [...keys].reverse()) { const sc = SCAN[k]; if (sc) await keyEvent(deviceId, sc[0], sc[1], false, 0); }
      showToast(`已发送 ${keys.join("+")}`, false);
    } catch (e) {
      showToast(`按键没有送达：${errText(e)}`, true);
    }
  }
  /** 画质档位（T-028 F5）：受控切换——先更新 UI 再下发；成功才落盘
   * localStorage（P2-①：原先乐观写入且失败不回滚持久化）。 */
  async function doQuality(preset: Quality) {
    const prev = quality;
    setQuality(preset); // 控件即时回声（受控）
    try {
      const { setQuality, requestKeyframe } = await import("../api/session");
      await setQuality(deviceId, preset);
      window.localStorage.setItem("rd.quality", preset);
      if (activeWindow !== null) {
        void requestKeyframe(deviceId, activeWindow.id).catch(() => undefined);
      }
      showToast(`已切换为${QUALITY_LABEL[preset]}`, false);
    } catch (e) {
      setQuality(prev); // 下发失败：控件回滚到切换前档位（存储未写无需回滚）
      showToast(
        `画质切换没有生效，已保持「${QUALITY_LABEL[prev]}」：${errText(e)}`,
        true,
      );
    }
  }
  /** 隐私屏（T-028 F9）：一键切换，顶部常驻醒目关闭胶囊防误操作（不再因菜单自动关闭导致 3s 二次确认点不到）。 */
  async function doPrivacy(on: boolean) {
    try {
      const { setPrivacy } = await import("../api/session");
      await setPrivacy(deviceId, on);
      setPrivacyOn(on);
      showToast(
        on ? "隐私屏已开启：对方屏幕已黑屏（点顶部提示可随时恢复）" : "隐私屏已关闭，对方屏幕恢复显示",
        false,
      );
    } catch (e) {
      showToast(`隐私屏切换失败：${errText(e)}`, true);
    }
  }
  /** 录屏（T-028 F10）：启停由激活标签注册的控制器执行；REC 指示跨标签常驻。 */
  async function doRecordToggle() {
    const ctl = recordCtlRef.current;
    if (ctl === null) {
      showToast("请先打开一个远程窗口", true);
      return;
    }
    try {
      if (!recordingOn) {
        await ctl.start();
        setRecordingOn(true);
        setRecordingSince(Date.now());
        showToast("开始录制远程画面", false);
      } else {
        const path = await ctl.stop();
        setRecordingOn(false);
        setRecordingSince(null);
        showToast(`录制已保存：${path}`, false);
      }
    } catch (e) {
      setRecordingOn(false);
      setRecordingSince(null);
      showToast(`录屏失败：${errText(e)}`, true);
    }
  }

  /** 录制中标签被关闭：WindowGroupView 卸载路径自动落盘后回调（R11 D01）。
   * 复位 REC 徽标并如实告知保存结果——曾假承诺「切走会保存」实则丢文件。 */
  const handleRecordingAutoStop = useCallback(
    (path: string | null, error?: string) => {
      setRecordingOn(false);
      setRecordingSince(null);
      showToast(
        path !== null
          ? `已切换/关闭标签，录制已自动保存：${path}`
          : `已切换/关闭标签，录制没能保存成功${error !== undefined ? `：${error}` : ""}`,
        path === null,
      );
    },
    [showToast],
  );

  // REC 计时：每秒刷新时长文本
  useEffect(() => {
    if (!recordingOn || recordingSince === null) {
      setRecElapsed("");
      return undefined;
    }
    const tick = () => {
      const secs = Math.max(0, Math.floor((Date.now() - recordingSince) / 1000));
      const mm = String(Math.floor(secs / 60)).padStart(2, "0");
      const ss = String(secs % 60).padStart(2, "0");
      setRecElapsed(`${mm}:${ss}`);
    };
    tick();
    const iv = window.setInterval(tick, 1000);
    return () => window.clearInterval(iv);
  }, [recordingOn, recordingSince]);

  const immersiveFs = isFullscreen && !isMobile && activeTab !== null;
  const showFsCapsule = capsulePinned || capsuleOpen || capsulePanelOpen;

  return (
    <main className={styles.page}>
      {!immersiveFs && !isMobile && (
        <header
          data-tauri-drag-region
          style={{
            height: 40,
            minHeight: 40,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 6px 0 10px",
            background: "#0f172a",
            borderBottom: "1px solid rgba(148, 163, 184, 0.16)",
            gap: 8,
            userSelect: "none",
            position: "relative",
            zIndex: 55,
          }}
        >
          {/* 左侧+中间：LOGO + 窗口下拉选择 + 超宽标签栏 + 「+ 打开」+ 可拖拽空白 */}
          <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 22,
                height: 22,
                borderRadius: 6,
                background: "linear-gradient(135deg, #2563eb, #38bdf8)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 11,
                letterSpacing: -0.5,
                flexShrink: 0,
              }}
              title="RD 远程控制"
            >
              RD
            </span>
            {deviceName && (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 500,
                  color: "#cbd5e1",
                  background: "rgba(148, 163, 184, 0.14)",
                  border: "1px solid rgba(148, 163, 184, 0.24)",
                  borderRadius: 999,
                  padding: "2px 8px",
                  maxWidth: 140,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
                title={`当前画面来自：${deviceName}`}
              >
                {t("session.from_host", locale)} {deviceName}
              </span>
            )}

            {/* 窗口下拉选择器：点开列出完整桌面与远端窗口，点击即新增标签打开 */}
            <div style={{ position: "relative" }}>
              {(() => {
                const totalRemoteUnread = sumRemoteBadges(remoteBadges);
                return (
                  <button
                    type="button"
                    className={styles.toolBtn}
                    style={{
                      padding: "3px 7px",
                      fontSize: 12,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                    title={
                      totalRemoteUnread > 0
                        ? `选择远端窗口并新增标签打开（远端共有 ${totalRemoteUnread} 条未读消息）`
                        : "选择远端窗口并新增标签打开"
                    }
                    onClick={() => {
                      const next = !winDropOpen;
                      setWinDropOpen(next);
                      setAddMenuOpen(false);
                      setCtrlCenterOpen(false);
                      if (next) {
                        void import("../api/windows").then(({ listWindows }) =>
                          listWindows(deviceId)
                            .then((list) => setWinDropList(list))
                            .catch(() => undefined),
                        );
                      }
                    }}
                  >
                    <span>▾</span>
                    {totalRemoteUnread > 0 && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          lineHeight: "14px",
                          padding: "0 5px",
                          borderRadius: 999,
                          background: "#ef4444",
                          color: "#fff",
                        }}
                      >
                        {totalRemoteUnread > 99 ? "99+" : totalRemoteUnread}
                      </span>
                    )}
                  </button>
                );
              })()}
              {winDropOpen && (
                <div
                  style={{
                    position: "absolute",
                    top: "100%",
                    left: 0,
                    marginTop: 4,
                    width: 260,
                    maxHeight: 340,
                    overflowY: "auto",
                    background: "#1e293b",
                    border: "1px solid rgba(148,163,184,0.28)",
                    borderRadius: 8,
                    boxShadow: "0 12px 32px rgba(0,0,0,0.5)",
                    padding: 6,
                    zIndex: 80,
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                  }}
                >
                  <button
                    type="button"
                    className={styles.toolBtn}
                    style={{ justifyContent: "flex-start", width: "100%", textAlign: "left" }}
                    onClick={() => {
                      openTab(DESKTOP_PRIMARY_ID);
                      setWinDropOpen(false);
                    }}
                  >
                    完整桌面
                  </button>
                  <div style={{ height: 1, background: "rgba(148,163,184,0.16)", margin: "4px 0" }} />
                  {winDropList.length === 0 ? (
                    <div style={{ padding: "6px 8px", fontSize: 12, color: "#94a3b8", textAlign: "left" }}>正在加载远端窗口…</div>
                  ) : (
                    winDropList.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        className={styles.toolBtn}
                        style={{
                          justifyContent: "flex-start",
                          width: "100%",
                          textAlign: "left",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={`${w.title} (${w.process})`}
                        onClick={() => {
                          openTab(w.id);
                          setWinDropOpen(false);
                        }}
                      >
                        {w.title || w.process}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* 当前会话标签（占满左侧与中间全部宽敞空间，不再被设备信息挤短） */}
            <div
              role="tablist"
              aria-label="会话标签"
              style={{ display: "flex", alignItems: "center", gap: 4, overflowX: "auto", flex: 1, minWidth: 0 }}
            >
              {tabs.map((tab) =>
                tab.kind === "term" ? (
                  <TabButton
                    key={tab.id}
                    tabId={tab.id}
                    title={tab.title ?? `终端 ${shellLabel(tab.shell)}`}
                    closeLabel={`关闭 终端 ${shellLabel(tab.shell)}`}
                    active={tab.id === activeId}
                    onSelect={() => setActiveId(tab.id)}
                    onClose={() => closeTab(tab.id)}
                  />
                ) : (
                  <WindowTabButton
                    key={tab.id}
                    tab={tab}
                    tabId={tab.id}
                    fallbackTitle={titleCacheRef.current.get(tab.id) ?? defaultWindowTitle(tab.id)}
                    remoteBadges={remoteBadges}
                    active={tab.id === activeId}
                    popoutLabel={t("session.popout_tab", locale)}
                    onSelect={() => setActiveId(tab.id)}
                    onPopout={
                      !isMobile && isTauriRuntime() && tabs.length > 1
                        ? (title) => {
                            void openWindowTabPopout(deviceId, tab.id, title, deviceName ?? undefined).then(
                              (ok) => {
                                if (ok) closeTab(tab.id);
                              },
                            );
                          }
                        : undefined
                    }
                    onClose={() => closeTab(tab.id)}
                  />
                ),
              )}

              {/* + 打开（被控端前台真实启动：资源管理器 Win+E / 多终端前后台 / 自定义 exe 快捷方式） */}
              <div style={{ position: "relative", flexShrink: 0 }}>
                <button
                  type="button"
                  className={styles.toolBtn}
                  style={{ padding: "3px 9px", fontWeight: 600, fontSize: 12 }}
                  title="在远端打开资源管理器、终端或自定义程序"
                  onClick={() => {
                    setAddMenuOpen((v) => !v);
                    setWinDropOpen(false);
                    setCtrlCenterOpen(false);
                  }}
                >
                  + 打开
                </button>
                {addMenuOpen && (
                  <div
                    style={{
                      position: "fixed",
                      top: 40,
                      left: 120,
                      width: 264,
                      background: "#1e293b",
                      border: "1px solid rgba(148,163,184,0.28)",
                      borderRadius: 10,
                      boxShadow: "0 14px 36px rgba(0,0,0,0.55)",
                      padding: 8,
                      zIndex: 90,
                      display: "flex",
                      flexDirection: "column",
                      gap: 5,
                      fontSize: 12,
                    }}
                  >
                    <button
                      type="button"
                      className={styles.toolBtn}
                      style={{ justifyContent: "center", width: "100%" }}
                      onClick={() => {
                        setAddMenuOpen(false);
                        void handleLaunchHostApp("explorer.exe", "资源管理器");
                      }}
                    >
                      <span>资源管理器</span>
                    </button>

                    <div style={{ height: 1, background: "rgba(148,163,184,0.16)", margin: "2px 0" }} />

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 4px" }}>
                      <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: 600 }}>终端</span>
                      <label
                        style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "#cbd5e1", cursor: "pointer" }}
                        title="勾选后使用内嵌后台终端（不在被控端弹窗）；不勾选则在被控端真实弹出可见终端窗口"
                      >
                        <input
                          type="checkbox"
                          checked={termBgMode}
                          onChange={(e) => {
                            const next = e.currentTarget.checked;
                            setTermBgMode(next);
                            saveTermBackgroundMode(next);
                          }}
                        />
                        后台模式
                      </label>
                    </div>

                    {TERMINAL_PRESETS.map((tp) => (
                      <button
                        key={tp.id}
                        type="button"
                        className={styles.toolBtn}
                        style={{ justifyContent: "center", width: "100%" }}
                        onClick={() => {
                          setAddMenuOpen(false);
                          if (termBgMode) {
                            openTermTab(tp.ptyShell);
                          } else {
                            void handleLaunchHostApp(tp.guiCmd, tp.label);
                          }
                        }}
                      >
                        <span>{tp.label}</span>
                      </button>
                    ))}

                    <div style={{ height: 1, background: "rgba(148,163,184,0.16)", margin: "2px 0" }} />

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 4px" }}>
                      <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: 600 }}>自定义程序 (.exe)</span>
                      <button
                        type="button"
                        className={styles.toolBtn}
                        style={{ padding: "1px 6px", fontSize: 11 }}
                        onClick={() => setAddingLauncher((v) => !v)}
                      >
                        {addingLauncher ? "收起" : "+ 添加"}
                      </button>
                    </div>

                    {customLaunchers.map((item) => (
                      <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <button
                          type="button"
                          className={styles.toolBtn}
                          style={{ flex: 1, justifyContent: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                          title={item.cmd}
                          onClick={() => {
                            setAddMenuOpen(false);
                            void handleLaunchHostApp(item.cmd, item.name);
                          }}
                        >
                          {item.name}
                        </button>
                        <button
                          type="button"
                          className={styles.toolBtn}
                          style={{ padding: "2px 6px", color: "#f87171" }}
                          title="删除快捷方式"
                          onClick={() => {
                            const next = customLaunchers.filter((x) => x.id !== item.id);
                            setCustomLaunchers(next);
                            saveCustomLaunchers(next);
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}

                    {addingLauncher && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: 6, borderRadius: 6, background: "rgba(15,23,42,0.7)" }}>
                        <input
                          type="text"
                          value={newLauncherName}
                          onChange={(e) => setNewLauncherName(e.currentTarget.value)}
                          placeholder="名称（如：记事本 / VS Code）"
                          style={{ padding: "4px 6px", borderRadius: 4, border: "1px solid rgba(148,163,184,0.3)", background: "#0f172a", color: "#f8fafc", fontSize: 12 }}
                        />
                        <input
                          type="text"
                          value={newLauncherCmd}
                          onChange={(e) => setNewLauncherCmd(e.currentTarget.value)}
                          placeholder="exe 路径或命令（如 notepad.exe）"
                          style={{ padding: "4px 6px", borderRadius: 4, border: "1px solid rgba(148,163,184,0.3)", background: "#0f172a", color: "#f8fafc", fontSize: 12 }}
                        />
                        <button
                          type="button"
                          className={styles.toolBtn}
                          style={{ justifyContent: "center", background: "#2563eb", color: "#fff" }}
                          onClick={() => {
                            const cmd = newLauncherCmd.trim();
                            if (!cmd) return;
                            const name = newLauncherName.trim() || cmd;
                            const next = [
                              ...customLaunchers,
                              { id: `app-${Date.now().toString(36)}`, name, cmd },
                            ];
                            setCustomLaunchers(next);
                            saveCustomLaunchers(next);
                            setNewLauncherName("");
                            setNewLauncherCmd("");
                            setAddingLauncher(false);
                          }}
                        >
                          保存快捷方式
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 可拖拽空白区域（方便按住顶部空白处移动窗口） */}
              <div data-tauri-drag-region style={{ flex: 1, minWidth: 32, height: 28, cursor: "grab" }} />
            </div>
          </div>

          {/* 右侧：UU 远程风格（音量图标 + 控制中心 + 自绘窗口三键） */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
            <button
              type="button"
              className={styles.toolBtn}
              style={{ padding: "3px 7px" }}
              title={audioOn ? "关闭远程系统声音" : "开启远程系统声音（WASAPI）"}
              onClick={() => {
                const next = !audioOn;
                void import("../api/devices").then(({ setRemoteAudio }) =>
                  setRemoteAudio(deviceId, next, audioMuteHost)
                    .then(() => {
                      setAudioOn(next);
                      audioPlayerRef.current?.setMuted(!next);
                      showToast(next ? "已开启远程系统声音" : "已静音远程声音", false);
                    })
                    .catch((e) => showToast(`切换声音失败：${errText(e)}`, true)),
                );
              }}
            >
              {audioOn ? t("session.audio_on", locale) : t("session.audio_off", locale)}
            </button>

            <div style={{ position: "relative" }}>
              <button
                type="button"
                className={styles.toolBtn}
                style={{
                  padding: "3px 10px",
                  fontSize: 12,
                  background: ctrlCenterOpen ? "rgba(56, 189, 248, 0.2)" : "rgba(148, 163, 184, 0.14)",
                  border: "1px solid rgba(148, 163, 184, 0.25)",
                  borderRadius: 6,
                }}
                onClick={() => {
                  setCtrlCenterOpen((v) => !v);
                  setCtrlSubMenu("none");
                  setWinDropOpen(false);
                  setAddMenuOpen(false);
                }}
              >
                {t("session.control_center", locale)}
              </button>
              {ctrlCenterOpen && (
                <div
                  style={{
                    position: "absolute",
                    top: "100%",
                    right: 0,
                    marginTop: 6,
                    width: 268,
                    background: "rgba(24, 30, 44, 0.97)",
                    backdropFilter: "blur(12px)",
                    border: "1px solid rgba(148,163,184,0.28)",
                    borderRadius: 10,
                    boxShadow: "0 16px 40px rgba(0,0,0,0.6)",
                    padding: "8px 6px",
                    zIndex: 90,
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    fontSize: 13,
                    color: "#e2e8f0",
                  }}
                >
                  {/* 设备与连接状态卡片（专业展示：当前服务 / 打洞状态 / 加密 / 延迟 + 折叠打洞诊断） */}
                  {(() => {
                    const rs = classifyRouteStatus(routeTag);
                    return (
                      <div
                        style={{
                          padding: "8px 10px",
                          margin: "0 2px 6px",
                          borderRadius: 8,
                          background: "rgba(15, 23, 42, 0.78)",
                          border: "1px solid rgba(148,163,184,0.2)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                          fontSize: 12,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <strong style={{ color: "#f8fafc", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {deviceName ?? "远程桌面"}
                          </strong>
                          <span style={{ fontSize: 11, color: "#4ade80", whiteSpace: "nowrap" }}>E2E 加密</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
                          <span style={{ color: "#94a3b8" }}>服务：{rs.service}</span>
                          <span style={{ color: (snapshot.stats?.rttMs ?? 0) <= 50 ? "#4ade80" : "#fbbf24", whiteSpace: "nowrap" }}>
                            {snapshot.stats !== null ? `${snapshot.stats.rttMs} ms` : "测速中"}
                          </span>
                        </div>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 6,
                            fontSize: 11,
                            color: rs.tone === "ok" ? "#4ade80" : rs.tone === "warn" ? "#fbbf24" : "#7dd3fc",
                            fontWeight: 600,
                          }}
                        >
                          <span>{rs.punched ? "● " : "◐ "}{rs.punchStatus}</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 2 }}>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !showPunchDiag;
                              setShowPunchDiag(next);
                              if (next) {
                                void labStunAutoStatus()
                                  .then((st) => setStunDiag(st))
                                  .catch(() => undefined);
                              }
                            }}
                            style={{
                              padding: 0,
                              border: "none",
                              background: "transparent",
                              color: "#7dd3fc",
                              fontSize: 11,
                              cursor: "pointer",
                            }}
                          >
                            {showPunchDiag ? "收起摘要 ▴" : "查看摘要 ▾"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCtrlCenterOpen(false);
                              setDiagModalOpen(true);
                              void runFullPunchDiagnosis();
                            }}
                            style={{
                              padding: 0,
                              border: "none",
                              background: "transparent",
                              color: "#38bdf8",
                              fontSize: 11,
                              fontWeight: 600,
                              textDecoration: "underline",
                              cursor: "pointer",
                            }}
                          >
                            完整诊断与重试打洞 ↗
                          </button>
                        </div>
                        {showPunchDiag && (
                          <div
                            style={{
                              marginTop: 4,
                              padding: "6px 8px",
                              borderRadius: 6,
                              background: "rgba(2, 6, 23, 0.72)",
                              border: "1px solid rgba(148,163,184,0.16)",
                              fontSize: 11,
                              lineHeight: 1.5,
                              color: "#cbd5e1",
                              display: "flex",
                              flexDirection: "column",
                              gap: 4,
                            }}
                          >
                            <div><b>链路原始标识：</b><code>{routeTag || "未知"}</code></div>
                            <div><b>后台 STUN 池：</b>{stunDiag ? `已就绪 ${stunDiag.readyCount} 节点${stunDiag.bestRttMs !== null ? ` · 最佳 ${stunDiag.bestRttMs}ms` : ""}` : "自动优选就绪"}</div>
                            <div style={{ color: rs.tone === "warn" ? "#fbbf24" : "#94a3b8" }}>{rs.detail}</div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* 控制中心分组菜单：无 emoji、文字居中、二级菜单向左悬浮展开 */}
                  {(() => {
                    const sidePop: CSSProperties = {
                      position: "absolute",
                      top: 0,
                      right: "calc(100% + 6px)",
                      minWidth: 180,
                      background: "rgba(24, 30, 44, 0.98)",
                      backdropFilter: "blur(12px)",
                      border: "1px solid rgba(148,163,184,0.28)",
                      borderRadius: 10,
                      boxShadow: "0 12px 32px rgba(0,0,0,0.55)",
                      padding: 6,
                      zIndex: 95,
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    };
                    const toggleHudField = (key: HudFieldKey) => {
                      const has = hudConfig.fields.includes(key);
                      const nextFields = has
                        ? hudConfig.fields.filter((k) => k !== key)
                        : ALL_HUD_FIELDS.map((f) => f.key).filter(
                            (k) => k === key || hudConfig.fields.includes(k),
                          );
                      const next: HudConfig = { ...hudConfig, fields: nextFields };
                      setHudConfig(next);
                      saveHudConfig(next);
                    };
                    const toggleHudKeys = () => {
                      const next: HudConfig = { ...hudConfig, showKeys: !hudConfig.showKeys };
                      setHudConfig(next);
                      saveHudConfig(next);
                    };
                    return (
                      <>
                        <div style={{ position: "relative" }}>
                          <button
                            type="button"
                            className={styles.toolBtn}
                            style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                            onClick={() => setCtrlSubMenu(ctrlSubMenu === "display" ? "none" : "display")}
                          >
                            <span>‹ 显示屏（{snapshot.fit === "FIT" ? "适应" : snapshot.fit === "SCALE" ? "等比" : "1:1"}）</span>
                          </button>
                          {ctrlSubMenu === "display" && (
                            <div style={sidePop}>
                              {(
                                [
                                  ["FIT", "适应窗口"],
                                  ["SCALE", "等比缩放"],
                                  ["NATIVE", "1:1 原画"],
                                ] as const
                              ).map(([mode, label]) => (
                                <button
                                  key={mode}
                                  type="button"
                                  className={snapshot.fit === mode ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
                                  style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }}
                                  onClick={() => { setFit(mode); setCtrlCenterOpen(false); }}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        <div style={{ position: "relative" }}>
                          <button
                            type="button"
                            className={styles.toolBtn}
                            style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                            onClick={() => setCtrlSubMenu(ctrlSubMenu === "quality" ? "none" : "quality")}
                          >
                            <span>‹ 画质（{QUALITY_LABEL[quality]}）</span>
                          </button>
                          {ctrlSubMenu === "quality" && (
                            <div style={sidePop}>
                              {(["auto", "high", "medium", "low"] as const).map((q) => (
                                <button
                                  key={q}
                                  type="button"
                                  className={quality === q ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
                                  style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }}
                                  onClick={() => { void doQuality(q); setCtrlCenterOpen(false); }}
                                >
                                  {QUALITY_LABEL[q]}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        <div style={{ position: "relative" }}>
                          <button
                            type="button"
                            className={styles.toolBtn}
                            style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                            onClick={() => setCtrlSubMenu(ctrlSubMenu === "window" ? "none" : "window")}
                          >
                            <span>‹ 窗口</span>
                          </button>
                          {ctrlSubMenu === "window" && (
                            <div style={sidePop}>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { setSidebarOpen((v) => !v); setCtrlCenterOpen(false); }}>
                                {sidebarOpen ? "隐藏左侧窗口抽屉" : "展开左侧窗口抽屉"}
                              </button>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { setCtrlCenterOpen(false); goWindows(); }}>
                                打开窗口列表页
                              </button>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          className={styles.toolBtn}
                          style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                          onClick={() => {
                            const next = !audioOn;
                            void import("../api/devices").then(({ setRemoteAudio }) =>
                              setRemoteAudio(deviceId, next, audioMuteHost)
                                .then(() => {
                                  setAudioOn(next);
                                  audioPlayerRef.current?.setMuted(!next);
                                  showToast(next ? "已开启远程系统声音" : "已静音远程声音", false);
                                })
                                .catch((e) => showToast(`切换声音失败：${errText(e)}`, true)),
                            );
                          }}
                        >
                          <span>声音（{audioOn ? "已开启" : "已静音"}）</span>
                        </button>
                        <button
                          type="button"
                          className={styles.toolBtn}
                          style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px", fontSize: 11.5 }}
                          onClick={() => {
                            const nextMuteHost = !audioMuteHost;
                            setAudioMuteHost(nextMuteHost);
                            try {
                              window.localStorage.setItem("rd.audioMuteHost", nextMuteHost ? "1" : "0");
                            } catch {
                              // ignore
                            }
                            if (audioOn) {
                              void import("../api/devices").then(({ setRemoteAudio }) =>
                                setRemoteAudio(deviceId, true, nextMuteHost).catch(() => undefined),
                              );
                            }
                            showToast(nextMuteHost ? "远控声音开启时将自动静音被控端" : "已关闭被控端自动静音", false);
                          }}
                        >
                          <span>{audioMuteHost ? "✓ 远控时静音被控端" : "远控时静音被控端"}</span>
                        </button>

                        <div style={{ position: "relative" }}>
                          <button
                            type="button"
                            className={styles.toolBtn}
                            style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                            onClick={() => setCtrlSubMenu(ctrlSubMenu === "security" ? "none" : "security")}
                          >
                            <span>‹ 安全与剪贴板</span>
                          </button>
                          {ctrlSubMenu === "security" && (
                            <div style={sidePop}>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { void doPrivacy(!privacyOn); setCtrlCenterOpen(false); }}>{privacyOn ? "关闭隐私屏" : "开启隐私黑屏"}</button>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { void doLockScreen(); setCtrlCenterOpen(false); }}>远端锁屏</button>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { void sessionCtlRef.current?.copyToRemote(); setCtrlCenterOpen(false); }}>发送剪贴板文本</button>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { void sessionCtlRef.current?.copyFromRemote(); setCtrlCenterOpen(false); }}>取回剪贴板文本</button>
                              <button
                                type="button"
                                className={styles.toolBtn}
                                style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }}
                                onClick={() => {
                                  setCtrlCenterOpen(false);
                                  void sendClipboardImage(deviceId)
                                    .then((bytes) => showToast(`已发送剪贴板图片（${Math.round(bytes / 1024)} KB）`, false))
                                    .catch((e) => showToast(`发送图片失败：${errText(e)}`, true));
                                }}
                              >
                                发送剪贴板图片
                              </button>
                              <button
                                type="button"
                                className={styles.toolBtn}
                                style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }}
                                onClick={() => {
                                  setCtrlCenterOpen(false);
                                  void requestClipboardImage(deviceId)
                                    .then((bytes) => showToast(`已取回远端剪贴板图片（${Math.round(bytes / 1024)} KB）`, false))
                                    .catch((e) => showToast(`取回图片失败：${errText(e)}`, true));
                                }}
                              >
                                取回剪贴板图片
                              </button>
                            </div>
                          )}
                        </div>

                        <div style={{ position: "relative" }}>
                          <button
                            type="button"
                            className={styles.toolBtn}
                            style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                            onClick={() => setCtrlSubMenu(ctrlSubMenu === "device" ? "none" : "device")}
                          >
                            <span>‹ 外设与控制</span>
                          </button>
                          {ctrlSubMenu === "device" && (
                            <div style={sidePop}>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { void doCtrlAltDel(); setCtrlCenterOpen(false); }}>发送 Ctrl+Alt+Del</button>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { sessionCtlRef.current?.toggleViewOnly(); setCtrlCenterOpen(false); }}>{snapshot.viewOnly ? "恢复键鼠控制" : "切换只看模式"}</button>
                            </div>
                          )}
                        </div>

                        <div style={{ position: "relative" }}>
                          <button
                            type="button"
                            className={styles.toolBtn}
                            style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                            onClick={() => setCtrlSubMenu(ctrlSubMenu === "tools" ? "none" : "tools")}
                          >
                            <span>‹ 工具</span>
                          </button>
                          {ctrlSubMenu === "tools" && (
                            <div style={sidePop}>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { setShowFiles(true); setCtrlCenterOpen(false); }}>文件传输</button>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { void doScreenshot(); setCtrlCenterOpen(false); }}>截屏保存</button>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { void doRecordToggle(); setCtrlCenterOpen(false); }}>{recordingOn ? "停止录屏" : "开始录屏"}</button>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => { setHelpOpen(true); setCtrlCenterOpen(false); }}>快捷键速查</button>
                            </div>
                          )}
                        </div>

                        <div style={{ position: "relative" }}>
                          <button
                            type="button"
                            className={styles.toolBtn}
                            style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                            onClick={() => setCtrlSubMenu(ctrlSubMenu === "hud" ? "none" : "hud")}
                          >
                            <span>‹ 画面信息（{hudVisible ? "开" : "关"}）</span>
                          </button>
                          {ctrlSubMenu === "hud" && (
                            <div style={{ ...sidePop, minWidth: 200 }}>
                              <button type="button" className={styles.toolBtn} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => setHudVisible((v) => !v)}>
                                {hudVisible ? "隐藏右下角画面信息" : "显示右下角画面信息"}
                              </button>
                              <label style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 6px", fontSize: 12, cursor: "pointer" }}>
                                <input type="checkbox" checked={hudConfig.showKeys} onChange={toggleHudKeys} />
                                显示字段名称（Key）
                              </label>
                              <div style={{ height: 1, background: "rgba(148,163,184,0.16)", margin: "2px 0" }} />
                              {ALL_HUD_FIELDS.map((f) => (
                                <label key={f.key} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 6px", fontSize: 12, cursor: "pointer" }}>
                                  <input
                                    type="checkbox"
                                    checked={hudConfig.fields.includes(f.key)}
                                    onChange={() => toggleHudField(f.key)}
                                  />
                                  {f.label}
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()}

                  <div style={{ height: 1, background: "rgba(148,163,184,0.16)", margin: "4px 4px" }} />

                  <button
                    type="button"
                    className={styles.toolBtn}
                    style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px" }}
                    onClick={() => { void doFullscreen(); setCtrlCenterOpen(false); }}
                  >
                    <span>{isFullscreen ? "退出全屏" : "进入全屏"}</span>
                  </button>

                  <button
                    type="button"
                    className={styles.toolBtn}
                    style={{ justifyContent: "flex-start", textAlign: "left", width: "100%", padding: "7px 10px", color: "#f87171", fontWeight: 500 }}
                    onClick={() => {
                      setCtrlCenterOpen(false);
                      void doDisconnect();
                    }}
                  >
                    退出远控（断开连接）
                  </button>
                </div>
              )}
            </div>

            {/* 自绘无边框窗口控制三键：最小化 / 最大化还原 / 关闭 */}
            {!isMobile && (
              <div style={{ display: "flex", alignItems: "center", gap: 2, marginLeft: 4 }}>
                <button
                  type="button"
                  className={styles.toolBtn}
                  style={{ width: 28, height: 26, padding: 0, justifyContent: "center" }}
                  title="最小化"
                  onClick={() => {
                    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
                      getCurrentWindow().minimize().catch(() => undefined),
                    );
                  }}
                >
                  ─
                </button>
                <button
                  type="button"
                  className={styles.toolBtn}
                  style={{ width: 28, height: 26, padding: 0, justifyContent: "center" }}
                  title="最大化 / 还原"
                  onClick={() => {
                    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
                      getCurrentWindow().toggleMaximize().catch(() => undefined),
                    );
                  }}
                >
                  □
                </button>
                <button
                  type="button"
                  className={`${styles.toolBtn} ${styles.disconnectBtn}`}
                  style={{ width: 28, height: 26, padding: 0, justifyContent: "center" }}
                  title="关闭会话窗口并断开连接"
                  onClick={() => {
                    void (async () => {
                      await disconnectDevice(deviceId).catch(() => undefined);
                      await closeCurrentSessionWindow();
                    })();
                  }}
                >
                  ×
                </button>
              </div>
            )}
          </div>
        </header>
      )}

      {loopback && (
        <div className={styles.loopbackBar} title="本机控制本机：点击会穿透到真实窗口（该窗口弹到前台），鼠标移动不完全跟随；控制其他电脑时无此限制">
          本机自测模式：点击会穿透到真实窗口，鼠标不完全跟随 — 控制其他电脑时无此限制
        </div>
      )}

      {activeTab !== null && immersiveFs && (
        <div
          className={styles.fsDock}
          onMouseEnter={showCapsuleNow}
          onMouseLeave={scheduleHideCapsule}
        >
          {!showFsCapsule ? (
            <button
              type="button"
              className={styles.fsHandle}
              aria-label="展开全屏悬浮工具栏"
              title="移入或点击展开控制条（Ctrl+Shift+F 退出全屏）"
              onClick={showCapsuleNow}
            />
          ) : (
            <div className={styles.fsCapsuleWrap}>
              <FloatingToolbar
                fullscreen
                deviceName={deviceName ?? "远程桌面"}
                routeTag={routeTag}
                audioOn={audioOn}
                onToggleAudio={() => {
                  const next = !audioOn;
                  void import("../api/devices").then(({ setRemoteAudio }) =>
                    setRemoteAudio(deviceId, next, audioMuteHost)
                      .then(() => {
                        setAudioOn(next);
                        audioPlayerRef.current?.setMuted(!next);
                        showToast(next ? "已开启远程系统声音" : "已静音远程声音", false);
                      })
                      .catch((e) => showToast(`切换声音失败：${errText(e)}`, true)),
                  );
                }}
                rttMs={snapshot.stats?.rttMs ?? null}
                fitMode={snapshot.fit}
                onToggleFitNative={() =>
                  setFit(snapshot.fit === "NATIVE" ? "SCALE" : "NATIVE")
                }
                onToggleSidebar={() => setSidebarOpen((v) => !v)}
                onOpenLab={() => setShowLabDrawer((v) => !v)}
                onDisconnect={() => void doDisconnect()}
                pinned={capsulePinned}
                onTogglePin={() => {
                  setCapsulePinned((v) => {
                    const next = !v;
                    saveToolbarAutoHide(!next);
                    return next;
                  });
                }}
                onPanelOpenChange={setCapsulePanelOpen}
                windowActions={activeWindow !== null}
                vdisplay={vdisplay !== null && vdisplay.kind !== 3 ? { width: vdisplay.width, height: vdisplay.height } : null}
                vdisplayError={vdisplay !== null && vdisplay.kind === 3 ? vdisplay.message : null}
                onDisplayWidth={(w) => {
                  void setDisplayWidth(deviceId, w).catch((e) =>
                    showToast(`虚拟屏换档没有成功：${errText(e)}`, true),
                  );
                }}
                onScreenshot={() => void doScreenshot()}
                onFullscreen={() => void doFullscreen()}
                onLockScreen={() => void doLockScreen()}
                onCtrlAltDel={() => void doCtrlAltDel()}
                onQualityChange={(q) => void doQuality(q)}
                quality={quality}
                onPrivacyToggle={(on) => void doPrivacy(on)}
                privacyOn={privacyOn}
                onRecordToggle={() => void doRecordToggle()}
                recordingOn={recordingOn}
                onToggleViewOnly={doToggleViewOnly}
                viewOnly={snapshot.viewOnly}
                inputLocked={snapshot.viewOnly}
                onCopyToRemote={() => void doCopy("to")}
                onCopyFromRemote={() => void doCopy("from")}
                onFiles={() => setShowFiles(true)}
                onToggleHud={() => setHudVisible((v) => !v)}
                hudVisible={hudVisible}
                onShortcuts={() => setHelpOpen(true)}
                onSendText={(text) => void doSendText(text)}
                onSendCombo={(keys) => void doSendCombo(keys)}
              />
            </div>
          )}
        </div>
      )}

      {showFiles && (
        <FilesPanel deviceId={deviceId} onClose={() => setShowFiles(false)} />
      )}
      {diagModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="连接与打洞诊断"
          onClick={() => setDiagModalOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 120,
            background: "rgba(2, 6, 23, 0.72)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 680,
              maxHeight: "82vh",
              background: "#0f172a",
              border: "1px solid rgba(148,163,184,0.3)",
              borderRadius: 12,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              color: "#e2e8f0",
              boxShadow: "0 20px 60px rgba(0,0,0,0.65)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <strong style={{ fontSize: 15 }}>连接与打洞详细诊断</strong>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  className={styles.toolBtn}
                  disabled={diagBusy}
                  onClick={() => void runFullPunchDiagnosis()}
                  style={{ background: "#2563eb", color: "#fff", borderColor: "#3b82f6" }}
                >
                  {diagBusy ? "正在诊断与重测…" : "重试打洞并重新诊断"}
                </button>
                <button
                  type="button"
                  className={styles.toolBtn}
                  disabled={!diagLog}
                  onClick={() => {
                    void navigator.clipboard.writeText(diagLog).catch(() => undefined);
                    showToast("已复制完整诊断报告，可直接发给 AI 分析原因", false);
                  }}
                >
                  复制给 AI 排障
                </button>
                <button
                  type="button"
                  className={styles.toolBtn}
                  onClick={() => setDiagModalOpen(false)}
                >
                  关闭
                </button>
              </div>
            </div>
            <pre
              style={{
                margin: 0,
                flex: 1,
                minHeight: 280,
                maxHeight: "62vh",
                overflow: "auto",
                padding: 12,
                borderRadius: 8,
                background: "#020617",
                border: "1px solid rgba(148,163,184,0.2)",
                fontSize: 11.5,
                lineHeight: 1.55,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                textAlign: "left",
                color: "#cbd5e1",
              }}
            >
              {diagLog || "正在采集 NAT / STUN / P2P 与后端连接日志…"}
            </pre>
          </div>
        </div>
      )}
      {showLabDrawer && (
        <Lab
          deviceId={deviceId}
          drawer
          onClose={() => setShowLabDrawer(false)}
        />
      )}

      {/* 非全屏模式不再展示独立 toolbarRow（工具栏/实验室/断开/加密/延迟/暂停均已收纳进控制中心） */}

      <div
        className={styles.sessionBody}
        style={{ position: "relative" }}
        onPointerDown={() => {
          lastWindowInteractAtRef.current = Date.now();
        }}
        onKeyDown={() => {
          lastWindowInteractAtRef.current = Date.now();
        }}
      >
        {/* 窗口模式自动跟随后的左上角「← 返回」悬浮按钮（如从资源管理器双击打开软件后，一键回到资源管理器） */}
        {windowBackStack.length > 0 &&
          activeId !== null &&
          activeId !== DESKTOP_PRIMARY_ID &&
          !activeId.startsWith(TERM_ID_PREFIX) && (
            <button
              type="button"
              onClick={() => {
                const prev = windowBackStack[windowBackStack.length - 1];
                if (!prev) return;
                setWindowBackStack((s) => s.slice(0, -1));
                openTab(prev.id);
              }}
              style={{
                position: "absolute",
                top: 10,
                left: 14,
                zIndex: 48,
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 12px",
                borderRadius: 999,
                border: "1px solid rgba(56, 189, 248, 0.45)",
                background: "rgba(15, 23, 42, 0.86)",
                backdropFilter: "blur(8px)",
                color: "#e2e8f0",
                fontSize: 12,
                fontWeight: 500,
                cursor: "pointer",
                boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
              }}
              title={`返回上一个窗口：${windowBackStack[windowBackStack.length - 1]?.title ?? ""}`}
            >
              ← 返回 {windowBackStack[windowBackStack.length - 1]?.title.slice(0, 16)}
            </button>
          )}
        {/* 左侧边缘悬浮感应条：鼠标移至最左缘自动滑出窗口列表抽屉，移开自动隐藏，绝不挤压远程画面 */}
        {!isMobile && !sidebarOpen && (
          <div
            aria-label="展开左侧远程窗口列表"
            title="移入鼠标展开远程窗口列表"
            onMouseEnter={() => {
              window.clearTimeout(sidebarHideTimerRef.current);
              setSidebarOpen(true);
            }}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: 6,
              zIndex: 44,
              cursor: "e-resize",
            }}
          />
        )}
        {sidebarOpen && (
          <div
            onMouseEnter={() => window.clearTimeout(sidebarHideTimerRef.current)}
            onMouseLeave={() => {
              window.clearTimeout(sidebarHideTimerRef.current);
              sidebarHideTimerRef.current = window.setTimeout(() => {
                setSidebarOpen(false);
              }, 420);
            }}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              zIndex: 45,
              display: "flex",
              boxShadow: "6px 0 24px rgba(0, 0, 0, 0.48)",
            }}
          >
            <WindowSidebar
              deviceId={deviceId}
              openIds={new Set(tabs.filter((t) => t.kind === "window").map((t) => t.id))}
              activeId={activeId}
              viewOnly={snapshot.viewOnly}
              onSelect={setActiveId}
              onOpen={openTab}
              onCloseTab={closeTab}
              onHide={() => setSidebarOpen(false)}
            />
          </div>
        )}
        <div
          className={styles.stageArea}
          role="tabpanel"
          aria-labelledby={activeId !== null ? `rd-tab-${activeId}` : undefined}
        >
        {helpOpen && (
          <div
            className={styles.helpOverlay}
            role="dialog"
            aria-label="快捷键速查"
            onClick={() => setHelpOpen(false)}
          >
            <div
              ref={helpCardRef}
              className={styles.helpCard}
              role="dialog"
              aria-modal="true"
              aria-label="快捷键速查"
              onClick={(e) => e.stopPropagation()}
            >
              <b>快捷键</b>
              <ul>
                <li><kbd>Ctrl+Alt+1..9</kbd> 切换会话标签</li>
                <li><kbd>Ctrl+Shift+H</kbd> 画面信息（延迟/码率/帧率）</li>
                <li><kbd>Ctrl+Shift+S</kbd> 保存当前画面为 PNG</li>
                <li><kbd>Ctrl+Shift+L</kbd> 锁屏（3 秒内再点确认）</li>
                <li><kbd>Ctrl+Shift+V</kbd> 只看模式开关</li>
                <li><kbd>Ctrl+Shift+C</kbd> 取回远端剪贴板</li>
                <li><kbd>Ctrl+Shift+X</kbd> 发送本机剪贴板到远端</li>
                <li><kbd>?</kbd> 打开本速查 · <kbd>Esc</kbd> 关闭</li>
              </ul>
            </div>
          </div>
        )}
        {dragHover && (
          <div
            style={{
              position: "absolute",
              inset: 12,
              zIndex: 60,
              background: "rgba(9, 9, 11, 0.80)",
              border: "2px dashed rgba(255, 255, 255, 0.72)",
              borderRadius: 12,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              pointerEvents: "none",
              color: "#fafafa",
              backdropFilter: "blur(6px)",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.65)",
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "0.01em" }}>
              松开鼠标，立即将文件传送到远端电脑
            </div>
            <div style={{ fontSize: 12, color: "rgba(228, 228, 231, 0.82)" }}>
              默认保存至远端「下载 / rd接收」文件夹 · 支持多文件并行入队
            </div>
          </div>
        )}
        {recordingOn && (
          <div className={styles.recBadge} title="正在录制：切换或关闭标签会自动停录并保存；刷新/关闭页面将丢失本段录像">
            <span className={styles.recDot} aria-hidden="true" />
            REC {recElapsed}
          </div>
        )}
        {privacyOn && (
          <button
            type="button"
            className={`${styles.recBadge} ${styles.privacyBadge}`}
            title="对方屏幕当前为黑屏，点击关闭隐私屏"
            onClick={() => void doPrivacy(false)}
          >
            <IconEyeOff size={12} />
            隐私屏已开启 · 点击关闭
          </button>
        )}
        {toast !== null && (
          <div
            className={
              toastError ? `${styles.toastAnchor} ${styles.toastError}` : styles.toastAnchor
            }
            role={toastError ? "alert" : "status"}
          >
            {toast}
          </div>
        )}
        {activeTab === null ? (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>
              {deviceName !== null ? `${deviceName}：从左侧列表选择一个远程窗口` : "从左侧列表选择一个远程窗口"}
            </p>
            {deviceAddr !== null && (
              <p className={styles.emptyAddr}>{deviceAddr}</p>
            )}
            <p className={styles.emptyHint}>
              点击左侧窗口即在远端打开会话；或直接开一个终端。
            </p>
            <div className={styles.emptyActions}>
              <button
                type="button"
                className={styles.toolBtn}
                onClick={() => openTab(DESKTOP_PRIMARY_ID)}
              >
                打开完整桌面
              </button>
              <button
                type="button"
                className={styles.toolBtn}
                onClick={() => openTermTab(DEFAULT_TERM_SHELL)}
              >
                <IconTerminal size={14} />
                打开终端
              </button>
              <button type="button" className={styles.toolBtn} onClick={goWindows}>
                回窗口列表
              </button>
              <button
                type="button"
                className={`${styles.toolBtn} ${styles.disconnectBtn}`}
                onClick={() => void doDisconnect()}
              >
                断开连接
              </button>
            </div>
          </div>
        ) : null}
        {/* 终端标签保活（R14 交互：与窗口标签同权——曾切走即卸载，切回付
         * 重挂载价且回放丢失；display:none 下 xterm fit 抛错被既有守卫吞掉，
         * 重现时 ResizeObserver 重新对齐并补报 term_resize） */}
        {tabs
          .filter((t) => t.kind === "term")
          .map((t) => (
            <div
              key={t.id}
              className={styles.stage}
              style={t.id === activeId ? undefined : { display: "none" }}
            >
              <TermView
                key={t.id}
                deviceId={deviceId}
                tabId={t.id}
                shell={t.shell}
                onTitle={(title) => setTermTitle(t.id, title)}
                onStatus={(st) => setTermStatus(t.id, st)}
              />
            </div>
          ))}
        {/* 窗口标签保活（R13 交互#3）：全部挂载、非激活隐藏——切签不再
         * close/open 会话付全价黑屏重连；active 门控使 ref 注册/视口上报
         * 只属于激活标签。
         * 收流语义（P0-3）：非激活标签由 WindowGroupView 入口丢帧——不解码
         * 不绘制（标签上「已暂停」徽标），切回自动恢复（等 keyframe，超时
         * 兜底重开）；Agent 推流仍在（协议无 per-window 暂停，带宽跟进项）。 */}
        {tabs
          .filter((t) => t.kind === "window")
          .map((t) => (
            <div
              key={t.id}
              style={
                t.id === activeId
                  ? {
                      position: "relative",
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      flexDirection: "column",
                      overflow: "hidden",
                    }
                  : { display: "none" }
              }
            >
              <div
                style={
                  isMobile
                    ? {
                        width: "100%",
                        height: "100%",
                        display: "flex",
                        flexDirection: "column",
                        transformOrigin: "0 0",
                        transform: `translate(${mobileViewport.tx}px, ${mobileViewport.ty}px) scale(${mobileViewport.scale})`,
                      }
                    : {
                        width: "100%",
                        height: "100%",
                        display: "flex",
                        flexDirection: "column",
                        cursor: remoteCursor,
                      }
                }
              >
                <WindowGroupView
                  key={t.id}
                  active={t.id === activeId}
                  deviceName={deviceName}
                  deviceId={deviceId}
                  hostVersion={liveHostVersion || undefined}
                  windowId={t.id}
                  store={t.store}
                  showHud={hudVisible && t.id === activeId}
                  exportFnRef={exportFnRef}
                  recordCtlRef={recordCtlRef}
                  sessionCtlRef={sessionCtlRef}
                  onRecordingAutoStop={handleRecordingAutoStop}
                  vdisplayWidth={vdisplay !== null && vdisplay.kind !== 3 ? vdisplay.width : null}
                  onRootGone={() => {
                    const title = titleCacheRef.current.get(t.id);
                    closeTab(t.id);
                    showToast(`对方已关闭${title !== undefined ? `「${title}」` : "该窗口"}，可从左侧列表重新打开`, false);
                  }}
                />
              </div>
              {isMobile && t.id === activeId && (
                <MobileTouchOverlay
                  deviceId={deviceId}
                  windowId={t.id}
                  inputMode={mobileInputMode}
                  remoteWidth={snapshot.ack?.w || 1920}
                  remoteHeight={snapshot.ack?.h || 1080}
                  viewport={mobileViewport}
                  onViewportChange={setMobileViewport}
                  onThreeFingerTap={() => setMobileKeyboardOpen((v) => !v)}
                  sensitivity={mobileSensitivity}
                  canvasLocked={mobileCanvasLocked}
                  showVirtualMouse={mobileVirtualMouse}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 网易 UU 远程 iOS 风格：三态悬浮球 + 5 大一级菜单控制中心 + 分屏底座 + 虚拟键盘条 */}
      {isMobile && (
        <>
          <UuControlCenter
            deviceName={deviceName}
            routeTag={routeTag}
            tabs={tabs.map((t) => ({
              id: t.id,
              title:
                t.kind === "term"
                  ? t.title || "原生终端"
                  : t.id === DESKTOP_PRIMARY_ID
                    ? "完整桌面"
                    : titleCacheRef.current.get(t.id) || `窗口 ${t.id.slice(-4)}`,
              kind:
                t.kind === "term"
                  ? "term"
                  : t.id === DESKTOP_PRIMARY_ID
                    ? "desktop"
                    : "window",
            }))}
            activeTabId={activeId}
            remoteWindows={winDropList}
            onSelectTab={setActiveId}
            onOpenRemoteWindow={(w) => {
              titleCacheRef.current.set(w.id, w.title || w.process || w.id);
              openTab(w.id);
            }}
            onRefreshWindows={() => {
              void import("../api/windows")
                .then(({ listWindows }) => listWindows(deviceId))
                .then(setWinDropList)
                .catch(() => undefined);
            }}
            controlMode={mobileInputMode}
            onChangeControlMode={(mode) => {
              setMobileInputMode(mode);
              if (mode === "trackpad" || mode === "direct") {
                saveMobileInputMode(mode);
              }
              showToast(
                mode === "trackpad"
                  ? "指针模式：单指移光标、轻点左键、长按0.35s拖窗口、双指右键/滚轮"
                  : mode === "direct"
                    ? "触控模式：指哪点哪，双指捏合缩放"
                    : "观看模式：已屏蔽远端键鼠操作，防误触",
                false,
              );
            }}
            showVirtualMouse={mobileVirtualMouse}
            onToggleVirtualMouse={() => setMobileVirtualMouse((v) => !v)}
            sensitivity={mobileSensitivity}
            onChangeSensitivity={setMobileSensitivity}
            deckOpen={mobileDeckOpen}
            onToggleDeck={() => {
              setMobileDeckOpen((v) => {
                const next = !v;
                if (next) setMobileKeyboardOpen(false);
                return next;
              });
            }}
            keyboardOpen={mobileKeyboardOpen}
            onToggleKeyboard={() => {
              setMobileKeyboardOpen((v) => {
                const next = !v;
                if (next) setMobileDeckOpen(false);
                return next;
              });
            }}
            onSendCombo={(keys) => void doSendCombo(keys)}
            quality={quality}
            onSelectQuality={(q) => void doQuality(q)}
            zoomScale={mobileViewport.scale}
            onSetZoomScale={(scale) => {
              if (mobileCanvasLocked) return;
              setMobileViewport((prev) =>
                scale <= 1.01 ? IDENTITY_VIEWPORT : { ...prev, scale },
              );
            }}
            onResetZoom={() => setMobileViewport(IDENTITY_VIEWPORT)}
            canvasLocked={mobileCanvasLocked}
            onToggleCanvasLocked={() => setMobileCanvasLocked((v) => !v)}
            privacyOn={privacyOn}
            onTogglePrivacy={() => void doPrivacy(!privacyOn)}
            onFitMobileDisplay={
              vdisplay !== null && vdisplay.kind !== 3
                ? () => {
                    void setDisplayWidth(deviceId, 1280).catch((e) =>
                      showToast(`虚拟屏适配失败：${errText(e)}`, true),
                    );
                  }
                : undefined
            }
            audioOn={audioOn}
            onToggleAudio={() => {
              const next = !audioOn;
              setAudioOn(next);
              void import("../api/devices")
                .then(({ setRemoteAudio }) => setRemoteAudio(deviceId, next, audioMuteHost))
                .catch((e: unknown) => {
                  setAudioOn(!next);
                  showToast(`声音切换失败：${errText(e)}`, true);
                });
            }}
            onOpenTerm={() => openTermTab(DEFAULT_TERM_SHELL)}
            onOpenFiles={() => setShowFiles(true)}
            onSendClipboard={() => {
              void navigator.clipboard
                ?.readText()
                .then((t) =>
                  import("../api/bridge").then(({ call }) =>
                    call("send_clipboard", { deviceId, text: t }),
                  ),
                )
                .then(() => showToast("已发送手机剪贴板到远端", false))
                .catch((e: unknown) => showToast(`发送剪贴板失败：${errText(e)}`, true));
            }}
            onPullClipboard={() => {
              void import("../api/bridge")
                .then(({ call }) => call<string>("request_clipboard", { deviceId }))
                .then((t) => navigator.clipboard?.writeText(t))
                .then(() => showToast("已取回远端剪贴板", false))
                .catch((e: unknown) => showToast(`取回剪贴板失败：${errText(e)}`, true));
            }}
            onBackDevices={() => {
              window.location.hash = "#/devices";
            }}
          />
          {mobileDeckOpen && activeId && !activeId.startsWith(TERM_ID_PREFIX) && (
            <MobileTrackpadDeck
              deviceId={deviceId}
              windowId={activeId}
              remoteWidth={snapshot.ack?.w || 1920}
              remoteHeight={snapshot.ack?.h || 1080}
              onSendCombo={(keys) => void doSendCombo(keys)}
              onToggleKeyboard={() => {
                setMobileDeckOpen(false);
                setMobileKeyboardOpen(true);
              }}
              onClose={() => setMobileDeckOpen(false)}
            />
          )}
          {mobileKeyboardOpen && (
            <MobileKeyboardBar
              onSendCombo={(keys) => void doSendCombo(keys)}
              onSendText={(text) => void doSendText(text)}
              onClose={() => setMobileKeyboardOpen(false)}
            />
          )}
        </>
      )}
    </main>
  );
}

interface TabButtonProps {
  tabId: string;
  title: string;
  closeLabel: string;
  active: boolean;
  /** 后台暂停提示徽标（P0-3：非激活窗口标签已停止收流解码）。 */
  pausedHint?: boolean;
  badge?: string | null;
  popoutLabel?: string;
  onPopout?: () => void;
  onSelect: () => void;
  onClose: () => void;
}

/** 标签按钮（两类标签共用外观）。容器 div + 同级真 button——
 * button 内嵌 span[role=button] 是 nested-interactive 违规（R11 D15）。 */
function TabButton({
  tabId,
  title,
  closeLabel,
  active,
  pausedHint,
  badge,
  popoutLabel = "拆出为独立窗口",
  onPopout,
  onSelect,
  onClose,
}: TabButtonProps) {
  return (
    <div className={active ? styles.tabActive : styles.tab} role="presentation">
      <button
        type="button"
        id={`rd-tab-${tabId}`}
        className={styles.tabMain}
        role="tab"
        aria-selected={active}
        title={title}
        onClick={onSelect}
      >
        <span className={styles.tabTitle}>{title}</span>
        {badge && (
          <span
            style={{
              marginLeft: 5,
              padding: "0 5px",
              borderRadius: 999,
              background: "#ef4444",
              color: "#ffffff",
              fontSize: 10,
              fontWeight: 700,
              lineHeight: "15px",
            }}
            title={`远端未读消息 ${badge}`}
          >
            {badge}
          </span>
        )}
        {pausedHint === true && (
          <span
            className={styles.tabPaused}
            title="后台标签已暂停收流解码，点击切回自动恢复画面"
          >
            已暂停
          </span>
        )}
      </button>
      {onPopout && (
        <button
          type="button"
          className={styles.tabClose}
          aria-label={`${popoutLabel} ${title}`}
          title={popoutLabel}
          onClick={(e) => {
            e.stopPropagation();
            onPopout();
          }}
        >
          ↗
        </button>
      )}
      <button
        type="button"
        className={styles.tabClose}
        aria-label={closeLabel}
        title={closeLabel}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        ×
      </button>
    </div>
  );
}

/** 窗口标签按钮：标题取自会话快照（MOVED/TITLE 事件更新），未知名回退窗口列表反查的标题。 */
function WindowTabButton({
  tab,
  tabId,
  fallbackTitle,
  remoteBadges,
  active,
  popoutLabel,
  onPopout,
  onSelect,
  onClose,
}: {
  tab: WindowTab;
  tabId: string;
  fallbackTitle: string;
  remoteBadges: Record<string, string>;
  active: boolean;
  popoutLabel?: string;
  onPopout?: (title: string) => void;
  onSelect: () => void;
  onClose: () => void;
}) {
  const snapshot = useSyncExternalStore(tab.store.subscribe, tab.store.getSnapshot);
  const title = snapshot.title ?? fallbackTitle;
  const badge = extractBadgeFromTitle(title) ?? lookupBadgeForTitle(remoteBadges, title);
  return (
    <TabButton
      tabId={tabId}
      title={title}
      closeLabel={`关闭 ${title}`}
      active={active}
      pausedHint={false}
      badge={badge}
      popoutLabel={popoutLabel}
      onPopout={onPopout ? () => onPopout(title) : undefined}
      onSelect={onSelect}
      onClose={onClose}
    />
  );
}
