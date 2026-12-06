/**
 * 移动端竖屏独立触控底座（借鉴 OpenScreens `TrackpadDeck+iOS.swift`）。
 *
 * 将屏幕下半部分变为笔记本式触控板 + 快捷功能键 + 左/右键大按钮，
 * 上半屏远程画面 100% 不被手指遮挡，特别适合 iPhone 竖屏操控 16:9 / 4K 桌面。
 */
import { useRef, type TouchEvent } from "react";
import { mouseButton, mouseMove, mouseWheel } from "../api/input";
import { applyPointerDelta, type TrackpadCursor } from "./trackpad";
import styles from "./MobileTrackpadDeck.module.css";

interface MobileTrackpadDeckProps {
  deviceId: string;
  windowId: string;
  remoteWidth: number;
  remoteHeight: number;
  onSendCombo: (keys: string[]) => void;
  onToggleKeyboard: () => void;
  onClose: () => void;
}

const DECK_KEYS: readonly { label: string; keys: string[] }[] = [
  { label: "Esc", keys: ["Escape"] },
  { label: "Tab", keys: ["Tab"] },
  { label: "←", keys: ["ArrowLeft"] },
  { label: "↓", keys: ["ArrowDown"] },
  { label: "↑", keys: ["ArrowUp"] },
  { label: "→", keys: ["ArrowRight"] },
  { label: "Del", keys: ["Delete"] },
  { label: "Enter", keys: ["Enter"] },
];

export function MobileTrackpadDeck({
  deviceId,
  windowId,
  remoteWidth,
  remoteHeight,
  onSendCombo,
  onToggleKeyboard,
  onClose,
}: MobileTrackpadDeckProps) {
  const cursorRef = useRef<TrackpadCursor>({
    x: Math.round(remoteWidth / 2),
    y: Math.round(remoteHeight / 2),
  });
  const touchRef = useRef<{
    fingers: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    moved: boolean;
  }>({ fingers: 0, lastX: 0, lastY: 0, lastTime: 0, moved: false });

  const fireClick = (button: 0 | 1) => {
    const cx = Math.round(cursorRef.current.x);
    const cy = Math.round(cursorRef.current.y);
    void mouseButton(deviceId, windowId, cx, cy, button, true)
      .then(() => mouseButton(deviceId, windowId, cx, cy, button, false))
      .catch(() => undefined);
  };

  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const t = touchRef.current;
    t.fingers = e.touches.length;
    t.moved = false;
    t.lastTime = performance.now();
    if (e.touches[0]) {
      t.lastX = e.touches[0].clientX;
      t.lastY = e.touches[0].clientY;
    }
  };

  const onTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const t = touchRef.current;
    const t0 = e.touches[0];
    if (!t0) return;
    e.preventDefault();
    const now = performance.now();
    const dtSec = Math.max(1 / 240, (now - t.lastTime) / 1000);
    t.lastTime = now;
    const dx = t0.clientX - t.lastX;
    const dy = t0.clientY - t.lastY;
    t.lastX = t0.clientX;
    t.lastY = t0.clientY;
    if (Math.hypot(dx, dy) > 2) t.moved = true;

    if (e.touches.length >= 2) {
      void mouseWheel(
        deviceId,
        windowId,
        Math.round(cursorRef.current.x),
        Math.round(cursorRef.current.y),
        Math.round(dx * 3),
        Math.round(dy * 3),
      ).catch(() => undefined);
      return;
    }

    const next = applyPointerDelta(
      cursorRef.current,
      dx,
      dy,
      remoteWidth,
      remoteHeight,
      1.6,
      dtSec,
    );
    cursorRef.current = next;
    void mouseMove(deviceId, windowId, Math.round(next.x), Math.round(next.y)).catch(
      () => undefined,
    );
  };

  const onTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const t = touchRef.current;
    if (e.touches.length === 0 && !t.moved) {
      if (t.fingers === 2) {
        fireClick(1);
      } else if (t.fingers === 1) {
        fireClick(0);
      }
    }
  };

  return (
    <section className={styles.deck} aria-label="移动端独立触控底座">
      <div className={styles.topBar}>
        {DECK_KEYS.map((k) => (
          <button
            key={k.label}
            type="button"
            className={styles.keyBtn}
            onClick={() => onSendCombo(k.keys)}
          >
            {k.label}
          </button>
        ))}
        <button
          type="button"
          className={styles.keyBtn}
          onClick={onToggleKeyboard}
          aria-label="呼出键盘"
        >
          键盘
        </button>
        <button
          type="button"
          className={styles.keyBtn}
          onClick={onClose}
          aria-label="收起触控底座"
        >
          收起
        </button>
      </div>

      <div
        className={styles.surface}
        role="application"
        aria-label="独立触控板面板"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <span className={styles.surfaceHint}>单指移光标 · 轻点左键 · 双指滚轮/右键</span>
      </div>

      <div className={styles.clickRow}>
        <button
          type="button"
          className={styles.clickBtn}
          onClick={() => fireClick(0)}
        >
          左键 Click
        </button>
        <button
          type="button"
          className={styles.clickBtn}
          onClick={() => fireClick(1)}
        >
          右键 Right Click
        </button>
      </div>
    </section>
  );
}
