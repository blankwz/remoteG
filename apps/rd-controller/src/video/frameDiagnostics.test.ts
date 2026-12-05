import { describe, expect, it, vi } from "vitest";
import { FrameMetrics } from "./frameMetrics";
describe("production frame diagnostic export", () => {
  it("keeps unmeasured stages explicit and bounds the live-window registry", async () => {
    vi.resetModules();
    const { recordFrameDiagnostics, frameDiagnosticReport } = await import("./frameDiagnostics");
    const metrics = new FrameMetrics();
    for (let i = 0; i < 40; i++) recordFrameDiagnostics("device", String(i), { fps: 0, decodeMs: 0, width: 800, height: 600, pipeline: metrics.snapshot() });
    const report = JSON.parse(frameDiagnosticReport().split("\n").slice(1).join("\n"));
    expect(report.windows).toHaveLength(32); expect(report.windows[0].windowId).toBe("8");
    expect(report.windows[0].pipeline.decodeMs).toBeNull();
    expect(report.unmeasuredStages).toContain("native-to-WebView IPC");
    expect(report.scope).toBe("controller-receive-to-canvas-submit");
  });
});
