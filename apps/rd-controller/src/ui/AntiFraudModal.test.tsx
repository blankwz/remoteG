// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AntiFraudModal, isAntiFraudAcked, saveAntiFraudAck } from "./AntiFraudModal";

describe("AntiFraudModal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saveAntiFraudAck(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    saveAntiFraudAck(false);
  });

  it("enforces countdown before allowing confirmation and persists ack opt-out", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <AntiFraudModal
        open
        countdownSecs={3}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    const confirmBtn = screen.getByRole("button", { name: /请阅读风险提示/ });
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    const readyBtn = screen.getByRole("button", { name: "确认生成配对码" });
    expect((readyBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(readyBtn);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(isAntiFraudAcked()).toBe(true);
  });
});
