/**
 * 移动端双模输入引擎（借鉴 RustDesk Mobile Mouse Mode + Direct Touch Mode）。
 *
 * - `trackpad`（触控板模式）：
 *   把手机屏幕变成笔记本高精度触控板，配可见虚拟指针，彻底避免手指遮挡 4K 小字/按钮：
 *   · 单指拖动：带非线性加速的相对光标移动
 *   · 单指轻点：虚拟指针位置左键单击
 *   · 双击：左键双击
 *   · 双指轻点：虚拟指针位置右键菜单
 *   · 双指上下/左右滑动：平滑滚轮滚动
 * - `direct`（直触模式）：
 *   直接映射点击位置并交由 Rust 侧 `rd-touch-translate`（snug 状态机）处理轻点/惯性滚动/长按右键。
 */

export type MobileInputMode = "trackpad" | "direct";

const INPUT_MODE_KEY = "rd.mobile.inputMode";

export function loadMobileInputMode(): MobileInputMode {
  try {
    const saved = window.localStorage.getItem(INPUT_MODE_KEY);
    if (saved === "direct" || saved === "trackpad") return saved;
  } catch {
    // ignore
  }
  // 手机小屏控 4K 桌面默认「触控板模式」，零遮挡且精准（RustDesk / Moonlight 用户共识）
  return "trackpad";
}

export function saveMobileInputMode(mode: MobileInputMode): void {
  try {
    window.localStorage.setItem(INPUT_MODE_KEY, mode);
  } catch {
    // ignore
  }
}

export interface TrackpadCursor {
  x: number;
  y: number;
}

/**
 * 指针速度加速度曲线（融合 macOS / OpenScreens `PointerMotion.swift` 帧率无关算法）：
 * - 传入真实帧间隔 `dtSec` 时，按物理速度（pt/s）计算增益，保证 60Hz / 120Hz ProMotion / 144Hz 手感完全一致；
 * - 未传 `dtSec` 时按 60Hz（1/60s）兼容退化，慢速微调 1:1 精准命中 1px，快速甩动平滑提速。
 */
export function applyPointerDelta(
  cursor: TrackpadCursor,
  dxCss: number,
  dyCss: number,
  remoteW: number,
  remoteH: number,
  sensitivity = 1.6,
  dtSec?: number,
): TrackpadCursor {
  const distance = Math.hypot(dxCss, dyCss);
  if (!Number.isFinite(distance) || distance <= 0) {
    return cursor;
  }
  const interval =
    dtSec !== undefined && Number.isFinite(dtSec) && dtSec > 0
      ? Math.max(dtSec, 1 / 240)
      : 1 / 60;
  const velocityPtPerSec = distance / interval;
  const threshold = 120;
  const accel =
    velocityPtPerSec > threshold
      ? 1 + Math.min(2.6, Math.pow((velocityPtPerSec - threshold) / 900, 1.15) * 1.7)
      : 1;
  const nx = cursor.x + dxCss * sensitivity * accel;
  const ny = cursor.y + dyCss * sensitivity * accel;
  return {
    x: Math.max(0, Math.min(Math.max(1, remoteW - 1), nx)),
    y: Math.max(0, Math.min(Math.max(1, remoteH - 1), ny)),
  };
}

/** 判断两次轻点是否构成双击（时间 < 280ms 且位移 < 24px）。 */
export function isDoubleTap(
  lastTapMs: number,
  nowMs: number,
  lastX: number,
  lastY: number,
  x: number,
  y: number,
): boolean {
  return nowMs - lastTapMs <= 280 && Math.hypot(x - lastX, y - lastY) <= 24;
}

/**
 * 触控板双指滚动惯性尾流（移植自 OpenScreens `PointerMotion.swift` 的 `ScrollMomentum`）。
 *
 * 抬手后按 iOS 原生滚动视图同款指数衰减（每毫秒保留 0.998）持续产出平滑滚轮增量，
 * 直到速度低于 `MINIMUM_SPEED` 自动停止。
 */
export class ScrollMomentum {
  static readonly DECELERATION_PER_MS = 0.998;
  static readonly START_THRESHOLD = 40;
  static readonly MINIMUM_SPEED = 6;
  static readonly MAXIMUM_SPEED = 9000;

  private vx: number;
  private vy: number;

  private constructor(vx: number, vy: number) {
    this.vx = vx;
    this.vy = vy;
  }

  /** 根据抬手瞬时速度（pt/s）构造惯性尾流；速度过慢返回 null（不滑行）。 */
  static start(vxPtPerSec: number, vyPtPerSec: number): ScrollMomentum | null {
    if (!Number.isFinite(vxPtPerSec) || !Number.isFinite(vyPtPerSec)) return null;
    const speed = Math.hypot(vxPtPerSec, vyPtPerSec);
    if (speed < ScrollMomentum.START_THRESHOLD) return null;
    const clampScale = Math.min(1, ScrollMomentum.MAXIMUM_SPEED / speed);
    return new ScrollMomentum(vxPtPerSec * clampScale, vyPtPerSec * clampScale);
  }

  /** 推进 `dtSec` 秒，返回本帧应发送的滚动位移（pt）；已衰减停止则返回 null。 */
  step(dtSec: number): { dx: number; dy: number } | null {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return { dx: 0, dy: 0 };
    const dtMs = Math.min(dtSec * 1000, 100);
    const factor = Math.pow(ScrollMomentum.DECELERATION_PER_MS, dtMs);
    const dx = this.vx * (dtMs / 1000);
    const dy = this.vy * (dtMs / 1000);
    this.vx *= factor;
    this.vy *= factor;
    if (Math.hypot(this.vx, this.vy) < ScrollMomentum.MINIMUM_SPEED) {
      this.vx = 0;
      this.vy = 0;
      return null;
    }
    return { dx, dy };
  }
}
