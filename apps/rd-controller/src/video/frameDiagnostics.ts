import type { DecodeStats } from "./decoder";

interface Entry { deviceId: string; windowId: string; updatedAt: number; stats: DecodeStats }
const entries = new Map<string, Entry>();
const MAX_ENTRIES = 32;
const TTL_MS = 60_000;
function prune(now: number) {
  for (const [key, entry] of entries) if (now - entry.updatedAt > TTL_MS) entries.delete(key);
}
export function recordFrameDiagnostics(deviceId: string, windowId: string, stats: DecodeStats): void {
  if (!stats.pipeline) return;
  const now = performance.now(); prune(now);
  const key = JSON.stringify([deviceId, windowId]);
  entries.delete(key);
  entries.set(key, { deviceId, windowId, updatedAt: now, stats });
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
}
export function frameDiagnosticReport(): string {
  const now = performance.now(); prune(now);
  const report = {
    version: 1,
    scope: "controller-receive-to-canvas-submit",
    measuredStages: ["WebView decoder input to output", "output to draw call", "Canvas drawImage submission"],
    unmeasuredStages: ["capture", "encode", "network", "native-to-WebView IPC", "compositor and monitor presentation"],
    clock: "single controller performance.now; no subtraction of remote UTC timestamps",
    windows: [...entries.values()].map(entry => ({ deviceId: entry.deviceId, windowId: entry.windowId, ageMs: Math.round(now - entry.updatedAt), ...entry.stats })),
  };
  return `--- 控制端真实解码/绘制测量（不含采集/网络/IPC/显示扫描）---\n${JSON.stringify(report, null, 2)}`;
}
