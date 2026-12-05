/** Measurements use one controller monotonic clock. No remote-clock subtraction. */
export interface FrameDurations {
  decodeMs: number;
  outputToDrawMs: number;
  drawMs: number;
  receiveToDrawMs: number;
}
export interface Percentiles { p50: number; p95: number; p99: number }
export interface FramePipelineSnapshot {
  scope: "controller-receive-to-canvas-submit";
  received: number; submitted: number; decoded: number; painted: number;
  droppedBeforeKey: number; droppedForBacklog: number; replacedBeforeDraw: number;
  unmatchedOutput: number; drawFailures: number; resets: number;
  samples: number;
  decodeMs: Percentiles | null; outputToDrawMs: Percentiles | null;
  drawMs: Percentiles | null; receiveToDrawMs: Percentiles | null;
}
const CAPACITY = 300;
function percentile(values: number[]): Percentiles | null {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const at = (p: number) => values[Math.round((values.length - 1) * p)]!;
  return { p50: at(.5), p95: at(.95), p99: at(.99) };
}

export class FrameMetrics {
  received = 0; submitted = 0; decoded = 0; painted = 0;
  droppedBeforeKey = 0; droppedForBacklog = 0; replacedBeforeDraw = 0;
  unmatchedOutput = 0; drawFailures = 0; resets = 0;
  private samples: FrameDurations[] = [];
  private next = 0;
  record(sample: FrameDurations): void {
    if (!Object.values(sample).every(value => Number.isFinite(value) && value >= 0)) return;
    this.samples[this.next] = sample;
    this.next = (this.next + 1) % CAPACITY;
  }
  snapshot(): FramePipelineSnapshot {
    return {
      scope: "controller-receive-to-canvas-submit",
      received: this.received, submitted: this.submitted, decoded: this.decoded, painted: this.painted,
      droppedBeforeKey: this.droppedBeforeKey, droppedForBacklog: this.droppedForBacklog,
      replacedBeforeDraw: this.replacedBeforeDraw, unmatchedOutput: this.unmatchedOutput,
      drawFailures: this.drawFailures, resets: this.resets, samples: this.samples.length,
      decodeMs: percentile(this.samples.map(sample => sample.decodeMs)),
      outputToDrawMs: percentile(this.samples.map(sample => sample.outputToDrawMs)),
      drawMs: percentile(this.samples.map(sample => sample.drawMs)),
      receiveToDrawMs: percentile(this.samples.map(sample => sample.receiveToDrawMs)),
    };
  }
}
