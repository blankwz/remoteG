/**
 * 网易 UU 远程 iOS 风格控制中心 + 三态悬浮球（零 Emoji · 全线性 SVG 图标）。
 */
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Quality } from "../../session/FloatingToolbar";
import { triggerHaptic } from "../ios";
import type { UuControlMode } from "../MobileTouchOverlay";
import {
  IconClipboard,
  IconDesktop,
  IconDrag,
  IconEye,
  IconEyeOff,
  IconFolderTransfer,
  IconKeyboard,
  IconLock,
  IconPlus,
  IconPointer,
  IconReset,
  IconScreenFit,
  IconTerminal,
  IconTouch,
  IconTrackpad,
  IconUnlock,
  IconVolumeOff,
  IconVolumeOn,
  IconWindow,
} from "./UuIcons";
import styles from "./UuControlCenter.module.css";

export interface UuRemoteWindowItem {
  id: string;
  title: string;
  process?: string;
}

type MenuCategory = "control" | "display" | "tools" | "peripherals" | "more";

export interface UuSessionTabItem {
  id: string;
  title: string;
  kind: "desktop" | "window" | "term";
}

export interface UuControlCenterProps {
  deviceName: string | null;
  routeTag?: string | null;
  tabs: UuSessionTabItem[];
  activeTabId: string | null;
  remoteWindows: UuRemoteWindowItem[];
  onSelectTab: (id: string) => void;
  onOpenRemoteWindow: (win: UuRemoteWindowItem) => void;
  onRefreshWindows: () => void;

  controlMode: UuControlMode;
  onChangeControlMode: (mode: UuControlMode) => void;
  showVirtualMouse: boolean;
  onToggleVirtualMouse: () => void;
  sensitivity: number;
  onChangeSensitivity: (v: number) => void;
  deckOpen: boolean;
  onToggleDeck: () => void;
  keyboardOpen: boolean;
  onToggleKeyboard: () => void;
  onSendCombo: (keys: string[]) => void;

  quality: Quality;
  onSelectQuality: (q: Quality) => void;
  zoomScale: number;
  onSetZoomScale: (scale: number) => void;
  onResetZoom: () => void;
  canvasLocked: boolean;
  onToggleCanvasLocked: () => void;
  privacyOn: boolean;
  onTogglePrivacy: () => void;
  onFitMobileDisplay?: () => void;

  audioOn: boolean;
  onToggleAudio: () => void;
  onOpenTerm: () => void;
  onOpenFiles: () => void;
  onSendClipboard: () => void;
  onPullClipboard: () => void;
  onBackDevices: () => void;
}

const COMBO_PRESETS: readonly { label: string; keys: string[] }[] = [
  { label: "Alt+Tab", keys: ["Alt", "Tab"] },
  { label: "Win+D", keys: ["Meta", "d"] },
  { label: "Ctrl+C", keys: ["Control", "c"] },
  { label: "Ctrl+V", keys: ["Control", "v"] },
  { label: "Esc", keys: ["Escape"] },
  { label: "任务管理", keys: ["Control", "Shift", "Escape"] },
  { label: "锁屏", keys: ["Meta", "l"] },
  { label: "截屏", keys: ["Meta", "Shift", "s"] },
];

export function UuControlCenter(props: UuControlCenterProps) {
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState<MenuCategory>("control");
  const [winPickerOpen, setWinPickerOpen] = useState(false);
  const [showStatusPill, setShowStatusPill] = useState(true);
  const [hideBallInFullscreen, setHideBallInFullscreen] = useState(false);
  const [docked, setDocked] = useState(false);

  const [pos, setPos] = useState<{ side: "left" | "right"; topPct: number }>({
    side: "right",
    topPct: 62,
  });
  const dragRef = useRef<{ startX: number; startY: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (open || hideBallInFullscreen) {
      setDocked(false);
      return undefined;
    }
    setDocked(false);
    const t = window.setTimeout(() => setDocked(true), 3000);
    return () => window.clearTimeout(t);
  }, [open, hideBallInFullscreen, pos.side, pos.topPct]);

  const onBallDown = (e: PointerEvent<HTMLButtonElement>) => {
    setDocked(false);
    dragRef.current = { startX: e.clientX, startY: e.clientY, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onBallMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 10) {
      d.moved = true;
      const h = Math.max(window.innerHeight, 300);
      const topPct = Math.max(14, Math.min(82, (e.clientY / h) * 100));
      const side = e.clientX < window.innerWidth / 2 ? "left" : "right";
      setPos({ side, topPct });
    }
  };

  const onBallUp = () => {
    const wasDrag = dragRef.current?.moved ?? false;
    dragRef.current = null;
    if (!wasDrag) {
      triggerHaptic("light");
      setOpen((v) => !v);
    }
  };

  const activeTab = props.tabs.find((t) => t.id === props.activeTabId);

  return (
    <>
      {showStatusPill && !open && (
        <button
          type="button"
          className={styles.statusPill}
          aria-label="打开控制中心"
          onClick={() => {
            triggerHaptic("light");
            setOpen(true);
          }}
        >
          <span className={styles.statusDot} aria-hidden="true" />
          <span>{activeTab?.title || props.deviceName || "远程桌面"}</span>
          {props.routeTag && <span style={{ color: "#69b1ff" }}>· {props.routeTag}</span>}
          {props.controlMode === "view" && <span style={{ color: "#fbbf24" }}>· 观看</span>}
        </button>
      )}

      {hideBallInFullscreen && !open ? (
        <button
          type="button"
          className={styles.edgeHandle}
          aria-label="唤回控制悬浮球"
          onClick={() => {
            triggerHaptic("light");
            setHideBallInFullscreen(false);
            setOpen(true);
          }}
        >
          <span className={styles.edgeBar} />
        </button>
      ) : (
        <div
          className={`${styles.ballWrap} ${
            pos.side === "right"
              ? docked
                ? styles.ballDockedRight
                : styles.ballRight
              : docked
                ? styles.ballDockedLeft
                : styles.ballLeft
          }`}
          style={{ top: `${pos.topPct}%` }}
        >
          <button
            type="button"
            className={styles.ball}
            aria-label="远程控制悬浮球"
            aria-expanded={open}
            onPointerDown={onBallDown}
            onPointerMove={onBallMove}
            onPointerUp={onBallUp}
          >
            {open ? "×" : "UU"}
          </button>
        </div>
      )}

      {open && (
        <div
          className={styles.mask}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <section className={styles.drawer} role="dialog" aria-label="远程控制中心">
            <div className={styles.grabber} />

            <div className={styles.header}>
              <div className={styles.headerMeta}>
                <b>{props.deviceName || "远端电脑"}</b>
                <span>
                  {props.routeTag || "加密直连"} · 缩放 {props.zoomScale.toFixed(1)}×
                </span>
              </div>
              <button
                type="button"
                className={styles.exitBtn}
                onClick={() => {
                  triggerHaptic("medium");
                  setOpen(false);
                  props.onBackDevices();
                }}
              >
                断开返回
              </button>
            </div>

            <div className={styles.winStrip} role="tablist" aria-label="屏幕与窗口切换">
              {props.tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={t.id === props.activeTabId}
                  className={
                    t.id === props.activeTabId
                      ? `${styles.winTab} ${styles.winTabActive}`
                      : styles.winTab
                  }
                  style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                  onClick={() => {
                    triggerHaptic("light");
                    props.onSelectTab(t.id);
                    setOpen(false);
                  }}
                >
                  {t.kind === "desktop" ? (
                    <IconDesktop size={13} />
                  ) : t.kind === "term" ? (
                    <IconTerminal size={13} />
                  ) : (
                    <IconWindow size={13} />
                  )}
                  <span>{t.title}</span>
                </button>
              ))}
              <button
                type="button"
                className={`${styles.winTab} ${styles.winTabAdd}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                onClick={() => {
                  const next = !winPickerOpen;
                  setWinPickerOpen(next);
                  if (next) props.onRefreshWindows();
                }}
              >
                <IconPlus size={13} />
                <span>添窗口</span>
              </button>
            </div>

            {winPickerOpen && (
              <div className={styles.winPicker} aria-label="选择要专注打开的远端窗口">
                {props.remoteWindows.length === 0 ? (
                  <div style={{ fontSize: 12, color: "#8b9ab2", padding: 6 }}>
                    暂无独立窗口列表，可继续使用完整桌面或点下方「原生终端」。
                  </div>
                ) : (
                  props.remoteWindows.slice(0, 12).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      className={styles.winPickRow}
                      onClick={() => {
                        props.onOpenRemoteWindow(w);
                        setWinPickerOpen(false);
                        setOpen(false);
                      }}
                    >
                      <span>{w.title || w.process || `窗口 ${w.id}`}</span>
                      <span style={{ color: "#69b1ff" }}>专注打开 ›</span>
                    </button>
                  ))
                )}
              </div>
            )}

            <div className={styles.catTabs} role="tablist" aria-label="控制中心分类">
              {(
                [
                  ["control", "操作"],
                  ["display", "画面"],
                  ["tools", "工具"],
                  ["peripherals", "外设"],
                  ["more", "更多"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={cat === id}
                  className={cat === id ? `${styles.catBtn} ${styles.catBtnActive}` : styles.catBtn}
                  onClick={() => {
                    triggerHaptic("light");
                    setCat(id);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {cat === "control" && (
              <>
                <div className={styles.seg3}>
                  <button
                    type="button"
                    className={
                      props.controlMode === "trackpad"
                        ? `${styles.tileBtn} ${styles.tileBtnOn}`
                        : styles.tileBtn
                    }
                    onClick={() => props.onChangeControlMode("trackpad")}
                  >
                    <IconPointer size={18} />
                    <span>指针模式</span>
                  </button>
                  <button
                    type="button"
                    className={
                      props.controlMode === "direct"
                        ? `${styles.tileBtn} ${styles.tileBtnOn}`
                        : styles.tileBtn
                    }
                    onClick={() => props.onChangeControlMode("direct")}
                  >
                    <IconTouch size={18} />
                    <span>触控模式</span>
                  </button>
                  <button
                    type="button"
                    className={
                      props.controlMode === "view"
                        ? `${styles.tileBtn} ${styles.tileBtnOn}`
                        : styles.tileBtn
                    }
                    onClick={() => props.onChangeControlMode("view")}
                  >
                    <IconEye size={18} />
                    <span>观看模式</span>
                  </button>
                </div>

                <div className={styles.seg3}>
                  <button
                    type="button"
                    className={
                      props.showVirtualMouse
                        ? `${styles.tileBtn} ${styles.tileBtnOn}`
                        : styles.tileBtn
                    }
                    onClick={props.onToggleVirtualMouse}
                  >
                    <IconDrag size={18} />
                    <span>虚拟鼠标键</span>
                  </button>
                  <button
                    type="button"
                    className={
                      props.deckOpen ? `${styles.tileBtn} ${styles.tileBtnOn}` : styles.tileBtn
                    }
                    onClick={() => {
                      props.onToggleDeck();
                      setOpen(false);
                    }}
                  >
                    <IconTrackpad size={18} />
                    <span>分屏底座</span>
                  </button>
                  <button
                    type="button"
                    className={
                      props.keyboardOpen ? `${styles.tileBtn} ${styles.tileBtnOn}` : styles.tileBtn
                    }
                    onClick={() => {
                      props.onToggleKeyboard();
                      setOpen(false);
                    }}
                  >
                    <IconKeyboard size={18} />
                    <span>虚拟键盘</span>
                  </button>
                </div>

                <div className={styles.rowBox}>
                  <span>指针灵敏度</span>
                  <input
                    type="range"
                    min="8"
                    max="30"
                    value={Math.round(props.sensitivity * 10)}
                    onChange={(e) => props.onChangeSensitivity(Number(e.target.value) / 10)}
                  />
                  <span style={{ fontFamily: "ui-monospace, monospace" }}>
                    {props.sensitivity.toFixed(1)}×
                  </span>
                </div>

                <div className={styles.seg4}>
                  {COMBO_PRESETS.map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      className={styles.miniBtn}
                      onClick={() => {
                        triggerHaptic("light");
                        props.onSendCombo(c.keys);
                      }}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            {cat === "display" && (
              <>
                <div className={styles.seg4}>
                  {(
                    [
                      ["high", "原画4K"],
                      ["auto", "自动"],
                      ["medium", "均衡"],
                      ["low", "流畅"],
                    ] as const
                  ).map(([q, label]) => (
                    <button
                      key={q}
                      type="button"
                      className={
                        props.quality === q
                          ? `${styles.tileBtn} ${styles.tileBtnOn}`
                          : styles.tileBtn
                      }
                      onClick={() => props.onSelectQuality(q)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className={styles.rowBox}>
                  <span>缩放</span>
                  <input
                    type="range"
                    min="100"
                    max="400"
                    value={Math.round(props.zoomScale * 100)}
                    disabled={props.canvasLocked}
                    onChange={(e) => props.onSetZoomScale(Number(e.target.value) / 100)}
                  />
                  <button type="button" className={styles.miniBtn} onClick={props.onResetZoom}>
                    1.0×
                  </button>
                  <button
                    type="button"
                    className={
                      props.canvasLocked
                        ? `${styles.miniBtn} ${styles.miniBtnOn}`
                        : styles.miniBtn
                    }
                    style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                    onClick={props.onToggleCanvasLocked}
                  >
                    {props.canvasLocked ? <IconLock size={12} /> : <IconUnlock size={12} />}
                    <span>{props.canvasLocked ? "已锁" : "锁画布"}</span>
                  </button>
                </div>

                <div className={styles.seg3}>
                  {props.onFitMobileDisplay && (
                    <button
                      type="button"
                      className={styles.tileBtn}
                      onClick={() => {
                        props.onFitMobileDisplay?.();
                        setOpen(false);
                      }}
                    >
                      <IconScreenFit size={18} />
                      <span>适配手机宽</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={
                      props.privacyOn ? `${styles.tileBtn} ${styles.tileBtnOn}` : styles.tileBtn
                    }
                    onClick={props.onTogglePrivacy}
                  >
                    <IconEyeOff size={18} />
                    <span>被控黑屏</span>
                  </button>
                  <button
                    type="button"
                    className={styles.tileBtn}
                    onClick={() => {
                      props.onResetZoom();
                      setOpen(false);
                    }}
                  >
                    <IconReset size={18} />
                    <span>重置视口</span>
                  </button>
                </div>
              </>
            )}

            {cat === "tools" && (
              <div className={styles.seg3}>
                <button
                  type="button"
                  className={styles.tileBtn}
                  onClick={() => {
                    props.onOpenFiles();
                    setOpen(false);
                  }}
                >
                  <IconFolderTransfer size={18} />
                  <span>文件传输</span>
                </button>
                <button
                  type="button"
                  className={styles.tileBtn}
                  onClick={() => {
                    props.onOpenTerm();
                    setOpen(false);
                  }}
                >
                  <IconTerminal size={18} />
                  <span>原生终端</span>
                </button>
                <button
                  type="button"
                  className={
                    props.audioOn ? `${styles.tileBtn} ${styles.tileBtnOn}` : styles.tileBtn
                  }
                  onClick={props.onToggleAudio}
                >
                  {props.audioOn ? <IconVolumeOn size={18} /> : <IconVolumeOff size={18} />}
                  <span>远端声音</span>
                </button>
                <button
                  type="button"
                  className={styles.tileBtn}
                  onClick={() => {
                    props.onSendClipboard();
                    setOpen(false);
                  }}
                >
                  <IconClipboard size={18} />
                  <span>发剪贴板</span>
                </button>
                <button
                  type="button"
                  className={styles.tileBtn}
                  onClick={() => {
                    props.onPullClipboard();
                    setOpen(false);
                  }}
                >
                  <IconClipboard size={18} />
                  <span>取剪贴板</span>
                </button>
              </div>
            )}

            {cat === "peripherals" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12, color: "#cbd5e1" }}>
                <div className={styles.rowBox}>
                  <span>iPad 妙控键盘 / 蓝牙鼠标</span>
                  <span style={{ color: "#4ade80" }}>已启用间接指针</span>
                </div>
                <div className={styles.rowBox} style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                  <b style={{ color: "#93c5fd" }}>手势速查</b>
                  <span>单指轻点 = 左键单击 · 快速两下 = 双击</span>
                  <span>单指长按 0.35s 滑动 = 按住左键拖窗口 / 框选</span>
                  <span>双指轻点 = 右键 · 双指平行滑 = 滚轮 · 双指捏合 = 缩放</span>
                  <span>三指轻点 = 快速呼出 / 收起键盘</span>
                </div>
              </div>
            )}

            {cat === "more" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div className={styles.rowBox}>
                  <span>显示左上角状态浮窗</span>
                  <button
                    type="button"
                    className={
                      showStatusPill ? `${styles.miniBtn} ${styles.miniBtnOn}` : styles.miniBtn
                    }
                    onClick={() => setShowStatusPill((v) => !v)}
                  >
                    {showStatusPill ? "已开启" : "已关闭"}
                  </button>
                </div>
                <div className={styles.rowBox}>
                  <span>全屏隐藏悬浮球（退化为侧边细条）</span>
                  <button
                    type="button"
                    className={
                      hideBallInFullscreen
                        ? `${styles.miniBtn} ${styles.miniBtnOn}`
                        : styles.miniBtn
                    }
                    onClick={() => {
                      const next = !hideBallInFullscreen;
                      setHideBallInFullscreen(next);
                      if (next) setOpen(false);
                    }}
                  >
                    {hideBallInFullscreen ? "已隐藏" : "隐藏"}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
