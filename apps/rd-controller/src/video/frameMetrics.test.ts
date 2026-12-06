import { describe, expect, it } from "vitest";
import { FrameMetrics } from "./frameMetrics";
describe("bounded frame measurements", () => {
  it("keeps missing measurements null and excludes invalid durations", () => {
    const metrics = new FrameMetrics();
    for (const value of [NaN, Infinity, -1]) metrics.record({ decodeMs: value, drawMs: 0, outputToDrawMs: 0, receiveToDrawMs: 1 });
    expect(metrics.snapshot()).toMatchObject({ samples: 0, decodeMs: null, receiveToDrawMs: null });
  });
  it("computes percentiles from at most the last 300 drawn frames", () => {
    const metrics = new FrameMetrics();
    for (let i = 0; i < 600; i++) metrics.record({ decodeMs: i, drawMs: 1, outputToDrawMs: 2, receiveToDrawMs: i + 3 });
    expect(metrics.snapshot()).toMatchObject({ samples: 300, decodeMs: { p50: 450, p95: 584, p99: 596 }, receiveToDrawMs: { p50: 453, p95: 587, p99: 599 } });
  });
});
