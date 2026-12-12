/**
 * 悬浮工具栏（UX Round 1 重做）：
 * - 一行高频 6 组：画质│只看 截屏 录屏 锁屏 CAD│⋯更多 收起——单行不折行
 * - 全量 SVG 线性图标（Icon.tsx），废除 emoji；标签 11px 起步
 * - 画质受控（value 由页面层持有，重连/外部切换后显示真实档位）
 * - 更多菜单收纳低频：常用语/虚拟键/发文字/取文字/隐私屏/画面信息/全屏
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDismiss } from "../ui/useDismiss";
import { loadAdvancedMode, subscribeAdvancedMode } from "../ui/advancedMode";
import {
  DEFAULT_PICTURE_SETTINGS,
  loadPictureSettings,
  PICTURE_PRESET_LABEL,
  PICTURE_PRESETS,
  savePictureSettings,
  subscribePictureSettings,
  type PicturePreset,
  type PictureSettings,
} from "../video/pictureEnhancer";
import {
  IconCamera,
  IconChevronDown,
  IconChevronUp,
  IconClipboardIn,
  IconClipboardOut,
  IconClose,
  IconEye,
  IconEyeOff,
  IconExpand,
  IconFolder,
  IconGauge,
  IconInfo,
  IconKeyboard,
  IconLab,
  IconLock,
  IconMessage,
  IconMore,
  IconRecord,
  IconSidebar,
} from "../ui/Icon";
import styles from "./FloatingToolbar.module.css";
import { KeycapShortcutBar } from "./KeycapShortcutBar";
import {
  PHRASE_DEFAULTS,
  PHRASES_MAX,
  readCustomPhrases,
  saveCustomPhrases,
} from "./phrases";

export type Quality = "auto" | "high" | "medium" | "low";

/** 画质档位中文名（P2-① 页面层 toast 与下拉共用一套词）。 */
export const QUALITY_LABEL: Record<Quality, string> = {
  auto: "自动",
  high: "高清",
  medium: "均衡",
  low: "流畅",
};

interface Props {
  onScreenshot: () => void;
  onFullscreen: () => void;
  onLockScreen: () => void;
  onCtrlAltDel: () => void;
  onQualityChange: (q: Quality) => void;
  /** 当前画质档位（受控：真实状态由页面层持有）。 */
  quality: Quality;
  onSendText: (text: string) => void;
  onSendCombo: (keys: string[]) => void;
  /** 隐私屏开关（T-028 F9；Pro 功能）。 */
  onPrivacyToggle: (on: boolean) => void;
  /** 当前是否已开启隐私屏（按钮高亮态）。 */
  privacyOn: boolean;
  /** 录屏开关（T-028 F10）。 */
  onRecordToggle: () => void;
  /** 当前是否正在录制（按钮高亮态）。 */
  recordingOn: boolean;
  /** 只看不控开关。 */
  onToggleViewOnly: () => void;
  /** 当前只看态（高亮）。 */
  viewOnly: boolean;
  /** 控制端剪贴板 → 远端。 */
  onCopyToRemote: () => void;
  /** 远端剪贴板 → 控制端。 */
  onCopyFromRemote: () => void;
  /** 打开文件传输面板（T-031）。 */
  onFiles: () => void;
  /** HUD 信息显隐切换。 */
  onToggleHud: () => void;
  /** 当前 HUD 显隐（高亮 = 常显）。 */
  hudVisible: boolean;
  /** 打开快捷键速查（P1-1：? 键的唯一可见入口；速查卡本体在页面层）。 */
  onShortcuts: () => void;
  /** 激活标签是否为窗口组（R11 交互#5：终端标签下隐藏只看/截屏/录屏/
   * 剪贴板等窗口专属操作——可点但必错的假可用性）。 */
  windowActions: boolean;
  /** 只看态（R12：设备级注入通道一并停发——锁屏/安全键/常用语/虚拟按键
   * 置灰，与「键鼠停发」的承诺对齐）。 */
  inputLocked: boolean;
  /** 虚拟屏状态（T-044 一期控制端接线）：null = 当前无虚拟屏（未启用/
   * 已撤屏/失败）。存在时更多菜单显示档位组。 */
  vdisplay: { width: number; height: number } | null;
  /** 最近一次虚拟屏失败原因（显示在更多菜单；非 null 时档位组隐藏）。 */
  vdisplayError: string | null;
  /** 虚拟屏换档 request（非法档位 Agent 回 Error{60}，页面层 catch 提示）。 */
  onDisplayWidth: (w: number) => void;
  /** 是否处于沉浸式全屏悬浮胶囊模式（对标 RustDesk/Parsec 极简顶部胶囊）。 */
  fullscreen?: boolean;
  /** 当前传输路由标签（如 Iroh 全自动 P2P / 自建中转 / P2P 直连）。 */
  routeTag?: string;
  /** 远程系统声音回传开关状态与切换回调。 */
  audioOn?: boolean;
  onToggleAudio?: () => void;
  /** 当前显示模式（全屏胶囊一键切换 适应/1:1 用）。 */
  fitMode?: "FIT" | "SCALE" | "NATIVE";
  /** 全屏胶囊一键切换 适应 ↔ 1:1 原始像素。 */
  onToggleFitNative?: () => void;
  /** 打开/收起窗口与终端侧栏抽屉。 */
  onToggleSidebar?: () => void;
  /** 打开方案实验室极客抽屉（仅高级模式下在更多菜单展示）。 */
  onOpenLab?: () => void;
  /** 一键断开连接。 */
  onDisconnect?: () => void;
  /** 全屏胶囊是否已钉住常显。 */
  pinned?: boolean;
  /** 切换全屏胶囊钉住/自动隐藏。 */
  onTogglePin?: () => void;
  /** 设备名（全屏胶囊状态区展示）。 */
  deviceName?: string | null;
  /** 实时延迟 ms（全屏胶囊状态区展示）。 */
  rttMs?: number | null;
  /** 弹出面板显隐通知（全屏胶囊在面板打开期间禁止自动收起）。 */
  onPanelOpenChange?: (open: boolean) => void;
}

export function FloatingToolbar(props: Props) {
  // 手动收起（无自动收起）：展开是默认态
  const [expanded, setExpanded] = useState(true);
  const [panel, setPanel] = useState<"none" | "phrases" | "vkeys" | "more" | "picture">("none");
  const [picture, setPicture] = useState<PictureSettings>(() => loadPictureSettings());
  const [advancedMode, setAdvancedMode] = useState<boolean>(() => loadAdvancedMode());
  useEffect(() => subscribePictureSettings(setPicture), []);
  useEffect(() => subscribeAdvancedMode(setAdvancedMode), []);
  useEffect(() => {
    props.onPanelOpenChange?.(panel !== "none");
  }, [panel, props.onPanelOpenChange]);
  /** 弹出面板锚点：触发按钮打开瞬间的视口矩形——面板 fixed 定位在按钮
   * 上方（§5.11 手测：absolute 锚 toolbarRow 向下弹出视口被视频层遮、向上
   * 弹被祖先 overflow 裁剪，唯 fixed 视口层无裁剪）。 */
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  /** portal 面板容器 ref：useDismiss 的点外豁免（面板 DOM 直挂 body）。 */
  const panelRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  /** 触发钮点击 → 记锚点并切换面板（ToolBtn 回传 MouseEvent）。 */
  function openPanel(
    e: React.MouseEvent<HTMLButtonElement>,
    p: "phrases" | "vkeys" | "more" | "picture",
  ): void {
    setAnchor(e.currentTarget.getBoundingClientRect());
    setPanel(panel === p ? "none" : p);
  }

  // 点外/Escape 关闭弹出面板——协议统一走 useDismiss（R11 D08 唯一出口；
  // 早年不依赖 onMouseLeave——鼠标出界丢输入，Walter R2）
  useDismiss(
    panel !== "none",
    rootRef,
    () => setPanel("none"),
    { trap: true, extraRefs: [panelRef] },
  );

  if (!expanded && !props.fullscreen) {
    return (
      <button
        type="button"
        className={styles.dot}
        title="展开工具栏"
        // 收起时原「收起」钮被卸载，autoFocus 接住焦点防丢 BODY（R11 无障碍）
        autoFocus
        onClick={() => setExpanded(true)}
      >
        <IconChevronDown size={16} />
      </button>
    );
  }

  const isFs = Boolean(props.fullscreen);
  const rttLevel =
    props.rttMs === null || props.rttMs === undefined
      ? "good"
      : props.rttMs < 50
        ? "good"
        : props.rttMs < 150
          ? "fair"
          : "poor";

  return (
    <div className={isFs ? `${styles.bar} ${styles.barFs}` : styles.bar} ref={rootRef}>
      {isFs ? (
        <>
          <div className={styles.fsMeta} title="当前远程设备与实时延迟">
            <span className={styles.fsDevice}>{props.deviceName ?? "远程桌面"}</span>
            {props.routeTag && (
              <span
                title={`当前传输通道：${props.routeTag}`}
                style={{
                  padding: "1px 7px",
                  borderRadius: 999,
                  fontSize: 10.5,
                  background: "rgba(88, 166, 255, 0.18)",
                  color: "#79c0ff",
                  border: "1px solid rgba(88, 166, 255, 0.35)",
                  whiteSpace: "nowrap",
                  maxWidth: 180,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {props.routeTag}
              </span>
            )}
            {props.rttMs !== null && props.rttMs !== undefined && (
              <span className={styles.fsRtt} data-level={rttLevel}>
                <span className={styles.fsDot} aria-hidden="true" />
                {props.rttMs}ms
              </span>
            )}
          </div>
          <Sep />
          {props.onToggleSidebar && (
            <ToolBtn
              icon={<IconSidebar size={15} />}
              label="窗口"
              title="切换显示器、单窗口或打开原生终端"
              onClick={props.onToggleSidebar}
            />
          )}
          {props.windowActions && (
            <>
              <label className={styles.qualityWrap} title="画质：自动=智能自适应；弱网选流畅">
                <IconGauge size={14} className={styles.qualityIcon} />
                <select
                  className={styles.select}
                  value={props.quality}
                  onChange={(e) => props.onQualityChange(e.target.value as Quality)}
                >
                  {(Object.keys(QUALITY_LABEL) as Quality[]).map((q) => (
                    <option key={q} value={q}>
                      {QUALITY_LABEL[q]}
                    </option>
                  ))}
                </select>
              </label>
              {props.onToggleFitNative && (
                <ToolBtn
                  icon={<IconExpand size={15} />}
                  label={props.fitMode === "NATIVE" ? "1:1" : "适应"}
                  title="一键切换等比适应屏 ↔ 1:1 原始像素"
                  active={props.fitMode === "NATIVE"}
                  onClick={props.onToggleFitNative}
                />
              )}
              <ToolBtn
                icon={<IconCamera size={15} />}
                label="截屏"
                title="保存当前远程画面到下载文件夹（Ctrl+Shift+S）"
                onClick={props.onScreenshot}
              />
            </>
          )}
          <ToolBtn
            icon={<IconFolder size={15} />}
            label="文件"
            title="文件传输：发送文件到远端或取回远端文件"
            onClick={props.onFiles}
          />
          {props.onToggleAudio && (
            <button
              type="button"
              className={props.audioOn ? `${styles.fsIconBtn} ${styles.fsIconBtnOn}` : styles.fsIconBtn}
              title={props.audioOn ? "点击关闭远程系统声音" : "点击开启远程系统声音回传（WASAPI 低延迟）"}
              aria-pressed={props.audioOn}
              onClick={props.onToggleAudio}
            >
              {props.audioOn ? "声音开" : "静音"}
            </button>
          )}
          <ToolBtn
            icon={<IconMore size={15} />}
            label="更多"
            title="色彩、只看、录屏、剪贴板、锁屏、安全键、常用语、虚拟按键、隐私屏、画面信息"
            active={panel === "more" || panel === "picture"}
            ariaExpanded={panel === "more"}
            ariaHaspopup="menu"
            onClick={(e) => openPanel(e, "more")}
          />
          <Sep />
          {props.onTogglePin && (
            <button
              type="button"
              className={props.pinned ? `${styles.fsIconBtn} ${styles.fsIconBtnOn}` : styles.fsIconBtn}
              title={props.pinned ? "取消固定（移开鼠标自动隐藏）" : "固定工具栏常显"}
              aria-pressed={props.pinned}
              onClick={props.onTogglePin}
            >
              {props.pinned ? "已固定" : "固定"}
            </button>
          )}
          <button
            type="button"
            className={styles.fsExitBtn}
            title="退出全屏，恢复窗口模式（Ctrl+Shift+F）"
            onClick={props.onFullscreen}
          >
            退出全屏
          </button>
          {props.onDisconnect && (
            <button
              type="button"
              className={styles.fsDisconnectBtn}
              title="断开与该设备的连接"
              onClick={props.onDisconnect}
            >
              断开
            </button>
          )}
        </>
      ) : (
        <>
          {/* 画质是视频流专属控制；终端标签无远端画面，随 windowActions 收口
            （R17：与只看/截屏/录屏同款"不亮假可用性"，漏网自纠） */}
          {props.windowActions && (
            <>
              <label className={styles.qualityWrap} title="画质：自动=智能自适应；弱网选流畅">
                <IconGauge size={15} className={styles.qualityIcon} />
                <select
                  className={styles.select}
                  value={props.quality}
                  onChange={(e) => props.onQualityChange(e.target.value as Quality)}
                >
                  {(Object.keys(QUALITY_LABEL) as Quality[]).map((q) => (
                    <option key={q} value={q}>
                      {QUALITY_LABEL[q]}
                    </option>
                  ))}
                </select>
              </label>
              <ToolBtn
                icon={<IconGauge size={16} />}
                label="色彩"
                title="画面锐化与色彩调节（原色 / 文字锐利 / 鲜艳通透 / 护眼暖色）"
                active={panel === "picture" || picture.preset !== "natural"}
                ariaExpanded={panel === "picture"}
                ariaHaspopup="menu"
                onClick={(e) => openPanel(e, "picture")}
              />
              <Sep />
            </>
          )}
          {props.windowActions && (
            <>
              <ToolBtn
                icon={<IconEye size={16} />}
                label="只看"
                title="只看不控：键鼠不发给远端（Ctrl+Shift+V），即时生效，再点一次恢复"
                active={props.viewOnly}
                onClick={props.onToggleViewOnly}
              />
              <ToolBtn
                icon={<IconCamera size={16} />}
                label="截屏"
                title="保存当前远程画面到下载文件夹（Ctrl+Shift+S）"
                onClick={props.onScreenshot}
              />
              <ToolBtn
                icon={<IconRecord size={16} className={props.recordingOn ? styles.recOn : undefined} />}
                label={props.recordingOn ? "停止" : "录屏"}
                title={props.recordingOn ? "停止录制（存到下载文件夹）" : "录制远程画面（存到下载文件夹）"}
                active={props.recordingOn}
                onClick={props.onRecordToggle}
              />
            </>
          )}
          <ToolBtn
            icon={<IconFolder size={16} />}
            label="文件"
            title="文件传输：发送文件到远端或取回远端文件"
            onClick={props.onFiles}
          />
          <ToolBtn
            icon={<IconLock size={16} />}
            label="锁屏"
            title="远端锁屏（Ctrl+Shift+L，3 秒内再点确认）"
            disabled={props.inputLocked}
            onClick={props.onLockScreen}
          />
          <ToolBtn
            icon={<IconKeyboard size={16} />}
            label="安全键"
            title="向远端发送 Ctrl+Alt+Del（远端卡死时呼出系统安全界面/任务管理器）"
            disabled={props.inputLocked}
            onClick={props.onCtrlAltDel}
          />
          <Sep />
          <ToolBtn
            icon={<IconMore size={16} />}
            label="更多"
            title="常用语、虚拟按键、剪贴板、隐私屏、全屏"
            active={panel === "more"}
            ariaExpanded={panel === "more"}
            ariaHaspopup="menu"
            onClick={(e) => openPanel(e, "more")}
          />
          <button
            type="button"
            className={styles.collapse}
            title="收起工具栏"
            onClick={() => setExpanded(false)}
          >
            <IconChevronUp size={14} />
          </button>
        </>
      )}
      {panel === "phrases" &&
        createPortal(
          <PhrasesPanel
            anchor={anchor}
            panelRef={panelRef}
            onSend={(t) => {
              props.onSendText(t);
              setPanel("none");
            }}
            onClose={() => setPanel("none")}
          />,
          document.body,
        )}
      {panel === "vkeys" &&
        createPortal(
          <VirtualKeysPanel
            anchor={anchor}
            panelRef={panelRef}
            onCombo={(k) => {
              props.onSendCombo(k);
              setPanel("none");
            }}
            onClose={() => setPanel("none")}
          />,
          document.body,
        )}
      {panel === "picture" &&
        createPortal(
          <PicturePanel
            anchor={anchor}
            panelRef={panelRef}
            settings={picture}
            onChange={(next) => setPicture(savePictureSettings(next))}
            onClose={() => setPanel("none")}
          />,
          document.body,
        )}
      {panel === "more" &&
        createPortal(
          <MorePanel
            anchor={anchor}
            panelRef={panelRef}
            {...props}
            advancedMode={advancedMode}
            onPicture={() => setPanel("picture")}
            onPhrases={() => setPanel("phrases")}
            onVkeys={() => setPanel("vkeys")}
            onClose={() => setPanel("none")}
          />,
          document.body,
        )}
    </div>
  );
}

/** 图文双行按钮（图标上、文字下；active 高亮）。 */
function ToolBtn({
  icon,
  label,
  title,
  active,
  disabled,
  onClick,
  ariaExpanded,
  ariaHaspopup,
}: {
  icon: React.ReactNode;
  label: string;
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** 弹出面板触发钮的展开态语义（R11 D14）。 */
  ariaExpanded?: boolean;
  ariaHaspopup?: "menu";
}) {
  const hint = disabled ? `${title}（只看中：恢复控制后可用）` : title;
  return (
    <button
      type="button"
      className={`${styles.toolBtn} ${active ? styles.toolBtnOn : ""}`}
      title={hint}
      disabled={disabled}
      onClick={onClick}
      aria-expanded={ariaExpanded}
      aria-haspopup={ariaHaspopup}
    >
      <span className={styles.toolIcon}>{icon}</span>
      <span className={styles.toolLabel}>{label}</span>
    </button>
  );
}

function Sep() {
  return <span className={styles.sep} />;
}

// ── 更多菜单 ──
/** 面板 fixed 锚定：自动判断工具栏在视口上半区还是下半区——
 * 位于顶部（anchor.top < 视口一半）时向按钮**下方**展开（彻底修复此前在顶部栏点击「色彩/更多/常用语」
 * 被挤压到 56px 窄条无法操作的问题）；位于底部时向上方展开，始终视口内可滚动无裁剪。 */
function panelStyle(anchor: DOMRect | null): React.CSSProperties {
  if (anchor === null) {
    return {};
  }
  const vh = window.innerHeight || 800;
  const vw = window.innerWidth || 1280;
  const right = Math.max(8, vw - anchor.right);
  if (anchor.top < vh / 2) {
    return {
      position: "fixed",
      top: anchor.bottom + 8,
      right,
      maxHeight: Math.max(180, vh - anchor.bottom - 24),
      overflowY: "auto",
    };
  }
  return {
    position: "fixed",
    bottom: vh - anchor.top + 8,
    right,
    maxHeight: Math.max(180, anchor.top - 24),
    overflowY: "auto",
  };
}

function MorePanel(
  props: Props & {
    anchor: DOMRect | null;
    panelRef: React.Ref<HTMLDivElement | null>;
    advancedMode: boolean;
    onPicture: () => void;
    onPhrases: () => void;
    onVkeys: () => void;
    onClose: () => void;
  },
) {
  const isFs = Boolean(props.fullscreen);
  const items: Array<{
    key: string;
    icon: React.ReactNode;
    label: string;
    hint: string;
    active?: boolean;
    disabled?: boolean;
    on: () => void;
  }> = [
    ...(isFs && props.windowActions
      ? [
          {
            key: "picture",
            icon: <IconGauge size={15} />,
            label: "色彩与锐化",
            hint: "原色 / 文字锐利 / 鲜艳通透 / 护眼暖色",
            on: props.onPicture,
          },
          {
            key: "viewOnly",
            icon: <IconEye size={15} />,
            label: props.viewOnly ? "恢复控制" : "只看模式",
            hint: "键鼠停发 · Ctrl+Shift+V",
            active: props.viewOnly,
            on: props.onToggleViewOnly,
          },
          {
            key: "record",
            icon: <IconRecord size={15} className={props.recordingOn ? styles.recOn : undefined} />,
            label: props.recordingOn ? "停止录屏" : "开始录屏",
            hint: "保存到下载文件夹",
            active: props.recordingOn,
            on: props.onRecordToggle,
          },
        ]
      : []),
    ...(isFs
      ? [
          {
            key: "lock",
            icon: <IconLock size={15} />,
            label: "远端锁屏",
            hint: props.inputLocked ? "只看中：恢复控制后可用" : "Ctrl+Shift+L（3秒内再点确认）",
            disabled: props.inputLocked,
            on: props.onLockScreen,
          },
          {
            key: "cad",
            icon: <IconKeyboard size={15} />,
            label: "安全键 / 任务管理器",
            hint: props.inputLocked ? "只看中：恢复控制后可用" : "Ctrl+Alt+Del / Ctrl+Shift+Esc",
            disabled: props.inputLocked,
            on: props.onCtrlAltDel,
          },
        ]
      : []),
    {
      key: "phrases",
      icon: <IconMessage size={15} />,
      label: "常用语",
      hint: props.inputLocked ? "只看中：恢复控制后可用" : "常用短语一键发送",
      disabled: props.inputLocked,
      on: props.onPhrases,
    },
    {
      key: "vkeys",
      icon: <IconKeyboard size={15} />,
      label: "虚拟按键",
      hint: props.inputLocked ? "只看中：恢复控制后可用" : "组合键 / 特殊键",
      disabled: props.inputLocked,
      on: props.onVkeys,
    },
    // 剪贴板走窗口组控制器，终端标签下不可用（交互#5：不亮假按钮）
    ...(props.windowActions
      ? [
          {
            key: "copyTo",
            icon: <IconClipboardOut size={15} />,
            label: "发送剪贴板",
            hint: "本机文字 → 远端（Ctrl+Shift+X）",
            on: props.onCopyToRemote,
          },
          {
            key: "copyFrom",
            icon: <IconClipboardIn size={15} />,
            label: "取回剪贴板",
            hint: "远端文字 → 本机（Ctrl+Shift+C）",
            on: props.onCopyFromRemote,
          },
        ]
      : []),
    {
      key: "privacy",
      icon: props.privacyOn ? <IconEye size={15} /> : <IconEyeOff size={15} />,
      label: props.privacyOn ? "关闭隐私屏" : "隐私屏",
      hint: props.privacyOn ? "恢复对方屏幕显示" : "对方屏幕变黑，操作照常",
      active: props.privacyOn,
      on: () => props.onPrivacyToggle(!props.privacyOn),
    },
    {
      key: "hud",
      icon: <IconInfo size={15} />,
      label: "画面信息",
      hint: "常显指标 · Ctrl+Shift+H",
      active: props.hudVisible,
      on: props.onToggleHud,
    },
    ...(props.advancedMode && props.onOpenLab
      ? [
          {
            key: "lab",
            icon: <IconLab size={15} />,
            label: "极客实验室",
            hint: "高级模式 · 热调码率/选路/FEC/弱网模拟",
            on: props.onOpenLab,
          },
        ]
      : []),
    {
      key: "fullscreen",
      icon: <IconExpand size={15} />,
      label: isFs ? "退出全屏" : "全屏",
      hint: "全屏切换 · Ctrl+Shift+F",
      on: props.onFullscreen,
    },
    {
      key: "shortcuts",
      icon: <IconKeyboard size={15} />,
      label: "快捷键",
      hint: "速查卡 · 也可随时按 ?",
      on: props.onShortcuts,
    },
  ];
  return (
    <div ref={props.panelRef} className={styles.panel} style={panelStyle(props.anchor)} role="menu" aria-label="更多操作">
      <b className={styles.panelTitle}>更多操作</b>
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          className={`${styles.moreItem} ${it.active ? styles.moreItemOn : ""}`}
          disabled={it.disabled}
          onClick={() => {
            if (it.disabled) {
              return;
            }
            it.on();
            if (it.key === "phrases" || it.key === "vkeys") {
              return; // 面板切换由对应 panel 接管
            }
            props.onClose();
          }}
        >
          <span className={styles.moreIcon}>{it.icon}</span>
          <span className={styles.moreText}>
            <span className={styles.moreLabel}>{it.label}</span>
            <span className={styles.moreHint}>{it.hint}</span>
          </span>
        </button>
      ))}
      {/*
       * 虚拟屏档位组（T-044 一期控制端接线）：仅当虚拟屏存在时显示——
       * 换档即时生效（Agent 换档不掉线，关键帧自然跟上新尺寸）；失败时
       * 显示失败原因行。放更多菜单 = 低频操作定位。
       */}
      {props.vdisplay !== null && (
        <div className={styles.vdisplayRow} role="group" aria-label="虚拟屏宽度">
          <span className={styles.vdisplayLabel}>
            虚拟屏 {props.vdisplay.width}×{props.vdisplay.height}
          </span>
          <span className={styles.vdisplayBtns}>
            {[540, 720, 900, 1080].map((w) => (
              <button
                key={w}
                type="button"
                className={`${styles.vdisplayBtn} ${props.vdisplay?.width === w ? styles.vdisplayBtnOn : ""}`}
                onClick={() => props.onDisplayWidth(w)}
              >
                {w}
                {"px"}
              </button>
            ))}
          </span>
        </div>
      )}
      {props.vdisplayError !== null && (
        <p className={styles.vdisplayErr} role="alert">
          虚拟屏：{props.vdisplayError}
        </p>
      )}
      <button type="button" className={styles.closeRow} onClick={props.onClose}>
        <IconClose size={13} /> 关闭菜单
      </button>
    </div>
  );
}

// ── 常用语面板 ──
/** 自定义条目行：发送按钮 + 删除小钮（同级兄弟，避免嵌套可交互）。 */
function CustomPhraseRow({
  text,
  onSend,
  onRemove,
}: {
  text: string;
  onSend: (t: string) => void;
  onRemove: (t: string) => void;
}) {
  return (
    <span className={styles.phraseRow} role="presentation">
      <button
        type="button"
        className={styles.panelItem}
        onClick={() => onSend(text)}
      >
        {text}
      </button>
      <button
        type="button"
        className={styles.phraseDel}
        aria-label={`删除常用语「${text}」`}
        title="删除该常用语"
        onClick={() => onRemove(text)}
      >
        ×
      </button>
    </span>
  );
}

function PhrasesPanel({
  anchor,
  panelRef,
  onSend,
  onClose,
}: {
  anchor: DOMRect | null;
  panelRef: React.Ref<HTMLDivElement | null>;
  onSend: (t: string) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState<readonly string[]>(readCustomPhrases);
  const [input, setInput] = useState("");

  const add = () => {
    const text = input.trim();
    if (text.length === 0) {
      return;
    }
    const next = [...custom, text].slice(-PHRASES_MAX);
    setCustom(next);
    saveCustomPhrases(next);
    setInput("");
  };

  const remove = (text: string) => {
    const next = custom.filter((p) => p !== text);
    setCustom(next);
    saveCustomPhrases(next);
  };

  return (
    <div ref={panelRef} className={styles.panel} style={panelStyle(anchor)} role="menu" aria-label="常用语">
      <b className={styles.panelTitle}>常用语（点击发送到远端）</b>
      {PHRASE_DEFAULTS.map((text) => (
        <button
          key={text}
          type="button"
          className={styles.panelItem}
          onClick={() => {
            onSend(text);
            onClose();
          }}
        >
          {text}
        </button>
      ))}
      {custom.map((text) => (
        <CustomPhraseRow
          key={text}
          text={text}
          onSend={(t) => {
            onSend(t);
            onClose();
          }}
          onRemove={remove}
        />
      ))}
      <div className={styles.panelAdd}>
        <input
          value={input}
          placeholder="新短语…"
          aria-label="新增常用短语"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <button type="button" onClick={add}>
          添加
        </button>
      </div>
      <span className={styles.panelHint}>
        内置 5 条不可删；自定义短语可点 × 删除（与设置页同步）
      </span>
    </div>
  );
}

// ── 虚拟按键面板 ──
function VirtualKeysPanel({
  anchor,
  panelRef,
  onCombo,
  onClose,
}: {
  anchor: DOMRect | null;
  panelRef: React.Ref<HTMLDivElement | null>;
  onCombo: (k: string[]) => void;
  onClose: () => void;
}) {
  const [mods, setMods] = useState<Set<string>>(new Set());
  const toggle = (m: string) =>
    setMods((prev) => {
      const n = new Set(prev);
      if (n.has(m)) {
        n.delete(m);
      } else {
        n.add(m);
      }
      return n;
    });

  const send = (...keys: string[]) => {
    onCombo([...mods, ...keys]);
    setMods(new Set()); // 发送后清修饰键，防下次误发（Walter R2）
  };

  const SPECIAL: Array<[string, string]> = [
    ["Tab", "Tab"],
    ["Esc", "Escape"],
    ["Enter", "Enter"],
    ["⌫", "Backspace"],
    ["Del", "Delete"],
    ["Home", "Home"],
    ["End", "End"],
    ["PgUp", "PageUp"],
    ["PgDn", "PageDown"],
    ["↑", "ArrowUp"],
    ["↓", "ArrowDown"],
    ["←", "ArrowLeft"],
    ["→", "ArrowRight"],
  ];
  const FKEYS = Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, `F${i + 1}`] as [string, string]);
  const MEDIA: Array<[string, string]> = [
    ["声音+", "VolumeUp"],
    ["声音-", "VolumeDown"],
    ["静音", "VolumeMute"],
    ["播放", "MediaPlayPause"],
  ];
  const SYSTEM: Array<[string, string]> = [
    ["Win", "MetaLeft"],
    ["Win+D", "WinD"],
    ["Alt+Tab", "AltTab"],
  ];

  return (
    <div ref={panelRef} className={`${styles.panel} ${styles.panelWide}`} style={panelStyle(anchor)} role="menu" aria-label="虚拟按键">
      <b className={styles.panelTitle}>虚拟按键（先点修饰键组合，再点目标键）</b>
      <div className={styles.modsRow}>
        {["Ctrl", "Alt", "Shift", "Win"].map((m) => (
          <button
            key={m}
            type="button"
            className={`${styles.modBtn} ${mods.has(m) ? styles.modOn : ""}`}
            onClick={() => toggle(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <div className={styles.keysGrid}>
        {SPECIAL.map(([l, c]) => (
          <button key={c} type="button" className={styles.keyBtn} onClick={() => send(c)}>
            {l}
          </button>
        ))}
      </div>
      <div className={styles.keysGrid}>
        {FKEYS.map(([l, c]) => (
          <button key={c} type="button" className={styles.keyBtn} onClick={() => send(c)}>
            {l}
          </button>
        ))}
      </div>
      <div className={styles.keysGrid}>
        {MEDIA.map(([l, c]) => (
          <button key={c} type="button" className={styles.keyBtn} onClick={() => send(c)}>
            {l}
          </button>
        ))}
        {SYSTEM.map(([l, c]) => (
          <button key={c} type="button" className={styles.keyBtn} onClick={() => send(c)}>
            {l}
          </button>
        ))}
      </div>
      <KeycapShortcutBar onSendCombo={(keys) => onCombo(keys)} />
      <button
        type="button"
        className={styles.closeRow}
        onClick={onClose}
        title="关闭面板"
      >
        <IconClose size={13} /> 关闭
      </button>
    </div>
  );
}

/** 画面与色彩实时调优面板（小白一键预设 + 高级模式精细滑块）。 */
function PicturePanel({
  anchor,
  panelRef,
  settings,
  onChange,
  onClose,
}: {
  anchor: DOMRect | null;
  panelRef: React.RefObject<HTMLDivElement | null>;
  settings: PictureSettings;
  onChange: (next: PictureSettings) => void;
  onClose: () => void;
}) {
  const [showSliders, setShowSliders] = useState(
    () => loadAdvancedMode() || settings.preset === "custom",
  );

  const applyPreset = (p: Exclude<PicturePreset, "custom">) => {
    onChange({ ...PICTURE_PRESETS[p] });
  };

  const patch = (partial: Partial<PictureSettings>) => {
    onChange({ ...settings, ...partial, preset: "custom" });
  };

  return (
    <div
      ref={panelRef}
      className={`${styles.panel} ${styles.picturePanel}`}
      style={panelStyle(anchor)}
      role="menu"
      aria-label="画面与色彩调节"
    >
      <div className={styles.pictureHeader}>
        <b className={styles.panelTitle}>画面与色彩</b>
        <button
          type="button"
          className={styles.pictureLinkBtn}
          onClick={() => onChange({ ...DEFAULT_PICTURE_SETTINGS })}
          title="恢复默认原色设置"
        >
          恢复原色
        </button>
      </div>
      <div className={styles.picturePresets}>
        {(Object.keys(PICTURE_PRESET_LABEL) as Array<Exclude<PicturePreset, "custom">>).map((p) => (
          <button
            key={p}
            type="button"
            className={`${styles.picturePresetBtn} ${settings.preset === p ? styles.picturePresetOn : ""}`}
            onClick={() => applyPreset(p)}
          >
            {PICTURE_PRESET_LABEL[p]}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={styles.pictureToggleBtn}
        onClick={() => setShowSliders((v: boolean) => !v)}
      >
        {showSliders ? "收起精细微调" : "展开精细微调（锐化 / 对比度 / 饱和度）"}
      </button>
      {showSliders && (
        <div className={styles.pictureSliders}>
          <label className={styles.pictureSliderRow}>
            <span>文字锐化</span>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.sharpness}
              onChange={(e) => patch({ sharpness: Number(e.currentTarget.value) })}
            />
            <span className={styles.pictureVal}>{settings.sharpness}%</span>
          </label>
          <label className={styles.pictureSliderRow}>
            <span>对比度</span>
            <input
              type="range"
              min={80}
              max={120}
              value={settings.contrast}
              onChange={(e) => patch({ contrast: Number(e.currentTarget.value) })}
            />
            <span className={styles.pictureVal}>{settings.contrast}%</span>
          </label>
          <label className={styles.pictureSliderRow}>
            <span>饱和度</span>
            <input
              type="range"
              min={80}
              max={130}
              value={settings.saturation}
              onChange={(e) => patch({ saturation: Number(e.currentTarget.value) })}
            />
            <span className={styles.pictureVal}>{settings.saturation}%</span>
          </label>
          <label className={styles.pictureSliderRow}>
            <span>亮度</span>
            <input
              type="range"
              min={80}
              max={120}
              value={settings.brightness}
              onChange={(e) => patch({ brightness: Number(e.currentTarget.value) })}
            />
            <span className={styles.pictureVal}>{settings.brightness}%</span>
          </label>
          <label className={styles.pictureSliderRow}>
            <span>护眼暖色</span>
            <input
              type="range"
              min={0}
              max={40}
              value={settings.warmth}
              onChange={(e) => patch({ warmth: Number(e.currentTarget.value) })}
            />
            <span className={styles.pictureVal}>{settings.warmth}%</span>
          </label>
        </div>
      )}
      <button
        type="button"
        className={styles.closeRow}
        onClick={onClose}
        title="关闭面板"
      >
        <IconClose size={13} /> 关闭
      </button>
    </div>
  );
}
