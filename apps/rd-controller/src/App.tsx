/**
 * rd-controller 前端入口（T-005）。
 *
 * hash 路由：#/spike（M0 视频链路 spike，调试用：已从导航下架，直达路由保留）/
 * #/devices / #/windows/:id / #/session/:id。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { getLastDeviceId, initializeDecodeCaps } from "./api/devices";
import { spikeConnect } from "./api/spike";
import { Hud } from "./hud/Hud";
import { Devices } from "./pages/Devices";
import { Waystation } from "./pages/Waystation";
import { AppleScreen } from "./pages/AppleScreen";
import { Lab } from "./pages/Lab";
import { Sandbox } from "./pages/Sandbox";
import { Tunnels } from "./pages/Tunnels";
import { Session } from "./pages/Session";
import { Windows } from "./pages/Windows";
import { Settings } from "./pages/Settings";
import { DeviceTool } from "./pages/DeviceTool";
import { QuickLauncher } from "./pages/QuickLauncher";
import { deepLinkToHash, parseRdDeepLink } from "./api/deepLink";
import type { DecodeStats } from "./video/decoder";
import { H264Decoder } from "./video/decoder";
import { VideoCanvas } from "./video/VideoCanvas";
import { IconGear } from "./ui/Icon";
import { t, useLocale } from "./i18n";
import { MacPermissionBanner } from "./ui/MacPermissionBanner";
import { UpdateBanner } from "./ui/UpdateBanner";
import { loadAdvancedMode, loadAdvancedModeError, saveAdvancedMode, subscribeAdvancedMode } from "./ui/advancedMode";
import { loadWaystationEnabled, subscribeWaystationEnabled } from "./api/waystation";
import { call, isTauriRuntime } from "./api/bridge";
import { loadMainCloseAction, saveMainCloseAction } from "./ui/sessionPrefs";
import { useIsMobile } from "./mobile/viewport";
import { UuDevicesHome } from "./mobile/uu/UuDevicesHome";
import { IconDesktop, IconLinkAssist, IconSettings } from "./mobile/uu/UuIcons";
import uuStyles from "./mobile/uu/UuMobile.module.css";
import styles from "./App.module.css";

type Route =
  | { page: "spike" }
  | { page: "devices" }
  | { page: "waystation" }
  | { page: "apple" }
  | { page: "lab"; deviceId: string | null }
  | { page: "sandbox" }
  | { page: "tunnels"; deviceId?: string }
  | { page: "launcher"; deviceId?: string }
  | { page: "files"; deviceId?: string }
  | { page: "tool"; kind: "terminal" | "wake"; deviceId?: string }
  | { page: "windows"; deviceId: string }
  | { page: "session"; deviceId: string }
  | { page: "settings" };

function decodeSeg(seg: string | undefined): string | undefined {
  if (!seg) return undefined;
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function parseRoute(hash: string): Route {
  const parts = hash
    .replace(/^#/, "")
    .split("/")
    // 路由段剥离查询串（如 #/session/:id?open=<windowId>），查询参数由页面自取
    .map((s) => s.split("?")[0] ?? "")
    .filter((s) => s.length > 0);
  switch (parts[0]) {
    case "spike":
      return { page: "spike" };
    case "waystation":
      return { page: "waystation" };
    case "apple-screen":
      return { page: "apple" };
    case "lab":
      return { page: "lab", deviceId: parts[1] ?? null };
    case "sandbox":
      return { page: "sandbox" };
    case "tunnels":
      return { page: "tunnels", deviceId: decodeSeg(parts[1]) };
    case "files":
      return { page: "files", deviceId: decodeSeg(parts[1]) };
    case "tools":
      if (parts[1] === "launcher") return { page: "launcher", deviceId: decodeSeg(parts[2]) };
      if (parts[1] === "terminal" || parts[1] === "wake") {
        return { page: "tool", kind: parts[1], deviceId: decodeSeg(parts[2]) };
      }
      break;
    case "settings":
      return { page: "settings" };
    case "windows":
      if (parts[1]) return { page: "windows", deviceId: parts[1] };
      break;
    case "session":
      if (parts[1]) return { page: "session", deviceId: parts[1] };
      break;
    default:
      break;
  }
  return { page: "devices" };
}

const DEFAULT_SPIKE_ADDR = "127.0.0.1:21118";
const EMPTY_STATS: DecodeStats = { fps: 0, decodeMs: 0, width: 0, height: 0 };
/** pts 差刷新周期。 */
const PTS_DRIFT_POLL_MS = 500;

type SpikeStatus = "idle" | "connecting" | "connected" | "error";

/** /spike：地址输入 + 连接 + VideoCanvas + Hud。 */
function SpikePage() {
  const decoderRef = useRef<H264Decoder | null>(null);
  const [stats, setStats] = useState<DecodeStats>(EMPTY_STATS);
  const [addr, setAddr] = useState(DEFAULT_SPIKE_ADDR);
  const [status, setStatus] = useState<SpikeStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [ptsDriftUs, setPtsDriftUs] = useState<number | null>(null);

  // 定时取最近帧头部，估算 pts 与本地时钟差（两端未同步，仅参考）
  useEffect(() => {
    const timer = setInterval(() => {
      const header = decoderRef.current?.lastHeader();
      setPtsDriftUs(header ? Date.now() * 1000 - Number(header.ptsUs) : null);
    }, PTS_DRIFT_POLL_MS);
    return () => clearInterval(timer);
  }, []);

  const onStats = useCallback((s: DecodeStats) => setStats(s), []);

  const connect = useCallback(() => {
    setStatus("connecting");
    setError(null);
    spikeConnect(addr, (frame) => decoderRef.current?.push(frame))
      .then(() => {
        setStatus("connected");
      })
      .catch((e: unknown) => {
        setStatus("error");
        setError(e instanceof Error ? e.message : String(e));
      });
  }, [addr]);

  return (
    <main className={styles.spike}>
      <form
        className={styles.connectBar}
        onSubmit={(e) => {
          e.preventDefault();
          connect();
        }}
      >
        <input
          className={styles.addrInput}
          value={addr}
          onChange={(e) => setAddr(e.currentTarget.value)}
          placeholder="agent addr (ip:port)"
          spellCheck={false}
        />
        <button
          className={styles.connectBtn}
          type="submit"
          disabled={status === "connecting" || addr.trim().length === 0}
        >
          {status === "connecting" ? "connecting..." : "connect"}
        </button>
        <span className={styles.statusText} data-status={status}>
          {status}
        </span>
      </form>
      {error !== null && <p className={styles.error}>{error}</p>}
      <div className={styles.stage}>
        <VideoCanvas decoderRef={decoderRef} onStats={onStats} />
      </div>
      <Hud stats={stats} ptsDriftUs={ptsDriftUs} />
    </main>
  );
}

export default function App() {
  const [route, setRoute] = useState<Route>(() =>
    parseRoute(window.location.hash),
  );

  useEffect(() => {
    const onHashChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onHashChange);
    // 支持外部深度链接（?link=rd://... 或 ?link=vnc://...）直达对应设备或 Apple 原生屏幕共享
    try {
      const linkParam = new URLSearchParams(window.location.search).get("link");
      if (linkParam) {
        const parsed = parseRdDeepLink(linkParam);
        if (parsed) {
          const targetHash = deepLinkToHash(parsed);
          if (window.location.hash !== targetHash) {
            window.location.hash = targetHash;
          }
        }
      }
    } catch {
      // ignore
    }
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // T-019 接线：启动时探测 WebCodecs 解码能力并上报后端（连接握手时填入 Hello）
  useEffect(() => {
    void initializeDecodeCaps().catch(() => undefined);
  }, []);

  // 主窗口关闭确认弹窗（支持缩放到托盘 / 直接退出，并记住选择）
  const [closePromptOpen, setClosePromptOpen] = useState(false);
  const [rememberCloseChoice, setRememberCloseChoice] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let alive = true;
    let unlisten: (() => void) | null = null;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen("main-close-requested", () => {
          if (!alive) return;
          const pref = loadMainCloseAction();
          if (pref === "tray") {
            void call("hide_main_to_tray", {}).catch(() => undefined);
            return;
          }
          if (pref === "exit") {
            void call("quit_app", {}).catch(() => undefined);
            return;
          }
          setRememberCloseChoice(false);
          setClosePromptOpen(true);
        }),
      )
      .then((fn) => {
        if (alive) unlisten = fn;
        else fn();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  const handleCloseAction = useCallback(
    (action: "tray" | "exit") => {
      if (rememberCloseChoice) {
        saveMainCloseAction(action);
      }
      setClosePromptOpen(false);
      if (action === "tray") {
        void call("hide_main_to_tray", {}).catch(() => undefined);
      } else {
        void call("quit_app", {}).catch(() => undefined);
      }
    },
    [rememberCloseChoice],
  );

  const isMobile = useIsMobile();
  const hideNav = route.page === "session" || route.page === "windows";

  if (isMobile) {
    return (
      <div className={uuStyles.shell}>
        {route.page === "spike" && <SpikePage />}
        {route.page === "devices" && (
          <UuDevicesHome
            mode="devices"
            onGoWaystation={() => {
              window.location.hash = "#/waystation";
            }}
            onGoLab={() => {
              window.location.hash = "#/lab";
            }}
          />
        )}
        {route.page === "waystation" && (
          <UuDevicesHome
            mode="assist"
            onGoWaystation={() => {
              window.location.hash = "#/lab";
            }}
            onGoLab={() => {
              window.location.hash = "#/lab";
            }}
          />
        )}
        {route.page === "apple" && <AppleScreen />}
        {route.page === "lab" && <Lab deviceId={route.deviceId} />}
        {route.page === "sandbox" && <Sandbox />}
        {route.page === "tunnels" && <Tunnels deviceId={route.deviceId} />}
        {route.page === "launcher" && <QuickLauncher deviceId={route.deviceId} />}
        {route.page === "files" && <DeviceTool kind="files" deviceId={route.deviceId} />}
        {route.page === "tool" && <DeviceTool key={`${route.kind}-${route.deviceId ?? ""}`} kind={route.kind} deviceId={route.deviceId} />}
        {route.page === "windows" && <Windows deviceId={route.deviceId} />}
        {route.page === "session" && <Session deviceId={route.deviceId} />}
        {route.page === "settings" && <Settings />}

        {!hideNav && (
          <nav className={uuStyles.tabBar} aria-label="移动端底部导航">
            <button
              type="button"
              className={
                route.page === "devices"
                  ? `${uuStyles.tabBtn} ${uuStyles.tabBtnActive}`
                  : uuStyles.tabBtn
              }
              onClick={() => {
                window.location.hash = "#/devices";
              }}
            >
              <span className={uuStyles.tabIco} aria-hidden="true">
                <IconDesktop size={21} />
              </span>
              <span>设备</span>
            </button>
            <button
              type="button"
              className={
                route.page === "waystation"
                  ? `${uuStyles.tabBtn} ${uuStyles.tabBtnActive}`
                  : uuStyles.tabBtn
              }
              onClick={() => {
                window.location.hash = "#/waystation";
              }}
            >
              <span className={uuStyles.tabIco} aria-hidden="true">
                <IconLinkAssist size={21} />
              </span>
              <span>远程协助</span>
            </button>
            <button
              type="button"
              className={
                route.page === "settings"
                  ? `${uuStyles.tabBtn} ${uuStyles.tabBtnActive}`
                  : uuStyles.tabBtn
              }
              onClick={() => {
                window.location.hash = "#/settings";
              }}
            >
              <span className={uuStyles.tabIco} aria-hidden="true">
                <IconSettings size={21} />
              </span>
              <span>我的</span>
            </button>
          </nav>
        )}
      </div>
    );
  }

  return (
    <div className={styles.app}>
      {!hideNav && <Nav active={route.page} isMobile={false} />}
      <MacPermissionBanner />
      <UpdateBanner />
      {route.page === "spike" && <SpikePage />}
      {route.page === "devices" && <Devices />}
      {route.page === "waystation" && <Waystation />}
      {route.page === "apple" && <AppleScreen />}
      {route.page === "lab" && <Lab deviceId={route.deviceId} />}
      {route.page === "sandbox" && <Sandbox />}
      {route.page === "tunnels" && <Tunnels deviceId={route.deviceId} />}
      {route.page === "launcher" && <QuickLauncher deviceId={route.deviceId} />}
      {route.page === "files" && <DeviceTool kind="files" deviceId={route.deviceId} />}
      {route.page === "tool" && <DeviceTool key={`${route.kind}-${route.deviceId ?? ""}`} kind={route.kind} deviceId={route.deviceId} />}
      {route.page === "windows" && <Windows deviceId={route.deviceId} />}
      {route.page === "session" && <Session deviceId={route.deviceId} />}
      {route.page === "settings" && <Settings />}

      {closePromptOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-prompt-title"
          onClick={() => setClosePromptOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(2, 6, 23, 0.65)",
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
              maxWidth: 400,
              background: "var(--rd-surface, #111827)",
              border: "1px solid var(--rd-border, rgba(148,163,184,0.22))",
              borderRadius: 12,
              padding: "20px 22px",
              boxShadow: "0 20px 50px rgba(0,0,0,0.5)",
              color: "var(--rd-text, #f8fafc)",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <h2 id="close-prompt-title" style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
              关闭主窗口
            </h2>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--rd-text-dim, #94a3b8)" }}>
              最小化到系统托盘可保持本机被控与空间站在线，需要时点击托盘图标即可恢复主窗口；选择直接退出将断开所有远控并关闭托盘。
            </p>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12.5,
                color: "var(--rd-text-dim, #cbd5e1)",
                cursor: "pointer",
                userSelect: "none",
              }}
            >
              <input
                type="checkbox"
                checked={rememberCloseChoice}
                onChange={(e) => setRememberCloseChoice(e.currentTarget.checked)}
              />
              记住我的选择（可在「设置 → 常规与外观」中随时修改）
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setClosePromptOpen(false)}
                style={{
                  padding: "7px 14px",
                  borderRadius: 8,
                  border: "1px solid rgba(148,163,184,0.28)",
                  background: "transparent",
                  color: "var(--rd-text-dim, #cbd5e1)",
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => handleCloseAction("exit")}
                style={{
                  padding: "7px 14px",
                  borderRadius: 8,
                  border: "1px solid rgba(239,68,68,0.45)",
                  background: "rgba(239,68,68,0.12)",
                  color: "#f87171",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                直接退出
              </button>
              <button
                type="button"
                onClick={() => handleCloseAction("tray")}
                style={{
                  padding: "7px 14px",
                  borderRadius: 8,
                  border: "1px solid rgba(56,189,248,0.5)",
                  background: "#2563eb",
                  color: "#ffffff",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                最小化到托盘
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 导航上「窗口列表 / 会话」指向的最后连接设备 id；没有时链接禁用。 */
export function Nav({ active, isMobile }: { active: Route["page"]; isMobile: boolean }) {
  const [locale] = useLocale();
  const lastDeviceId = getLastDeviceId();
  const [advancedMode, setAdvancedMode] = useState<boolean>(loadAdvancedMode);
  const [modeSaving, setModeSaving] = useState(false);
  const [modeError, setModeError] = useState(loadAdvancedModeError);
  const [waystationEnabled, setWaystationEnabled] = useState<boolean>(loadWaystationEnabled);
  useEffect(() => subscribeAdvancedMode(value => { setAdvancedMode(value); setModeError(null); }), []);
  useEffect(() => subscribeWaystationEnabled(setWaystationEnabled), []);
  const linkClass = (page: Route["page"]): string =>
    active === page
      ? `${styles.navLink} ${styles.navLinkActive}`
      : styles.navLink;
  const modeButton = (
    <button
      type="button"
      className={advancedMode ? `${styles.modePill} ${styles.modePillPro}` : styles.modePill}
      onClick={async () => {
        const next = !advancedMode;
        setModeSaving(true);
        try {
          await saveAdvancedMode(next);
          setModeError(null);
          if (!next && (active === "lab" || active === "tunnels" || active === "sandbox")) window.location.hash = "#/devices";
        } catch { setModeError("界面模式未保存，请重试。当前模式保持不变。"); }
        finally { setModeSaving(false); }
      }}
      disabled={modeSaving}
      aria-busy={modeSaving}
      title={advancedMode ? "切回简洁模式" : "开启高级模式与实验室"}
      aria-label={advancedMode ? "切换到简洁模式" : "切换到高级模式"}
      aria-pressed={advancedMode}
    >
      <span className={styles.modeDot} aria-hidden="true" />
      {advancedMode ? t("nav.mode_pro", locale) : t("nav.mode_simple", locale)}
    </button>
  );
  return (
    <>
    {isMobile && <header className={styles.mobileHeader}>
      <a href="#/devices" className={styles.mobileBrand}>rd-controller</a>
      {modeButton}
    </header>}
    <nav aria-label="主导航" className={isMobile ? `${styles.nav} ${styles.navBottom}` : styles.nav}>
      {!isMobile && (
        <a className={styles.brand} href="#/devices" title="返回设备页">
          <span className={styles.brandMark} aria-hidden="true" />
          rd-controller
        </a>
      )}
      <div className={styles.navLinks}>
        <a className={linkClass("devices")} href="#/devices">
          {t("nav.devices", locale)}
        </a>
        {(waystationEnabled || active === "waystation") && (
          <a
            className={linkClass("waystation")}
            href="#/waystation"
            title="空间站（专属房间 · 9 位短码 · 双击极速直连）"
          >
            {t("nav.waystation", locale)}
          </a>
        )}
        {(advancedMode || active === "lab") && (
          <a
            className={linkClass("lab")}
            href={lastDeviceId ? `#/lab/${lastDeviceId}` : "#/lab"}
            title="方案实验室（全部连接方式、线路测速与画质调优）"
          >
            {t("nav.lab", locale)}
          </a>
        )}
        {!isMobile && (advancedMode || active === "tunnels") && <a className={linkClass("tunnels")} href="#/tunnels" title="端口映射与 SSH 安全隧道">{t("nav.tunnels", locale)}</a>}
        <a
          className={linkClass("settings")}
          href="#/settings"
          title={t("nav.settings", locale)}
          aria-label="设置"
        >
          <IconGear size={14} />
          {t("nav.settings", locale)}
        </a>
      </div>
      {!isMobile && (
        <div className={styles.navRight}>
          {modeButton}
        </div>
      )}
    </nav>
    {modeError && <p role="alert" className={styles.modeError}>{modeError}</p>}
    </>
  );
}
