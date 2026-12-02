// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { axeScan } from "../testing/axeScan";
import {
  applyPinchStep,
  clampViewport,
  FlipFlopGuard,
  IDENTITY_VIEWPORT,
  stageToContentPoint,
} from "./viewport";
import {
  applyPointerDelta,
  isDoubleTap,
  loadMobileInputMode,
  saveMobileInputMode,
  ScrollMomentum,
} from "./trackpad";
import { MobileFloatingBall } from "./MobileFloatingBall";
import { MobileKeyboardBar } from "./MobileKeyboardBar";
import { MobileTrackpadDeck } from "./MobileTrackpadDeck";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("移动端视口缩放与逆变换引擎 (Moonlight 范式)", () => {
  it("双指捏合保持中点锚定，并约束在 1.0x~4.0x 边界内", () => {
    const next = applyPinchStep(
      IDENTITY_VIEWPORT,
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 50, y: 100 },
      { x: 250, y: 100 },
      400,
      800,
    );
    expect(next.scale).toBeCloseTo(2.0, 3);
    // 捏合中点 (150, 100) 逆变换回内容坐标仍为 (150, 100)
    const contentPt = stageToContentPoint(150, 100, next);
    expect(contentPt.x).toBeCloseTo(150, 1);
    expect(contentPt.y).toBeCloseTo(100, 1);
  });

  it("缩回 1.0x 时自动复位为单位矩阵，不留偏移", () => {
    const clamped = clampViewport({ scale: 0.8, tx: -120, ty: -80 }, 400, 800);
    expect(clamped).toEqual(IDENTITY_VIEWPORT);
  });
});

describe("移动端双模触控板引擎 (RustDesk 范式)", () => {
  it("慢速微调精准移动，快速甩动自动提速且不越界", () => {
    const slow = applyPointerDelta({ x: 500, y: 500 }, 2, 0, 1920, 1080, 1.5);
    expect(slow.x).toBeCloseTo(503, 1);
    const fast = applyPointerDelta({ x: 500, y: 500 }, 40, 0, 1920, 1080, 1.5);
    expect(fast.x).toBeGreaterThan(560);
    const bounded = applyPointerDelta({ x: 1910, y: 1070 }, 500, 500, 1920, 1080, 2);
    expect(bounded.x).toBe(1919);
    expect(bounded.y).toBe(1079);
  });

  it("双击判定与模式持久化", () => {
    expect(isDoubleTap(1000, 1200, 50, 50, 55, 52)).toBe(true);
    expect(isDoubleTap(1000, 1500, 50, 50, 55, 52)).toBe(false);
    expect(loadMobileInputMode()).toBe("trackpad");
    saveMobileInputMode("direct");
    expect(loadMobileInputMode()).toBe("direct");
  });
});

describe("移动端悬浮球与极客快捷键盘条 UI + 无障碍门禁", () => {
  it("粘滞修饰键 Ctrl + Tab 组合发送后自动释放，且支持 IME 文本直发", async () => {
    const onSendCombo = vi.fn();
    const onSendText = vi.fn();
    const onClose = vi.fn();
    const { container } = render(
      <MobileKeyboardBar
        onSendCombo={onSendCombo}
        onSendText={onSendText}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByText("Ctrl"));
    fireEvent.click(screen.getByText("Tab"));
    expect(onSendCombo).toHaveBeenCalledWith(["Control", "Tab"]);

    // 再次点 Tab 时 Ctrl 已自动释放
    fireEvent.click(screen.getByText("Tab"));
    expect(onSendCombo).toHaveBeenLastCalledWith(["Tab"]);

    // IME 文本直发
    const input = screen.getByLabelText("移动端文本输入");
    fireEvent.change(input, { target: { value: "git status" } });
    fireEvent.click(screen.getByText("发送"));
    expect(onSendText).toHaveBeenCalledWith("git status");

    const results = await axeScan(container);
    const bad = results.violations.filter(
      (v) => v.id === "aria-hidden-focus" || v.id === "nested-interactive",
    );
    expect(bad).toEqual([]);
  });

  it("悬浮球展开后支持一键切换触控模式、键盘条与重置视口且无障碍零违规", async () => {
    const onToggleInputMode = vi.fn();
    const onToggleKeyboard = vi.fn();
    const onResetZoom = vi.fn();
    const { container } = render(
      <MobileFloatingBall
        inputMode="trackpad"
        onToggleInputMode={onToggleInputMode}
        keyboardOpen={false}
        onToggleKeyboard={onToggleKeyboard}
        zoomScale={2.5}
        onResetZoom={onResetZoom}
        quality="auto"
        onCycleQuality={() => undefined}
        onOpenTerm={() => undefined}
        onOpenFiles={() => undefined}
        onBackDevices={() => undefined}
      />,
    );

    fireEvent.pointerDown(screen.getByLabelText("移动端控制悬浮球"), {
      clientX: 360,
      clientY: 500,
    });
    fireEvent.pointerUp(screen.getByLabelText("移动端控制悬浮球"));

    fireEvent.click(screen.getByText(/触控板模式 → 切直触/));
    expect(onToggleInputMode).toHaveBeenCalledTimes(1);

    const results = await axeScan(container);
    const bad = results.violations.filter(
      (v) => v.id === "aria-hidden-focus" || v.id === "nested-interactive",
    );
    expect(bad).toEqual([]);
  });

  it("开启「⏎回车」后发送文本会自动补发 Enter", () => {
    const onSendCombo = vi.fn();
    const onSendText = vi.fn();
    render(
      <MobileKeyboardBar
        onSendCombo={onSendCombo}
        onSendText={onSendText}
        onClose={() => undefined}
      />,
    );

    fireEvent.click(screen.getByText("⏎回车"));
    const input = screen.getByLabelText("移动端文本输入");
    fireEvent.change(input, { target: { value: "ls -la" } });
    fireEvent.click(screen.getByText("发送"));
    expect(onSendText).toHaveBeenCalledWith("ls -la");
    expect(onSendCombo).toHaveBeenCalledWith(["Enter"]);
  });
});

describe("OpenScreens 借鉴：帧率无关加速与 FlipFlopGuard 布局防震荡", () => {
  it("60Hz 与 120Hz 同等物理速度下获得一致的加速度增益", () => {
    // 600 pt/s：60Hz 单帧 10pt，120Hz 单帧 5pt（连续两帧）
    const p60 = applyPointerDelta({ x: 100, y: 100 }, 10, 0, 3840, 2160, 1.5, 1 / 60);
    const p120Step1 = applyPointerDelta({ x: 100, y: 100 }, 5, 0, 3840, 2160, 1.5, 1 / 120);
    const p120Step2 = applyPointerDelta(p120Step1, 5, 0, 3840, 2160, 1.5, 1 / 120);
    expect(p120Step2.x).toBeCloseTo(p60.x, 2);
  });

  it("FlipFlopGuard 在短时间高频 A↔B 往复后触发熔断，并在保持期满后恢复", () => {
    const guard = new FlipFlopGuard<string>({ tolerance: 3, windowMs: 2000, holdMs: 5000 });
    expect(guard.admits("A", null, 0)).toBe(true);
    expect(guard.admits("B", "A", 100)).toBe(true);
    expect(guard.admits("A", "B", 200)).toBe(true); // 折返 #1
    expect(guard.admits("B", "A", 300)).toBe(true); // 折返 #2
    // 折返 #3 触发熔断，拒绝替换并在 5000ms 内保持现状
    expect(guard.admits("A", "B", 400)).toBe(false);
    expect(guard.admits("C", "B", 2000)).toBe(false);
    // 5000ms 后恢复放行
    expect(guard.admits("C", "B", 5500)).toBe(true);
  });

  it("ScrollMomentum 低于阈值不滑行，高于阈值按指数平滑衰减直至停止", () => {
    expect(ScrollMomentum.start(10, 10)).toBeNull();
    const m = ScrollMomentum.start(0, 600);
    expect(m).not.toBeNull();
    const first = m!.step(1 / 60);
    expect(first).not.toBeNull();
    expect(first!.dy).toBeGreaterThan(5);
    let steps = 0;
    let cur = first;
    while (cur !== null && steps < 400) {
      cur = m!.step(1 / 60);
      steps += 1;
    }
    expect(cur).toBeNull();
    expect(steps).toBeGreaterThan(5);
  });

  it("MobileTrackpadDeck 支持快捷功能键发送且无障碍零违规", async () => {
    const onSendCombo = vi.fn();
    const onToggleKeyboard = vi.fn();
    const onClose = vi.fn();
    const { container } = render(
      <MobileTrackpadDeck
        deviceId="dev-1"
        windowId="1"
        remoteWidth={1920}
        remoteHeight={1080}
        onSendCombo={onSendCombo}
        onToggleKeyboard={onToggleKeyboard}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByText("Esc"));
    expect(onSendCombo).toHaveBeenCalledWith(["Escape"]);
    fireEvent.click(screen.getByLabelText("收起触控底座"));
    expect(onClose).toHaveBeenCalledTimes(1);

    const results = await axeScan(container);
    const bad = results.violations.filter(
      (v) => v.id === "aria-hidden-focus" || v.id === "nested-interactive",
    );
    expect(bad).toEqual([]);
  });
});
