/**
 * 设置页（分组卡片 + 左侧吸顶目录 + 滚动高亮联动）：
 * - 修复渲染体裸调 `get_media_fec` 导致的重复 IPC 与状态回弹 Bug；
 * - 修复未定义 `.error` 类、SSH/EasyTier 表单与常用语挤压错位问题；
 * - 按 6 大逻辑域分卡片收纳：常规与外观 / 显示与画质 / 安全与权限 / 网络与中转 / 键鼠与终端 / 更新与关于。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "../api/bridge";
import {
  CMD_TO_CTRL_KEY,
  loadCmdToCtrl,
  saveCmdToCtrl,
} from "../input/InputMapper";
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  loadFontSize,
  saveFontSize,
} from "../term/TermView";
import {
  PHRASES_MAX,
  readCustomPhrases,
  saveCustomPhrases,
} from "../session/phrases";
import {
  UI_SCALES,
  applyUiScale,
  loadUiScale,
  saveUiScale,
  type UiScale,
} from "../ui/uiScale";
import { Switch } from "../ui/Switch";
import { SshCredentials, useSshIdentity } from "../ui/SshCredentials";
import {
  getLegacyConnect,
  loadAdvancedMode,
  saveAdvancedMode,
  setLegacyConnect,
  subscribeAdvancedMode,
} from "../ui/advancedMode";
import {
  loadDefaultFullDesktop,
  loadMainCloseAction,
  loadToolbarAutoHide,
  saveDefaultFullDesktop,
  saveMainCloseAction,
  saveToolbarAutoHide,
  subscribeMainCloseAction,
  type MainCloseAction,
} from "../ui/sessionPrefs";
import {
  loadWaystationEnabled,
  saveWaystationEnabled,
  subscribeWaystationEnabled,
} from "../api/waystation";
import {
  deployRelaySsh,
  normalizeSshInput,
  type SshDeployResult,
} from "../api/relayDeploy";
import { LearningGuide } from "./lab/LearningGuide";
import {
  APP_VERSION,
  activateLicense,
  getEasytier,
  getLicenseStatus,
  getRelayAddr,
  setEasytier,
  setRelayAddr,
  type EasyTierSettings,
  type LicenseStatusDto,
} from "../api/devices";
import { useUpdater } from "../ui/useUpdater";
import { BetaBadge } from "../ui/BetaBadge";
import { AndroidHostPanel } from "../ui/AndroidHostPanel";
import { isBetaBuild, useUpdateChannel } from "../ui/updateChannel";
import { AI_SELFHOST_DEPLOY_PROMPT } from "../ui/aiDeployPrompt";
import { SUPPORTED_LOCALES, t, useLocale, type Locale } from "../i18n";
import {
  crashClear,
  crashDumps,
  crashReportUrl,
  type CrashEntry,
} from "../api/crash";
import {
  labStunAutoRefresh,
  labStunAutoStatus,
  type StunAutoStatusDto,
} from "../api/lab";
import { openUrl } from "@tauri-apps/plugin-opener";
import styles from "./Settings.module.css";

/** 后端返回归一化（桥接层历史 mock/异常值兜底：字段缺失时取默认，不崩渲染）。 */
function normalizeEasytier(v: unknown): EasyTierSettings {
  const o = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  const str = (k: string): string => (typeof o[k] === "string" ? (o[k] as string) : "");
  const bool = (k: string): boolean => o[k] === true;
  const strs = (k: string): string[] =>
    Array.isArray(o[k]) ? (o[k] as unknown[]).filter((x): x is string => typeof x === "string") : [];
  return {
    enabled: bool("enabled"),
    binaryPath: str("binaryPath"),
    cliPath: str("cliPath"),
    networkName: str("networkName"),
    networkSecret: str("networkSecret"),
    peerUrls: strs("peerUrls"),
    virtualIp: str("virtualIp"),
    noTun: o["noTun"] === undefined ? true : bool("noTun"),
    forwards: strs("forwards"),
  };
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * 中继地址保存前校验（P1-2）：与后端 rd_transport::parse_relay_endpoint
 * 对齐——URL 形式（http/https/ws/wss）或 ip:port（ip 可省端口，后端补
 * 默认 21118；主机名不带协议不支持，后端 SocketAddr 解析会拒绝）。
 * 合法返回 null；空串 = 清除中继，合法。
 */
export function relayAddrError(raw: string): string | null {
  const v = raw.trim();
  if (v.length === 0) {
    return null;
  }
  if (/^(https?|wss?):\/\//i.test(v)) {
    return (v.split("://")[1]?.length ?? 0)
      ? null
      : "缺主机名：示例 https://xxx.workers.dev";
  }
  return /^(\d{1,3}(\.\d{1,3}){3})(:\d{1,5})?$/.test(v)
    ? null
    : "格式不对：请填 https://xxx.workers.dev 或 1.2.3.4:21118";
}

type Quality = "auto" | "high" | "medium" | "low";
const QUALITY_KEY = "rd.quality";
const QUALITY_LABEL: Record<Quality, string> = {
  auto: "自动（智能自适应）",
  high: "高清",
  medium: "均衡",
  low: "流畅（弱网）",
};
function readQuality(): Quality {
  const saved = window.localStorage.getItem(QUALITY_KEY);
  return saved === "high" || saved === "medium" || saved === "low"
    ? saved
    : "auto";
}

const SETTINGS_CATEGORIES = [
  { id: "sec-general", label: "常规与外观" },
  { id: "sec-display", label: "显示与画质" },
  { id: "sec-security", label: "安全与权限" },
  { id: "sec-network", label: "网络与中转" },
  { id: "sec-control", label: "键鼠与终端" },
  { id: "sec-about", label: "更新与关于" },
] as const;

/** macOS 才显示 Cmd→Ctrl 行（Windows 上是无条件噪音）。 */
const IS_MAC =
  typeof navigator !== "undefined" &&
  (navigator.platform?.toLowerCase().includes("mac") ||
    navigator.userAgent.includes("Mac OS X"));

export function Settings() {
  const pageRef = useRef<HTMLElement>(null);
  const [quality, setQuality] = useState<Quality>(readQuality);
  const [cmdToCtrl, setCmdToCtrl] = useState<boolean>(() => loadCmdToCtrl());
  const [fec, setFec] = useState<boolean | null>(null);
  const [relayAddr, setRelayAddrState] = useState("");
  const [relayMsg, setRelayMsg] = useState<string | null>(null);
  const [relayDirty, setRelayDirty] = useState(false);
  const [fontPx, setFontPx] = useState<number>(() => loadFontSize());
  const [phrases, setPhrases] = useState<readonly string[]>(readCustomPhrases);
  const [phraseInput, setPhraseInput] = useState("");
  const [relayReadFailed, setRelayReadFailed] = useState(false);
  const [fecError, setFecError] = useState<string | null>(null);
  const [et, setEt] = useState<EasyTierSettings | null>(null);
  const [etMsg, setEtMsg] = useState<string | null>(null);
  const [etDirty, setEtDirty] = useState(false);
  const [etError, setEtError] = useState<string | null>(null);
  const [uiScale, setUiScale] = useState<UiScale>(loadUiScale);
  const [relayError, setRelayError] = useState<string | null>(null);
  const updater = useUpdater();
  const [updateChannel, setUpdateChannel] = useUpdateChannel();
  const [aiPromptCopied, setAiPromptCopied] = useState(false);
  const [locale, setLocale] = useLocale();
  const [crashes, setCrashes] = useState<CrashEntry[] | null>(null);
  const [stunStatus, setStunStatus] = useState<StunAutoStatusDto | null>(null);
  const [stunRefreshing, setStunRefreshing] = useState(false);
  const [license, setLicense] = useState<LicenseStatusDto | null>(null);
  const [licenseInput, setLicenseInput] = useState("");
  const [licenseMsg, setLicenseMsg] = useState<string | null>(null);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [mainCloseAction, setMainCloseAction] = useState<MainCloseAction>(loadMainCloseAction);
  useEffect(() => subscribeMainCloseAction(setMainCloseAction), []);

  const [activeCat, setActiveCat] = useState<string>("sec-general");
  const jumpCat = useCallback((id: string) => {
    setActiveCat(id);
    const el = document.getElementById(id);
    const container = pageRef.current;
    if (el && container && typeof container.scrollTo === "function") {
      const top =
        container.scrollTop +
        (el.getBoundingClientRect().top - container.getBoundingClientRect().top) -
        16;
      container.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  }, []);

  // 滚动容器联动高亮左侧当前分类
  useEffect(() => {
    const container = pageRef.current;
    if (!container) return;
    const onScroll = () => {
      const containerTop = container.getBoundingClientRect().top;
      let current: string = SETTINGS_CATEGORIES[0].id;
      for (const item of SETTINGS_CATEGORIES) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top - containerTop <= 72) {
          current = item.id;
        }
      }
      setActiveCat(current);
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, []);

  type AuthMode = "both" | "one-time" | "fixed";
  const [authMode, setAuthMode] = useState<AuthMode>(() => {
    const v = window.localStorage.getItem("rd.authMode");
    return v === "one-time" || v === "fixed" ? v : "both";
  });
  const [fixedPwd, setFixedPwd] = useState<string>(
    () => window.localStorage.getItem("rd.fixedPassword") ?? "",
  );
  const [fixedPwdFeedback, setFixedPwdFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [relayKey, setRelayKey] = useState<string>(
    () => window.localStorage.getItem("rd.relayKey") ?? "",
  );
  const [listenPort, setListenPort] = useState<string>(
    () => window.localStorage.getItem("rd.listenPort") ?? "21118",
  );
  const [confirmIncoming, setConfirmIncoming] = useState<boolean>(
    () => window.localStorage.getItem("rd.confirmIncoming") === "1",
  );
  const [allowPty, setAllowPty] = useState<boolean>(
    () => window.localStorage.getItem("rd.allowPty") !== "0",
  );

  // 读取 FEC 状态（仅挂载时执行一次，修复原渲染体反复 IPC 回写导致开关回弹的 Bug）
  useEffect(() => {
    let alive = true;
    void call<boolean>("get_media_fec")
      .then((v) => {
        if (alive) setFec(v);
      })
      .catch(() => {
        if (alive) setFec(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  const onQuality = useCallback((q: Quality) => {
    setQuality(q);
    window.localStorage.setItem(QUALITY_KEY, q);
  }, []);

  const onCmdToCtrl = useCallback((v: boolean) => {
    setCmdToCtrl(v);
    saveCmdToCtrl(v);
    try {
      window.localStorage.setItem(CMD_TO_CTRL_KEY, v ? "1" : "0");
    } catch {
      // 存储不可用仅失去持久化
    }
  }, []);

  const onFec = useCallback(async (v: boolean) => {
    setFecError(null);
    try {
      await call<void>("set_media_fec", { enabled: v });
      setFec(v);
    } catch (e) {
      setFecError(errText(e));
    }
  }, []);

  useEffect(() => {
    void getRelayAddr()
      .then((v) => setRelayAddrState(v ?? ""))
      .catch(() => setRelayReadFailed(true));
  }, []);

  useEffect(() => {
    void crashDumps()
      .then((v) => setCrashes(v ?? []))
      .catch(() => setCrashes(null));
    void labStunAutoStatus()
      .then((v) => {
        if (v && typeof v === "object") setStunStatus(v);
      })
      .catch(() => undefined);
  }, []);

  const onRefreshStun = useCallback(async () => {
    setStunRefreshing(true);
    try {
      const res = await labStunAutoRefresh();
      if (res && typeof res === "object") setStunStatus(res);
    } catch {
      // ignore
    } finally {
      setStunRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void getEasytier()
      .then((v) => setEt(normalizeEasytier(v)))
      .catch(() => setEt(null));
  }, []);

  useEffect(() => {
    void getLicenseStatus()
      .then((v) => {
        if (v !== null && typeof v === "object" && "plan" in v) {
          setLicense(v);
        }
      })
      .catch(() => setLicense(null));
  }, []);

  const onActivateLicense = useCallback(async () => {
    const trimmed = licenseInput.trim();
    if (trimmed.length === 0) {
      setLicenseError("请先粘贴授权码");
      return;
    }
    setLicenseError(null);
    setLicenseMsg(null);
    setLicenseBusy(true);
    try {
      const next = await activateLicense(trimmed);
      setLicense(next);
      setLicenseInput("");
      setLicenseMsg("已激活专业版：重启 rd-controller 后生效");
    } catch (e) {
      setLicenseError(errText(e));
    } finally {
      setLicenseBusy(false);
    }
  }, [licenseInput]);

  const onSaveEasytier = useCallback(async () => {
    if (et === null) {
      return;
    }
    setEtError(null);
    if (et.enabled && et.networkName.trim() === "") {
      setEtError("启用 EasyTier 必须填网络名");
      return;
    }
    if (et.enabled && et.binaryPath.trim() === "") {
      setEtError("启用 EasyTier 必须填 easytier-core 路径");
      return;
    }
    for (const f of et.forwards) {
      if (!/^\s*\d{1,3}(\.\d{1,3}){3}:\d+@\d+\s*$/.test(f)) {
        setEtError(`转发规则格式错误：${f}（应为 对端虚拟IP:端口@本地端口，如 10.126.126.3:21118@21130）`);
        return;
      }
    }
    try {
      await setEasytier(et);
      setEtMsg("已保存：重启 rd 后生效");
      setEtDirty(false);
    } catch (e) {
      setEtMsg(`保存失败：${errText(e)}`);
    }
  }, [et]);

  const onReportCrash = useCallback(async () => {
    try {
      const url = await crashReportUrl();
      await openUrl(url);
    } catch {
      // 打开失败静默
    }
  }, []);

  const onClearCrash = useCallback(async () => {
    try {
      await crashClear();
      setCrashes([]);
    } catch {
      // 清空失败保持原列表
    }
  }, []);

  const onSaveRelay = useCallback(async () => {
    const invalid = relayAddrError(relayAddr);
    if (invalid !== null) {
      setRelayError(invalid);
      return;
    }
    setRelayError(null);
    try {
      await setRelayAddr(relayAddr.trim());
      setRelayMsg("已保存：重启 rd-controller 后生效");
      setRelayDirty(false);
    } catch (e) {
      setRelayMsg(`保存失败：${errText(e)}`);
    }
  }, [relayAddr]);

  const [advancedMode, setAdvancedMode] = useState<boolean>(loadAdvancedMode);
  const [legacyConnect, setLegacyConnectState] = useState<boolean>(false);
  const [modeSaving, setModeSaving] = useState(false);
  const [modeError, setModeError] = useState<string | null>(null);
  useEffect(() => subscribeAdvancedMode(value => { setAdvancedMode(value); setModeError(null); }), []);
  useEffect(() => {
    void getLegacyConnect().then(setLegacyConnectState);
  }, []);

  const [waystationEnabled, setWaystationEnabled] = useState<boolean>(
    loadWaystationEnabled,
  );
  const [defaultFullDesktop, setDefaultFullDesktop] = useState<boolean>(loadDefaultFullDesktop);
  const [toolbarAutoHide, setToolbarAutoHide] = useState<boolean>(loadToolbarAutoHide);
  useEffect(() => subscribeWaystationEnabled(setWaystationEnabled), []);

  const [sshHost, setSshHost] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshUser, setSshUser] = useState("root");
  const [sshKeyPath, setSshKeyPath] = useState("");
  const [sshAuthMode, setSshAuthMode] = useState<"key" | "password">("key");
  const [sshPassword, setSshPassword] = useState("");
  const sshIdentity = useSshIdentity(sshHost, sshPort);
  const [sshMode, setSshMode] = useState<"udp" | "docker">("udp");
  const [sshDomain, setSshDomain] = useState("");
  const [sshBusy, setSshBusy] = useState(false);
  const [sshResult, setSshResult] = useState<SshDeployResult | null>(null);
  const [sshError, setSshError] = useState<string | null>(null);

  const onToggleAdvancedMode = useCallback(async (v: boolean) => {
    setModeSaving(true);
    try { await saveAdvancedMode(v); setModeError(null); }
    catch { setModeError("界面模式未保存，请重试。当前模式保持不变。"); }
    finally { setModeSaving(false); }
  }, []);

  const onDeployRelaySsh = useCallback(async () => {
    setSshError(null);
    setSshResult(null);
    if (sshHost.trim().length === 0) {
      setSshError("请先填写服务器 IP 或域名");
      return;
    }
    if (sshMode === "docker" && sshDomain.trim().length === 0) {
      setSshError("Docker HTTPS 模式需要填写解析到该服务器的域名");
      return;
    }
    if (sshAuthMode === "password" && !sshPassword) { setSshError("请填写SSH密码"); return; }
    setSshBusy(true);
    try {
      const normalized = normalizeSshInput({
        host: sshHost,
        port: sshPort,
        user: sshUser,
        keyPath: sshKeyPath,
      });
      const hostKey = await sshIdentity.authorize(normalized.host, normalized.port);
      if (!hostKey) return;
      const password = sshPassword; setSshPassword("");
      const res = await deployRelaySsh({
        host: normalized.host,
        port: normalized.port,
        user: normalized.user,
        keyPath: normalized.keyPath,
        authMode: sshAuthMode,
        password: sshAuthMode === "password" ? password : "",
        hostKey,
        relayPort: 21118,
        mode: sshMode,
        domain: sshDomain.trim(),
      });
      setSshResult(res);
      if (res.ok && res.relayAddr) {
        setRelayAddrState(res.relayAddr);
        setRelayDirty(false);
        setRelayError(null);
        try {
          await setRelayAddr(res.relayAddr, res.relaySecret);
          setRelayMsg("已自动回填并保存（重启 rd-controller 后生效）");
        } catch (e) {
          setRelayDirty(true);
          setRelayMsg(`已回填，请手动点击保存（自动保存失败：${errText(e)}）`);
        }
      }
    } catch (e) {
      setSshError(errText(e));
    } finally {
      setSshBusy(false);
    }
  }, [sshDomain, sshHost, sshKeyPath, sshMode, sshPort, sshUser, sshAuthMode, sshPassword, sshIdentity]);

  const onUiScale = useCallback((s: UiScale) => {
    setUiScale(s);
    applyUiScale(s);
    saveUiScale(s);
  }, []);

  const onFont = useCallback(
    (delta: number) => {
      const next = Math.min(
        FONT_SIZE_MAX,
        Math.max(FONT_SIZE_MIN, fontPx + delta),
      );
      setFontPx(next);
      saveFontSize(next);
    },
    [fontPx],
  );

  const removePhrase = useCallback((text: string) => {
    const next = readCustomPhrases().filter((p) => p !== text);
    setPhrases(next);
    saveCustomPhrases(next);
  }, []);

  const addPhrase = useCallback(() => {
    const text = phraseInput.trim();
    if (text.length === 0) {
      return;
    }
    const current = readCustomPhrases();
    if (current.includes(text)) {
      setPhraseInput("");
      return;
    }
    if (current.length >= PHRASES_MAX) {
      return;
    }
    const next = [...current, text];
    setPhrases(next);
    saveCustomPhrases(next);
    setPhraseInput("");
  }, [phraseInput]);

  return (
    <main ref={pageRef} className={styles.page}>
      <div className={styles.settingsShell}>
        <nav className={styles.settingsNav} aria-label="设置分类">
          <span className={styles.navHeading}>设置分类</span>
          {SETTINGS_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={activeCat === item.id ? "true" : undefined}
              className={`${styles.navBtn} ${
                activeCat === item.id ? styles.navBtnActive : ""
              }`}
              onClick={() => jumpCat(item.id)}
            >
              {item.label}
            </button>
          ))}
          <div className={styles.navFooter}>
            {advancedMode ? "当前：高级模式" : "当前：简洁模式"} · v{APP_VERSION}
          </div>
        </nav>

        <div className={styles.settingsContent}>
          <header className={styles.pageHeader}>
            <div className={styles.titleGroup}>
              <h1 className={styles.title}>{t("settings.title", locale)}</h1>
              <p className={styles.subtitle}>
                所有偏好即时持久化保存；标注「重启生效」的网络与授权项将在下次启动时应用。
              </p>
            </div>
            <div className={styles.headerActions}>
              <span className={styles.statusPill}>连接与画质自动适配</span>
              {advancedMode && (
                <button
                  type="button"
                  className={styles.stepBtn}
                  onClick={() => {
                    window.location.hash = "#/lab";
                  }}
                >
                  打开方案实验室 →
                </button>
              )}
            </div>
          </header>

          {/* 1. 常规与外观 */}
          <section id="sec-general" className={styles.sectionBlock}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>常规与外观</h2>
              <span className={styles.sectionDesc}>模式、窗口行为与界面语言</span>
            </div>
            <ul className={styles.cardGroup}>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>高级模式（极客调优）</b>
                  <span className={styles.hint}>
                    {advancedMode
                      ? "当前为高级模式：已解锁 EasyTier 虚拟局域网、SSH 部署、崩溃上报与方案实验室。"
                      : "当前为简洁模式（默认）：保留高频设置，隐藏底层网络调优项。"}
                  </span>
                </span>
                <Switch
                  checked={advancedMode}
                  disabled={modeSaving}
                  onChange={onToggleAdvancedMode}
                  label="高级模式（极客调优）"
                />
              </li>
              {modeError && (
                <li role="alert" className={styles.errorBanner}>
                  {modeError}
                </li>
              )}
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>空间站（专属房间与 9 位短码）</b>
                  <span className={styles.hint}>
                    {waystationEnabled
                      ? "已开启：顶部导航显示「空间站」，支持 9 位短码与双击极速直连。"
                      : "已关闭：隐藏「空间站」入口，零后台心跳与网络请求。"}
                  </span>
                </span>
                <Switch
                  checked={waystationEnabled}
                  onChange={(next) => {
                    setWaystationEnabled(next);
                    saveWaystationEnabled(next);
                  }}
                  label="空间站（专属房间与 9 位短码）"
                />
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>默认进入完整桌面</b>
                  <span className={styles.hint}>
                    {defaultFullDesktop
                      ? "已开启：连接设备后直接进入完整远程桌面。"
                      : "已关闭：连接设备后先进入窗口列表按需挑选窗口。"}
                  </span>
                </span>
                <Switch
                  checked={defaultFullDesktop}
                  onChange={(next) => {
                    setDefaultFullDesktop(next);
                    saveDefaultFullDesktop(next);
                  }}
                  label="默认进入完整桌面"
                />
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>连接后顶部工具条自动隐藏</b>
                  <span className={styles.hint}>
                    {toolbarAutoHide
                      ? "已开启：全屏时鼠标移开自动收起，移至顶部边缘自动滑出。"
                      : "已关闭：顶部工具条始终固定显示（会话内也可随时点 📌 切换）。"}
                  </span>
                </span>
                <Switch
                  checked={toolbarAutoHide}
                  onChange={(next) => {
                    setToolbarAutoHide(next);
                    saveToolbarAutoHide(next);
                  }}
                  label="连接后顶部工具条自动隐藏"
                />
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>关闭主窗口行为</b>
                  <span className={styles.hint}>
                    点击主窗口关闭按钮（×）时缩放到系统托盘后台运行或直接退出程序
                  </span>
                </span>
                <select
                  className={styles.select}
                  aria-label="关闭主窗口行为"
                  value={mainCloseAction}
                  onChange={(e) => {
                    const next = e.currentTarget.value as MainCloseAction;
                    setMainCloseAction(next);
                    saveMainCloseAction(next);
                  }}
                >
                  <option value="ask">每次询问</option>
                  <option value="tray">最小化到托盘</option>
                  <option value="exit">直接退出程序</option>
                </select>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>界面缩放</b>
                  <span className={styles.hint}>
                    等比调整全局文字与控件大小，选完立即生效
                  </span>
                </span>
                <select
                  className={styles.select}
                  value={uiScale}
                  aria-label="界面缩放"
                  onChange={(e) =>
                    onUiScale(Number(e.currentTarget.value) as UiScale)
                  }
                >
                  {UI_SCALES.map((s) => (
                    <option key={s} value={s}>
                      {Math.round(s * 100)}%
                    </option>
                  ))}
                </select>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>{t("settings.language", locale)}</b>
                  <span className={styles.hint}>
                    {t("settings.language_hint", locale)}
                  </span>
                </span>
                <select
                  className={styles.select}
                  value={locale}
                  aria-label="界面语言"
                  onChange={(e) => setLocale(e.currentTarget.value as Locale)}
                >
                  {SUPPORTED_LOCALES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </li>
            </ul>
          </section>

          {/* 2. 显示与画质 */}
          <section id="sec-display" className={styles.sectionBlock}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>显示与画质</h2>
              <span className={styles.sectionDesc}>局域网最高支持 4K@144Hz / 200Mbps</span>
            </div>
            <ul className={styles.cardGroup}>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>新连接默认画质</b>
                  <span className={styles.hint}>
                    局域网自动解锁高刷与高码率上限，会话控制中心内可随时动态切换
                  </span>
                </span>
                <select
                  className={styles.select}
                  value={quality}
                  aria-label="新连接默认画质"
                  onChange={(e) => onQuality(e.currentTarget.value as Quality)}
                >
                  {(Object.keys(QUALITY_LABEL) as Quality[]).map((q) => (
                    <option key={q} value={q}>
                      {QUALITY_LABEL[q]}
                    </option>
                  ))}
                </select>
              </li>
            </ul>
          </section>

          {/* 3. 安全与权限 */}
          <section id="sec-security" className={styles.sectionBlock}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>安全与权限</h2>
              <span className={styles.sectionDesc}>配对认证、无人值守密码与远端访问控制</span>
            </div>
            <ul className={styles.cardGroup}>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>密码认证方式</b>
                  <span className={styles.hint}>
                    一次性配对码可在首页左侧一键刷新；固定密码适合无人值守远程办公
                  </span>
                </span>
                <select
                  className={styles.select}
                  aria-label="密码认证方式"
                  value={authMode}
                  onChange={(e) => {
                    const v = e.currentTarget.value as AuthMode;
                    setAuthMode(v);
                    window.localStorage.setItem("rd.authMode", v);
                  }}
                >
                  <option value="both">一次性配对码 + 固定密码（推荐）</option>
                  <option value="one-time">仅使用一次性配对码</option>
                  <option value="fixed">仅使用固定访问密码</option>
                </select>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>固定访问密码（无人值守）</b>
                  <span className={styles.hint}>
                    设置至少 6 位固定密码，无人看守时也可配合本机 ID 直接连接
                  </span>
                  {fixedPwdFeedback !== null && (
                    <span className={fixedPwdFeedback.ok ? styles.hint : styles.hintError}>
                      {fixedPwdFeedback.text}
                    </span>
                  )}
                </span>
                <span className={styles.inputGroup}>
                  <input
                    type="password"
                    className={styles.relayInput}
                    value={fixedPwd}
                    placeholder="输入 6 位以上无人值守密码"
                    aria-label="固定访问密码"
                    onChange={(e) => {
                      setFixedPwd(e.currentTarget.value);
                      setFixedPwdFeedback(null);
                    }}
                  />
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() => {
                      const v = fixedPwd.trim();
                      if (v.length === 0) {
                        window.localStorage.removeItem("rd.fixedPassword");
                        setFixedPwdFeedback({ ok: true, text: "已清除固定密码" });
                      } else if (v.length < 6) {
                        setFixedPwdFeedback({ ok: false, text: "密码至少 6 位" });
                      } else {
                        window.localStorage.setItem("rd.fixedPassword", v);
                        setFixedPwdFeedback({ ok: true, text: "已保存固定密码" });
                      }
                    }}
                  >
                    保存密码
                  </button>
                </span>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>新设备连接前需本机确认</b>
                  <span className={styles.hint}>
                    陌生设备首次接入本机时弹出确认弹窗，防止未经授权的连接
                  </span>
                </span>
                <Switch
                  checked={confirmIncoming}
                  onChange={(v) => {
                    setConfirmIncoming(v);
                    window.localStorage.setItem("rd.confirmIncoming", v ? "1" : "0");
                  }}
                  label="新设备连接前需本机确认"
                />
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>允许远程原生终端（PTY）</b>
                  <span className={styles.hint}>
                    关闭后，远端控制端将无法在本机打开内嵌命令行终端标签
                  </span>
                </span>
                <Switch
                  checked={allowPty}
                  onChange={(v) => {
                    setAllowPty(v);
                    window.localStorage.setItem("rd.allowPty", v ? "1" : "0");
                  }}
                  label="允许远程原生终端"
                />
              </li>
            </ul>
          </section>

          {/* 4. 网络与中转 */}
          <section id="sec-network" className={styles.sectionBlock}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>网络与中转</h2>
              <span className={styles.sectionDesc}>直连优先，配置中继后自动解锁 9 位设备 ID</span>
            </div>
            <ul className={styles.cardGroup}>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>使用自建中继（开启 9 位设备 ID 直连）</b>
                  <span className={styles.hint}>
                    支持 Workers HTTPS/WSS 或自建 rd-relay UDP 地址；P2P 打洞失败时自动经加密中继保底。
                    {relayMsg !== null && ` · ${relayMsg}`}
                  </span>
                  {relayReadFailed && (
                    <span className={styles.hint}>
                      未能读取当前中继设置（被控服务未启动）——可直接填写并保存，重启后生效
                    </span>
                  )}
                  {relayError !== null && (
                    <span className={styles.hintError} role="alert">
                      {relayError}
                    </span>
                  )}
                </span>
                <span className={styles.inputGroup}>
                  <input
                    className={styles.relayInput}
                    value={relayAddr}
                    placeholder="https://xxx.workers.dev 或 1.2.3.4:21118"
                    spellCheck={false}
                    aria-label="原生中继地址"
                    aria-invalid={relayError !== null}
                    onChange={(e) => {
                      setRelayAddrState(e.currentTarget.value);
                      setRelayDirty(true);
                      setRelayError(null);
                    }}
                  />
                  <button
                    type="button"
                    className={styles.stepBtn}
                    disabled={!relayDirty}
                    onClick={() => void onSaveRelay()}
                  >
                    保存
                  </button>
                </span>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>弱网纠错（FEC）</b>
                  <span className={styles.hint}>
                    信号差时画面仍流畅不花屏（带宽多耗约 20%）；下次连接生效
                    {fecError !== null && ` · 保存失败：${fecError}`}
                  </span>
                </span>
                <Switch
                  checked={fec === true}
                  disabled={fec === null}
                  onChange={(v) => void onFec(v)}
                  label="弱网纠错（FEC）"
                />
              </li>
              <li className={styles.blockRow}>
                <details className={styles.details}>
                  <summary className={styles.detailsSummary}>
                    中转高级参数与 AI 部署提示词（当前监听端口 {listenPort || "21118"}）
                  </summary>
                  <div className={styles.detailsBody}>
                    <div className={styles.formGrid}>
                      <label className={styles.formField}>
                        <span className={styles.fieldLabel}>中转鉴权 Key（选填）</span>
                        <input
                          className={styles.relayInput}
                          value={relayKey}
                          placeholder="私有中转密钥（若服务端开启）"
                          spellCheck={false}
                          aria-label="中转服务器 Key"
                          onChange={(e) => {
                            setRelayKey(e.currentTarget.value);
                            window.localStorage.setItem("rd.relayKey", e.currentTarget.value);
                          }}
                        />
                      </label>
                      <label className={styles.formField}>
                        <span className={styles.fieldLabel}>本机监听端口</span>
                        <input
                          className={styles.relayInput}
                          value={listenPort}
                          placeholder="21118"
                          aria-label="监听端口"
                          onChange={(e) => {
                            setListenPort(e.currentTarget.value);
                            window.localStorage.setItem("rd.listenPort", e.currentTarget.value);
                          }}
                        />
                      </label>
                    </div>
                    <div className={styles.formActions}>
                      <span className={styles.hint}>
                        想把中转或空间站部署到自有服务器？复制规范化提示词交给 AI 助手即可。
                      </span>
                      <button
                        type="button"
                        className={styles.stepBtn}
                        onClick={() => {
                          void navigator.clipboard
                            ?.writeText(AI_SELFHOST_DEPLOY_PROMPT)
                            .then(() => {
                              setAiPromptCopied(true);
                              window.setTimeout(() => setAiPromptCopied(false), 2000);
                            })
                            .catch(() => undefined);
                        }}
                      >
                        {aiPromptCopied ? "已复制提示词" : "复制 AI 部署提示词"}
                      </button>
                    </div>
                  </div>
                </details>
              </li>

              {advancedMode && (
                <>
                  <li className={styles.subSection}>极客网络选项（高级模式）</li>
                  <li className={styles.row}>
                    <span className={styles.label}>
                      <b>故障回退：使用旧版连接调度器（Legacy）</b>
                      <span className={styles.hint}>
                        默认启用 Switchboard v0.2 Plan 调度器；开启后下一次连接立即回退旧版逻辑（亦可通过环境变量 RD_LEGACY_CONNECT=1 触发）。
                      </span>
                    </span>
                    <Switch
                      checked={legacyConnect}
                      onChange={(v) => {
                        setLegacyConnectState(v);
                        void setLegacyConnect(v);
                      }}
                      label="使用旧版连接调度器（Legacy）"
                    />
                  </li>
                  <li className={styles.row}>
                    <span className={styles.label}>
                      <b>NAT 穿透探测（STUN 自动优选）</b>
                      <span className={styles.hint}>
                        {stunStatus
                          ? `后台自动维护 · 已就绪 ${stunStatus.readyCount} 节点${
                              stunStatus.bestRttMs !== null ? ` · 最佳 ${stunStatus.bestRttMs} ms` : ""
                            }${stunStatus.bestServer ? ` (${stunStatus.bestServer})` : ""}`
                          : "启动时自动后台拉取公共 STUN 并测速择优"}
                      </span>
                    </span>
                    <button
                      type="button"
                      className={styles.stepBtn}
                      disabled={stunRefreshing || stunStatus?.refreshing}
                      onClick={() => void onRefreshStun()}
                    >
                      {stunRefreshing || stunStatus?.refreshing ? "测速中…" : "重新测速"}
                    </button>
                  </li>

                  <li className={styles.blockRow}>
                    <div className={styles.label}>
                      <b>SSH 一键部署自建中转服务器</b>
                      <span className={styles.hint}>
                        填入 Linux 服务器 SSH 信息，一键上传并配置守护进程与防火墙，成功后自动回填保存中继地址。
                      </span>
                    </div>
                    <div className={styles.formGrid}>
                      <label className={styles.formField}>
                        <span className={styles.fieldLabel}>服务器 IP / 域名</span>
                        <input
                          className={styles.relayInput}
                          value={sshHost}
                          placeholder="如 1.2.3.4"
                          spellCheck={false}
                          aria-label="SSH 服务器地址"
                          onChange={(e) => setSshHost(e.currentTarget.value)}
                        />
                      </label>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                        <label className={styles.formField}>
                          <span className={styles.fieldLabel}>SSH 端口</span>
                          <input
                            className={styles.relayInput}
                            value={sshPort}
                            placeholder="22"
                            spellCheck={false}
                            aria-label="SSH 端口"
                            onChange={(e) => setSshPort(e.currentTarget.value)}
                          />
                        </label>
                        <label className={styles.formField}>
                          <span className={styles.fieldLabel}>用户名</span>
                          <input
                            className={styles.relayInput}
                            value={sshUser}
                            placeholder="root"
                            spellCheck={false}
                            aria-label="SSH 用户名"
                            onChange={(e) => setSshUser(e.currentTarget.value)}
                          />
                        </label>
                      </div>
                      {sshAuthMode === "key" && (
                        <label className={`${styles.formField} ${styles.formFieldFull}`}>
                          <span className={styles.fieldLabel}>私钥路径（选填，留空自动使用 ~/.ssh）</span>
                          <input
                            className={styles.relayInput}
                            value={sshKeyPath}
                            placeholder="~/.ssh/id_ed25519"
                            spellCheck={false}
                            aria-label="SSH 私钥路径"
                            onChange={(e) => setSshKeyPath(e.currentTarget.value)}
                          />
                        </label>
                      )}
                      <label className={styles.formField}>
                        <span className={styles.fieldLabel}>中继部署模式</span>
                        <select
                          className={styles.select}
                          style={{ maxWidth: "none", width: "100%" }}
                          value={sshMode}
                          aria-label="中继部署模式"
                          onChange={(e) => setSshMode(e.currentTarget.value as "udp" | "docker")}
                        >
                          <option value="udp">原生 UDP（延迟最低）</option>
                          <option value="docker">Docker + 自动 HTTPS</option>
                        </select>
                      </label>
                      {sshMode === "docker" ? (
                        <label className={styles.formField}>
                          <span className={styles.fieldLabel}>中继域名（Docker HTTPS 必填）</span>
                          <input
                            className={styles.relayInput}
                            value={sshDomain}
                            placeholder="relay.example.com"
                            spellCheck={false}
                            aria-label="中继域名"
                            onChange={(e) => setSshDomain(e.currentTarget.value)}
                          />
                        </label>
                      ) : (
                        <div />
                      )}
                    </div>
                    <div className={styles.formActions}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                        <SshCredentials
                          mode={sshAuthMode}
                          onMode={setSshAuthMode}
                          password={sshPassword}
                          onPassword={setSshPassword}
                          busy={sshBusy}
                        />
                        {sshIdentity.view}
                      </div>
                      <button
                        type="button"
                        className={styles.stepBtn}
                        disabled={sshBusy || sshHost.trim().length === 0}
                        onClick={() => void onDeployRelaySsh()}
                      >
                        {sshBusy ? "部署中…" : "一键上传并部署"}
                      </button>
                    </div>
                    {sshError !== null && (
                      <span className={styles.hintError} role="alert">
                        {sshError}
                      </span>
                    )}
                    {sshResult !== null && (
                      <span className={sshResult.ok ? styles.hint : styles.hintError}>
                        {sshResult.summary}
                      </span>
                    )}
                    {sshResult !== null && sshResult.log.trim().length > 0 && (
                      <pre className={styles.logPre}>{sshResult.log}</pre>
                    )}
                  </li>

                  <li className={styles.subSection}>EasyTier 组网（跨网 mesh）</li>
                  {et === null ? (
                    <li className={styles.row}>
                      <span className={styles.label}>
                        <span className={styles.hint}>
                          EasyTier 设置读取中（或被控服务未启动——保存不受影响）
                        </span>
                      </span>
                    </li>
                  ) : (
                    <>
                      <li className={styles.row}>
                        <span className={styles.label}>
                          <b>启用 EasyTier 组网</b>
                          <span className={styles.hint}>
                            去中心化 mesh 虚拟局域网（需本机安装 EasyTier，重启 rd 后生效）。
                            {etMsg !== null && ` · ${etMsg}`}
                          </span>
                          {etError !== null && (
                            <span className={styles.hintError} role="alert">
                              {etError}
                            </span>
                          )}
                        </span>
                        <Switch
                          checked={et.enabled}
                          onChange={(v) => {
                            setEt({ ...et, enabled: v });
                            setEtDirty(true);
                            setEtError(null);
                          }}
                          label="启用 EasyTier 组网"
                        />
                      </li>
                      <li className={styles.row}>
                        <span className={styles.label}>
                          <b>免管理员模式</b>
                          <span className={styles.hint}>
                            不创建虚拟网卡（控制端用下方端口转发规则接入对端）。
                          </span>
                        </span>
                        <Switch
                          checked={et.noTun}
                          onChange={(v) => {
                            setEt({ ...et, noTun: v });
                            setEtDirty(true);
                          }}
                          label="免管理员模式"
                        />
                      </li>
                      <li className={styles.blockRow}>
                        <div className={styles.formGrid}>
                          <label className={styles.formField}>
                            <span className={styles.fieldLabel}>网络名</span>
                            <input
                              className={styles.relayInput}
                              value={et.networkName}
                              placeholder="rd-mesh"
                              spellCheck={false}
                              aria-label="EasyTier 网络名"
                              onChange={(e) => {
                                setEt({ ...et, networkName: e.currentTarget.value });
                                setEtDirty(true);
                              }}
                            />
                          </label>
                          <label className={styles.formField}>
                            <span className={styles.fieldLabel}>网络密钥</span>
                            <input
                              className={styles.relayInput}
                              type="password"
                              value={et.networkSecret}
                              placeholder="两端一致即可"
                              spellCheck={false}
                              aria-label="EasyTier 网络密钥"
                              onChange={(e) => {
                                setEt({ ...et, networkSecret: e.currentTarget.value });
                                setEtDirty(true);
                              }}
                            />
                          </label>
                          <label className={styles.formField}>
                            <span className={styles.fieldLabel}>easytier-core 路径</span>
                            <input
                              className={styles.relayInput}
                              value={et.binaryPath}
                              placeholder="C:\tools\easytier\easytier-core.exe"
                              spellCheck={false}
                              aria-label="easytier-core 路径"
                              onChange={(e) => {
                                setEt({ ...et, binaryPath: e.currentTarget.value });
                                setEtDirty(true);
                              }}
                            />
                          </label>
                          <label className={styles.formField}>
                            <span className={styles.fieldLabel}>静态虚拟 IP（选填）</span>
                            <input
                              className={styles.relayInput}
                              value={et.virtualIp}
                              placeholder="10.126.126.2/24"
                              spellCheck={false}
                              aria-label="EasyTier 静态虚拟 IP"
                              onChange={(e) => {
                                setEt({ ...et, virtualIp: e.currentTarget.value });
                                setEtDirty(true);
                              }}
                            />
                          </label>
                          <label className={`${styles.formField} ${styles.formFieldFull}`}>
                            <span className={styles.fieldLabel}>引导节点（逗号分隔，留空仅局域网发现）</span>
                            <input
                              className={styles.relayInput}
                              value={et.peerUrls.join(",")}
                              placeholder="tcp://public.easytier.top:11010"
                              spellCheck={false}
                              aria-label="EasyTier 引导节点"
                              onChange={(e) => {
                                const urls = e.currentTarget.value
                                  .split(",")
                                  .map((s) => s.trim())
                                  .filter((s) => s.length > 0);
                                setEt({ ...et, peerUrls: urls });
                                setEtDirty(true);
                              }}
                            />
                          </label>
                          <label className={`${styles.formField} ${styles.formFieldFull}`}>
                            <span className={styles.fieldLabel}>
                              转发规则（免管理员模式用，格式 对端虚拟IP:rd端口@本地端口）
                            </span>
                            <textarea
                              className={styles.relayInput}
                              value={et.forwards.join("\n")}
                              placeholder="10.126.126.3:21118@21130"
                              rows={2}
                              spellCheck={false}
                              aria-label="EasyTier 转发规则"
                              onChange={(e) => {
                                const lines = e.currentTarget.value
                                  .split(/\r?\n/)
                                  .filter((s) => s.trim().length > 0);
                                setEt({ ...et, forwards: lines });
                                setEtDirty(true);
                              }}
                            />
                          </label>
                        </div>
                        <div className={styles.formActions}>
                          <span className={styles.hint}>仅在启用 EasyTier 或修改节点/转发规则后需要保存。</span>
                          <button
                            type="button"
                            className={styles.stepBtn}
                            disabled={!etDirty}
                            aria-label="保存 EasyTier 设置"
                            onClick={() => void onSaveEasytier()}
                          >
                            保存
                          </button>
                        </div>
                      </li>
                    </>
                  )}
                </>
              )}
            </ul>
          </section>

          {/* 5. 键鼠与终端 */}
          <section id="sec-control" className={styles.sectionBlock}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>键鼠与终端</h2>
              <span className={styles.sectionDesc}>内嵌终端字号、热键映射与常用命令短语</span>
            </div>
            <ul className={styles.cardGroup}>
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>终端默认字号</b>
                  <span className={styles.hint}>
                    终端内也可 Ctrl+= / Ctrl+- 调整（{FONT_SIZE_MIN}~{FONT_SIZE_MAX}）
                  </span>
                </span>
                <span className={styles.stepper}>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    aria-label="减小字号"
                    onClick={() => onFont(-1)}
                  >
                    −
                  </button>
                  <span className={styles.stepValue}>{fontPx}px</span>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    aria-label="增大字号"
                    onClick={() => onFont(1)}
                  >
                    +
                  </button>
                </span>
              </li>
              {IS_MAC && (
                <li className={styles.row}>
                  <label className={styles.label}>
                    <b>macOS：Cmd 组合键映射为远端 Ctrl</b>
                    <span className={styles.hint}>
                      控制 Windows / Linux 远端时将本机 Command 自动映射为 Ctrl
                    </span>
                  </label>
                  <Switch
                    checked={cmdToCtrl}
                    onChange={onCmdToCtrl}
                    label="Cmd 组合键映射为远端 Ctrl"
                  />
                </li>
              )}
              <li className={styles.blockRow}>
                <details className={styles.details}>
                  <summary className={styles.detailsSummary}>
                    自定义常用语（已保存 {phrases.length} 条 · 点击展开管理）
                  </summary>
                  <div className={styles.detailsBody}>
                    <span className={styles.hint}>
                      本页可直接新增与删除，与悬浮工具栏「常用语」面板同步（内置 5 条不可删）
                    </span>
                    <div className={styles.phrases}>
                      {phrases.length === 0 && (
                        <span className={styles.hint}>暂无自定义短语</span>
                      )}
                      {phrases.map((p) => (
                        <span key={p} className={styles.phrase}>
                          {p}
                          <button
                            type="button"
                            className={styles.phraseDel}
                            aria-label={`删除常用语「${p}」`}
                            onClick={() => removePhrase(p)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className={styles.phraseAdd}>
                      <input
                        type="text"
                        className={styles.phraseInput}
                        value={phraseInput}
                        placeholder="添加常用短语（回车或点添加）"
                        aria-label="新增常用短语"
                        onChange={(e) => setPhraseInput(e.currentTarget.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addPhrase();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className={styles.phraseAddBtn}
                        onClick={addPhrase}
                      >
                        添加
                      </button>
                    </div>
                  </div>
                </details>
              </li>
            </ul>
          </section>

          {/* 6. 更新与关于 */}
          <section id="sec-about" className={styles.sectionBlock}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>更新与关于</h2>
              <span className={styles.sectionDesc}>授权许可、版本通道与故障诊断</span>
            </div>
            <ul className={styles.cardGroup}>
              <AndroidHostPanel
                sectionClassName={styles.subSection}
                rowClassName={styles.row}
                labelClassName={styles.label}
                hintClassName={styles.hint}
                btnClassName={styles.stepBtn}
                inputClassName={styles.relayInput}
                selectClassName={styles.select}
              />
              <li className={styles.row}>
                <span className={styles.label}>
                  <b>
                    应用更新{" "}
                    {(isBetaBuild(APP_VERSION) || updateChannel === "beta") && (
                      <BetaBadge compact />
                    )}
                  </b>
                  <span className={styles.hint}>
                    当前版本 v{APP_VERSION} ·{" "}
                    {updater.state.phase === "idle" && "当前已是最新。"}
                    {updater.state.phase === "available" &&
                      `发现新版本 v${updater.state.pending.info.version}。`}
                    {updater.state.phase === "downloading" &&
                      updater.state.pct !== null &&
                      `正在下载（${updater.state.pct}%）…`}
                    {updater.state.phase === "error" &&
                      `检查失败：${updater.state.message}`}
                  </span>
                </span>
                <span className={styles.actionsRow}>
                  <select
                    className={styles.select}
                    aria-label="更新通道"
                    value={updateChannel}
                    onChange={(e) =>
                      setUpdateChannel(e.currentTarget.value === "beta" ? "beta" : "stable")
                    }
                  >
                    <option value="stable">稳定版（推荐）</option>
                    <option value="beta">测试版（Beta）</option>
                  </select>
                  {updater.state.phase === "available" && (
                    <button
                      type="button"
                      className={styles.stepBtn}
                      onClick={() => void updater.install()}
                    >
                      下载并安装
                    </button>
                  )}
                  {updater.state.phase === "ready" && (
                    <button
                      type="button"
                      className={styles.stepBtn}
                      onClick={updater.restart}
                    >
                      重启应用
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.stepBtn}
                    disabled={
                      updater.state.phase === "checking" ||
                      updater.state.phase === "downloading"
                    }
                    onClick={() => void updater.checkNow()}
                  >
                    {updater.state.phase === "checking" ? "检查中…" : "检查更新"}
                  </button>
                </span>
              </li>
              <li className={styles.blockRow}>
                <details className={styles.details}>
                  <summary className={styles.detailsSummary}>
                    {license?.plan === "pro"
                      ? `专业版（Pro）${license.name ? ` · ${license.name}` : ""}（点击管理授权）`
                      : "免费版（Free）· 点击粘贴专业版授权码"}
                  </summary>
                  <div className={styles.detailsBody}>
                    <div className={styles.formActions}>
                      <span className={styles.label}>
                        <span className={styles.hint}>
                          {license?.plan === "pro"
                            ? `已解锁全部专业能力，支持最多 ${license.devicesMax} 台受信任设备。`
                            : `永久免费使用全部核心功能（限 ${license?.devicesMax ?? 2} 台受信任设备、1 路并发连接）。`}
                          {licenseMsg !== null && ` · ${licenseMsg}`}
                        </span>
                        {licenseError !== null && (
                          <span className={styles.hintError} role="alert">
                            {licenseError}
                          </span>
                        )}
                      </span>
                      <span className={styles.inputGroup}>
                        <input
                          className={styles.relayInput}
                          value={licenseInput}
                          placeholder="粘贴 RD1. 开头的授权码"
                          spellCheck={false}
                          aria-label="授权码"
                          aria-invalid={licenseError !== null}
                          onChange={(e) => {
                            setLicenseInput(e.currentTarget.value);
                            setLicenseError(null);
                            setLicenseMsg(null);
                          }}
                        />
                        <button
                          type="button"
                          className={styles.stepBtn}
                          disabled={licenseBusy || licenseInput.trim().length === 0}
                          onClick={() => void onActivateLicense()}
                        >
                          {licenseBusy ? "激活中…" : "激活"}
                        </button>
                      </span>
                    </div>
                  </div>
                </details>
              </li>
              {advancedMode && (
                <li className={styles.row}>
                  <span className={styles.label}>
                    <b>本机崩溃记录</b>
                    <span className={styles.hint}>
                      {crashes === null
                        ? "读取失败（被控服务未启动）"
                        : crashes.length === 0
                          ? "无崩溃记录。"
                          : `共 ${crashes.length} 条（只含元数据，无屏幕或输入内容）。最新：${crashes[0]?.message ?? ""}`}
                      {" "}上报会打开浏览器预填 Issue。
                    </span>
                  </span>
                  <span className={styles.actionsRow}>
                    <button
                      type="button"
                      className={styles.stepBtn}
                      disabled={crashes === null || crashes.length === 0}
                      onClick={() => void onReportCrash()}
                    >
                      在浏览器上报
                    </button>
                    <button
                      type="button"
                      className={styles.stepBtn}
                      disabled={crashes === null || crashes.length === 0}
                      onClick={() => void onClearCrash()}
                    >
                      清除记录
                    </button>
                  </span>
                </li>
              )}
            </ul>
          </section>
          {advancedMode && (
            <section className={styles.section} aria-label="设置与会话开发者教学说明">
              <LearningGuide kind="settings" />
              <LearningGuide kind="session" />
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
