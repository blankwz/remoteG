/**
 * 移动端 UU 远程风格双模/三态触控与缩放引擎。
 *
 * 完整复刻 UU 远程 iOS 手势体系：
 * - `trackpad`（指针模式）：单指相对滑动移光标（支持灵敏度）、单指轻点左键、双击、
 *   单指长按 350ms 自动按下左键拖动（显示蓝色拖拽环）、一键拖拽锁、双指轻点右键、
 *   双指平行惯性滚轮、双指捏合缩放(1x~4x)、三指轻点呼出键盘；
 * - `direct`（触控模式）：单指透传底层直触，支持双指捏合缩放；
 * - `view`（观看模式）：只看画面防误触，仅允许本地缩放/平移，绝不下发远端键鼠事件；
 * - 缩放 > 1.05× 时右上角自动浮现 Minimap 小地图（轻点复位 1.0×），支持「锁画布」防误触；
 * - 可选左下角 UU 经典虚拟鼠标快捷浮层（左键 / 按住拖 / 右键）。
 */
import { useEffect, useRef, useState, type TouchEvent } from "react";
import { mouseButton, mouseMove, mouseWheel } from "../api/input";
import { triggerHaptic } from "./ios";
import {
  applyPointerDelta,
  isDoubleTap,
  ScrollMomentum,
  type MobileInputMode,
  type TrackpadCursor,
} from "./trackpad";
import {
  applyPinchStep,
  IDENTITY_VIEWPORT,
  type Point2D,
  type ViewportTransform,
} from "./viewport";

export type UuControlMode = MobileInputMode | "view";

interface MobileTouchOverlayProps {
  deviceId: string;
  windowId: string;
  inputMode: UuControlMode;
  remoteWidth: number;
  remoteHeight: number;
  viewport: ViewportTransform;
  onViewportChange: (next: ViewportTransform) => void;
  onThreeFingerTap?: () => void;
  /** 指针移动灵敏度（默认 1.6，可在 UU 控制中心 0.8~3.0 调节）。 */
  sensitivity?: number;
  /** 锁定画布开关（防止放大后误缩回）。 */
  canvasLocked?: boolean;
  /** 显示左下角 UU 虚拟鼠标快捷按键（左键 / 按住拖 / 右键）。 */
  showVirtualMouse?: boolean;
}

const LONG_PRESS_DRAG_MS = 350;

export function MobileTouchOverlay({
  deviceId,
  windowId,
  inputMode,
  remoteWidth,
  remoteHeight,
  viewport,
  onViewportChange,
  onThreeFingerTap,
  sensitivity = 1.6,
  canvasLocked = false,
  showVirtualMouse = false,
}: MobileTouchOverlayProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<TrackpadCursor>(() => ({
    x: Math.round(remoteWidth / 2),
    y: Math.round(remoteHeight / 2),
  }));
  const [dragLocked, setDragLocked] = useState(false);
  const [longPressDragging, setLongPressDragging] = useState(false);

  const cursorRef = useRef<TrackpadCursor>(cursor);
  cursorRef.current = cursor;
  const dragLockedRef = useRef(dragLocked);
  dragLockedRef.current = dragLocked;

  const gestureRef = useRef<{
    fingers: number;
    startTime: number;
    lastMoveTime: number;
    startP1: Point2D;
    lastP1: Point2D;
    lastP2: Point2D | null;
    twoFingerMode: "undecided" | "scroll" | "zoom";
    twoFingerStartSpan: number;
    twoFingerTravel: number;
    scrollVx: number;
    scrollVy: number;
    moved: boolean;
    lastTapMs: number;
    lastTapPos: Point2D;
    longPressTimer: number | null;
    leftHeldByLongPress: boolean;
  }>({
    fingers: 0,
    startTime: 0,
    lastMoveTime: 0,
    startP1: { x: 0, y: 0 },
    lastP1: { x: 0, y: 0 },
    lastP2: null,
    twoFingerMode: "undecided",
    twoFingerStartSpan: 0,
    twoFingerTravel: 0,
    scrollVx: 0,
    scrollVy: 0,
    moved: false,
    lastTapMs: 0,
    lastTapPos: { x: 0, y: 0 },
    longPressTimer: null,
    leftHeldByLongPress: false,
  });

  const momentumRafRef = useRef<number | null>(null);
  const stopMomentum = () => {
    if (momentumRafRef.current !== null) {
      cancelAnimationFrame(momentumRafRef.current);
      momentumRafRef.current = null;
    }
  };
  const clearLongPress = () => {
    const g = gestureRef.current;
    if (g.longPressTimer !== null) {
      window.clearTimeout(g.longPressTimer);
      g.longPressTimer = null;
    }
  };

  useEffect(() => {
    return () => {
      stopMomentum();
      clearLongPress();
    };
  }, []);

  const toLocal = (t: { clientX: number; clientY: number }): Point2D => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return { x: t.clientX, y: t.clientY };
    return { x: t.clientX - rect.left, y: t.clientY - rect.top };
  };

  const fireMouseClick = (button: 0 | 1) => {
    if (inputMode === "view") return;
    triggerHaptic("light");
    const cx = Math.round(cursorRef.current.x);
    const cy = Math.round(cursorRef.current.y);
    void mouseButton(deviceId, windowId, cx, cy, button, true)
      .then(() => mouseButton(deviceId, windowId, cx, cy, button, false))
      .catch(() => undefined);
  };

  const toggleDragLock = () => {
    if (inputMode === "view") return;
    triggerHaptic("medium");
    const cx = Math.round(cursorRef.current.x);
    const cy = Math.round(cursorRef.current.y);
    const next = !dragLockedRef.current;
    setDragLocked(next);
    void mouseButton(deviceId, windowId, cx, cy, 0, next).catch(() => undefined);
  };

  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    stopMomentum();
    clearLongPress();
    const g = gestureRef.current;
    const now = performance.now();
    g.fingers = e.touches.length;
    g.startTime = now;
    g.lastMoveTime = now;
    g.moved = false;
    g.twoFingerMode = "undecided";
    g.twoFingerTravel = 0;
    g.scrollVx = 0;
    g.scrollVy = 0;
    const t0 = e.touches[0];
    const t1 = e.touches[1];
    if (t0) {
      g.startP1 = toLocal(t0);
      g.lastP1 = g.startP1;
    }
    g.lastP2 = t1 ? toLocal(t1) : null;
    g.twoFingerStartSpan =
      g.lastP2 ? Math.hypot(g.lastP2.x - g.lastP1.x, g.lastP2.y - g.lastP1.y) : 0;

    // 指针模式单指长按 350ms → 按下左键进入拖拽态（UU 远程核心手势：拖窗口/框选文字）
    if (inputMode === "trackpad" && e.touches.length === 1 && !dragLockedRef.current) {
      g.longPressTimer = window.setTimeout(() => {
        if (!gestureRef.current.moved && gestureRef.current.fingers === 1) {
          gestureRef.current.leftHeldByLongPress = true;
          setLongPressDragging(true);
          triggerHaptic("medium");
          const cx = Math.round(cursorRef.current.x);
          const cy = Math.round(cursorRef.current.y);
          void mouseButton(deviceId, windowId, cx, cy, 0, true).catch(() => undefined);
        }
      }, LONG_PRESS_DRAG_MS);
    }
  };

  const onTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const now = performance.now();
    const dtSec = Math.max(1 / 240, (now - g.lastMoveTime) / 1000);
    g.lastMoveTime = now;

    if (e.touches.length >= 2 && e.touches[0] && e.touches[1]) {
      clearLongPress();
      e.preventDefault();
      const p1 = toLocal(e.touches[0]);
      const p2 = toLocal(e.touches[1]);
      if (g.lastP2) {
        const nextSpan = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const spanChangeFromStart = Math.abs(nextSpan - g.twoFingerStartSpan);
        const midDy = (p1.y + p2.y) / 2 - (g.lastP1.y + g.lastP2.y) / 2;
        const midDx = (p1.x + p2.x) / 2 - (g.lastP1.x + g.lastP2.x) / 2;
        g.twoFingerTravel += Math.hypot(midDx, midDy);

        if (g.twoFingerMode === "undecided") {
          if (spanChangeFromStart > 14 && !canvasLocked) {
            g.twoFingerMode = "zoom";
          } else if (g.twoFingerTravel > 12) {
            g.twoFingerMode = inputMode === "trackpad" ? "scroll" : "zoom";
          }
        }

        if (g.twoFingerMode === "zoom" && !canvasLocked) {
          onViewportChange(
            applyPinchStep(viewport, g.lastP1, g.lastP2, p1, p2, rect.width, rect.height),
          );
        } else if (
          g.twoFingerMode === "scroll" &&
          inputMode !== "view" &&
          Math.hypot(midDx, midDy) > 0.5
        ) {
          g.scrollVx = g.scrollVx * 0.4 + (midDx / dtSec) * 0.6;
          g.scrollVy = g.scrollVy * 0.4 + (midDy / dtSec) * 0.6;
          void mouseWheel(
            deviceId,
            windowId,
            Math.round(cursorRef.current.x),
            Math.round(cursorRef.current.y),
            Math.round(midDx * 3),
            Math.round(midDy * 3),
          ).catch(() => undefined);
        }
        if (g.twoFingerTravel > 4 || spanChangeFromStart > 4) {
          g.moved = true;
        }
      }
      g.lastP1 = p1;
      g.lastP2 = p2;
      return;
    }

    if (inputMode === "trackpad" && e.touches.length === 1 && e.touches[0]) {
      e.preventDefault();
      const p1 = toLocal(e.touches[0]);
      const dx = p1.x - g.lastP1.x;
      const dy = p1.y - g.lastP1.y;
      if (Math.hypot(p1.x - g.startP1.x, p1.y - g.startP1.y) > 5) {
        g.moved = true;
        if (!g.leftHeldByLongPress) {
          clearLongPress();
        }
      }
      g.lastP1 = p1;
      const next = applyPointerDelta(
        cursorRef.current,
        dx,
        dy,
        remoteWidth,
        remoteHeight,
        sensitivity,
        dtSec,
      );
      setCursor(next);
      void mouseMove(deviceId, windowId, Math.round(next.x), Math.round(next.y)).catch(
        () => undefined,
      );
    }
  };

  const onTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    clearLongPress();
    const g = gestureRef.current;
    const elapsed = performance.now() - g.startTime;

    if (e.touches.length === 0 && g.leftHeldByLongPress) {
      g.leftHeldByLongPress = false;
      setLongPressDragging(false);
      const cx = Math.round(cursorRef.current.x);
      const cy = Math.round(cursorRef.current.y);
      void mouseButton(deviceId, windowId, cx, cy, 0, false).catch(() => undefined);
      return;
    }

    if (e.touches.length === 0 && !g.moved && elapsed < 280) {
      if (g.fingers === 3) {
        onThreeFingerTap?.();
      } else if (inputMode === "trackpad" && g.fingers === 2) {
        fireMouseClick(1);
      } else if (inputMode === "trackpad" && g.fingers === 1) {
        const cx = Math.round(cursorRef.current.x);
        const cy = Math.round(cursorRef.current.y);
        const now = performance.now();
        const dbl = isDoubleTap(
          g.lastTapMs,
          now,
          g.lastTapPos.x,
          g.lastTapPos.y,
          g.startP1.x,
          g.startP1.y,
        );
        g.lastTapMs = now;
        g.lastTapPos = g.startP1;
        void mouseButton(deviceId, windowId, cx, cy, 0, true)
          .then(() => mouseButton(deviceId, windowId, cx, cy, 0, false))
          .then(() => {
            if (dbl) {
              return mouseButton(deviceId, windowId, cx, cy, 0, true).then(() =>
                mouseButton(deviceId, windowId, cx, cy, 0, false),
              );
            }
            return undefined;
          })
          .catch(() => undefined);
      }
    }

    if (e.touches.length < 2) {
      if (g.twoFingerMode === "scroll" && g.moved && inputMode !== "view") {
        const momentum = ScrollMomentum.start(g.scrollVx, g.scrollVy);
        if (momentum) {
          let lastTs = performance.now();
          const tick = (ts: number) => {
            const dt = Math.max(1 / 240, (ts - lastTs) / 1000);
            lastTs = ts;
            const step = momentum.step(dt);
            if (!step) {
              momentumRafRef.current = null;
              return;
            }
            if (Math.hypot(step.dx, step.dy) > 0.4) {
              void mouseWheel(
                deviceId,
                windowId,
                Math.round(cursorRef.current.x),
                Math.round(cursorRef.current.y),
                Math.round(step.dx * 3),
                Math.round(step.dy * 3),
              ).catch(() => undefined);
            }
            momentumRafRef.current = requestAnimationFrame(tick);
          };
          momentumRafRef.current = requestAnimationFrame(tick);
        }
      }
      g.lastP2 = null;
      g.twoFingerMode = "undecided";
    }
  };

  const cursorLeftPct = (cursor.x / Math.max(1, remoteWidth)) * 100;
  const cursorTopPct = (cursor.y / Math.max(1, remoteHeight)) * 100;
  const isDragging = dragLocked || longPressDragging;

  const rectW = wrapRef.current?.clientWidth || 390;
  const rectH = wrapRef.current?.clientHeight || 700;
  const mmBoxW = 100 / Math.max(1, viewport.scale);
  const mmBoxH = 100 / Math.max(1, viewport.scale);
  const mmBoxL = Math.min(100 - mmBoxW, Math.max(0, (-viewport.tx / (rectW * viewport.scale)) * 100));
  const mmBoxT = Math.min(100 - mmBoxH, Math.max(0, (-viewport.ty / (rectH * viewport.scale)) * 100));

  return (
    <>
      <div
        ref={wrapRef}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 25,
          touchAction: "none",
          // 指针模式与观看模式均由本层接管；直触模式透传单指给底层 WindowGroupView
          pointerEvents: inputMode === "direct" ? "none" : "auto",
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        aria-label={
          inputMode === "trackpad"
            ? "移动端指针模式触控区域"
            : inputMode === "view"
              ? "移动端观看模式区域"
              : "移动端直触区域"
        }
      >
        {inputMode === "trackpad" && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: `${cursorLeftPct}%`,
              top: `${cursorTopPct}%`,
              pointerEvents: "none",
            }}
          >
            {isDragging && (
              <span
                style={{
                  position: "absolute",
                  left: -8,
                  top: -8,
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  border: "2px solid #1677ff",
                  background: "rgba(22, 119, 255, 0.24)",
                }}
              />
            )}
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              style={{
                filter: "drop-shadow(0 1px 3px rgba(0,0,0,0.85))",
              }}
            >
              <path
                d="M4 2 L4 19 L9 14.5 L12.5 21 L15 19.7 L11.5 13.5 L18 13.5 Z"
                fill="#ffffff"
                stroke="#101216"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}
      </div>

      {/* 缩放小地图 Minimap（> 1.05× 时显示，轻点复位 1.0×） */}
      {viewport.scale > 1.05 && (
        <button
          type="button"
          aria-label="缩放小地图，轻点复位 1.0 倍"
          onClick={() => {
            triggerHaptic("light");
            onViewportChange(IDENTITY_VIEWPORT);
          }}
          style={{
            position: "fixed",
            top: "calc(12px + env(safe-area-inset-top, 0px))",
            right: "calc(12px + env(safe-area-inset-right, 0px))",
            width: 88,
            height: 54,
            zIndex: 62,
            borderRadius: 8,
            border: "1px solid rgba(255,255,255,0.22)",
            background: "rgba(12,16,24,0.78)",
            backdropFilter: "blur(10px)",
            padding: 0,
            overflow: "hidden",
            cursor: "pointer",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              left: `${mmBoxL}%`,
              top: `${mmBoxT}%`,
              width: `${mmBoxW}%`,
              height: `${mmBoxH}%`,
              border: "1.5px solid #1677ff",
              background: "rgba(22,119,255,0.28)",
              boxSizing: "border-box",
            }}
          />
          <span
            style={{
              position: "absolute",
              right: 4,
              bottom: 2,
              fontSize: 10,
              fontFamily: "ui-monospace, monospace",
              color: "#93c5fd",
              fontWeight: 600,
            }}
          >
            {viewport.scale.toFixed(1)}×
          </span>
        </button>
      )}

      {/* UU 经典左下角虚拟鼠标快捷浮层（左键 / 拖拽锁 / 右键） */}
      {showVirtualMouse && inputMode !== "view" && (
        <div
          role="group"
          aria-label="虚拟鼠标快捷按键"
          style={{
            position: "fixed",
            left: "calc(12px + env(safe-area-inset-left, 0px))",
            bottom: "calc(18px + env(safe-area-inset-bottom, 0px))",
            zIndex: 65,
            display: "flex",
            gap: 6,
            padding: 5,
            borderRadius: 999,
            background: "rgba(15, 20, 30, 0.84)",
            backdropFilter: "blur(14px)",
            border: "1px solid rgba(255,255,255,0.14)",
          }}
        >
          <button
            type="button"
            onClick={() => fireMouseClick(0)}
            style={{
              border: "none",
              borderRadius: 999,
              padding: "7px 12px",
              background: "rgba(255,255,255,0.1)",
              color: "#f1f5f9",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            左键
          </button>
          <button
            type="button"
            aria-pressed={dragLocked}
            onClick={toggleDragLock}
            style={{
              border: "none",
              borderRadius: 999,
              padding: "7px 12px",
              background: dragLocked ? "#1677ff" : "rgba(255,255,255,0.1)",
              color: "#fff",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {dragLocked ? "拖拽中" : "按住拖"}
          </button>
          <button
            type="button"
            onClick={() => fireMouseClick(1)}
            style={{
              border: "none",
              borderRadius: 999,
              padding: "7px 12px",
              background: "rgba(255,255,255,0.1)",
              color: "#f1f5f9",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            右键
          </button>
        </div>
      )}
    </>
  );
}
