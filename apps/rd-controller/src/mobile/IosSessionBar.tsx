/**
 * iOS / 移动端顶部极简会话状态胶囊（对标 Moonlight-iOS + RustDesk Mobile）。
 *
 * - 居中悬浮于安全区下方，磨砂半透明不遮挡远程画面；
 * - 实时展示设备名、当前链路标签与缩放倍率；
 * - 一键直达最高频的 4 个动作：触控板/直触切换、分屏底座、快捷键盘条、返回设备页；
 * - 支持一键折叠为极小状态点，给 4K/120Hz 远程桌面让出 100% 视野。
 */
import { useState } from "react";
import { triggerHaptic } from "./ios";
import type { MobileInputMode } from "./trackpad";
import styles from "./IosSessionBar.module.css";

export interface IosSessionBarProps {
  deviceName: string | null;
  routeTag?: string | null;
  inputMode: MobileInputMode;
  deckOpen: boolean;
  keyboardOpen: boolean;
  zoomScale: number;
  onToggleInputMode: () => void;
  onToggleDeck: () => void;
  onToggleKeyboard: () => void;
  onResetZoom: () => void;
  onBackDevices: () => void;
}

export function IosSessionBar({
  deviceName,
  routeTag,
  inputMode,
  deckOpen,
  keyboardOpen,
  zoomScale,
  onToggleInputMode,
  onToggleDeck,
  onToggleKeyboard,
  onResetZoom,
  onBackDevices,
}: IosSessionBarProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (collapsed) {
    return (
      <div className={styles.wrap}>
        <button
          type="button"
          className={styles.collapsedPill}
          aria-label="展开移动端会话状态栏"
          onClick={() => {
            triggerHaptic("light");
            setCollapsed(false);
          }}
        >
          <span className={styles.dot} aria-hidden="true" />
          <span>{deviceName || "远程桌面"}</span>
          <span>▾</span>
        </button>
      </div>
    );
  }

  return (
    <div className={styles.wrap} role="toolbar" aria-label="移动端会话快捷栏">
      <div className={styles.pill}>
        <button
          type="button"
          className={`${styles.btn} ${styles.btnExit}`}
          aria-label="返回设备列表"
          onClick={() => {
            triggerHaptic("medium");
            onBackDevices();
          }}
        >
          ←
        </button>

        <span className={styles.dot} aria-hidden="true" />
        <span className={styles.meta} title={deviceName || "远程桌面"}>
          {deviceName || "远程桌面"}
        </span>

        {routeTag && <span className={styles.routeBadge}>{routeTag}</span>}

        {zoomScale > 1.05 && (
          <button
            type="button"
            className={styles.btn}
            aria-label="重置画面缩放"
            onClick={() => {
              triggerHaptic("light");
              onResetZoom();
            }}
          >
            {zoomScale.toFixed(1)}×
          </button>
        )}

        <button
          type="button"
          className={
            inputMode === "trackpad" ? `${styles.btn} ${styles.btnActive}` : styles.btn
          }
          aria-pressed={inputMode === "trackpad"}
          aria-label={inputMode === "trackpad" ? "当前触控板模式，点击切直触" : "当前直触模式，点击切触控板"}
          onClick={() => {
            triggerHaptic("light");
            onToggleInputMode();
          }}
        >
          {inputMode === "trackpad" ? "触控板" : "直触"}
        </button>

        <button
          type="button"
          className={deckOpen ? `${styles.btn} ${styles.btnActive}` : styles.btn}
          aria-pressed={deckOpen}
          aria-label="切换分屏触控底座"
          onClick={() => {
            triggerHaptic("light");
            onToggleDeck();
          }}
        >
          底座
        </button>

        <button
          type="button"
          className={keyboardOpen ? `${styles.btn} ${styles.btnActive}` : styles.btn}
          aria-pressed={keyboardOpen}
          aria-label="切换快捷键盘条"
          onClick={() => {
            triggerHaptic("light");
            onToggleKeyboard();
          }}
        >
          键盘
        </button>

        <button
          type="button"
          className={styles.btn}
          aria-label="收起移动端会话状态栏"
          onClick={() => {
            triggerHaptic("light");
            setCollapsed(true);
          }}
        >
          ▴
        </button>
      </div>
    </div>
  );
}
