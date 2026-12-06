import { useCallback, useSyncExternalStore } from "react";
import { fileCancel, filePull, fileSend, type XferProgress } from "../api/files";
import { joinPath } from "../api/paths";
export { joinPath, parentPath } from "../api/paths";

export type Phase = "queued" | "sending" | "receiving" | "done" | "error" | "cancelled";
export interface Transfer {
  id: string; deviceId: string; name: string; direction: "send" | "pull";
  source: string; destinationDir: string; destination: string;
  bytes: number; total: number; phase: Phase; message: string | null;
  xferId?: number; cancelRequested?: boolean; cancelSent?: boolean;
}
interface Snapshot { jobs: Transfer[]; paused: boolean }
interface Queue { snapshot: Snapshot; listeners: Set<() => void>; working: boolean }
const queues = new Map<string, Queue>();
const terminal = (phase: Phase) => phase === "done" || phase === "error" || phase === "cancelled";

function getQueue(id: string): Queue {
  let queue = queues.get(id);
  if (!queue) {
    let jobs: Transfer[] = [];
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(`rd.fileQueue.v1.${id}`) ?? "[]");
      if (Array.isArray(stored)) jobs = stored.filter((j): j is Transfer => j && typeof j.id === "string" && typeof j.name === "string" && terminal(j.phase)).slice(-100);
    } catch { /* No persisted queue is required to transfer files. */ }
    queue = { snapshot: { jobs, paused: false }, listeners: new Set(), working: false };
    queues.set(id, queue);
  }
  return queue;
}
function publish(id: string, jobs: Transfer[], paused = getQueue(id).snapshot.paused): void {
  const queue = getQueue(id);
  queue.snapshot = { jobs, paused };
  try { localStorage.setItem(`rd.fileQueue.v1.${id}`, JSON.stringify(jobs.filter(j => terminal(j.phase)).slice(-100))); } catch { /* Storage quota must not stop a transfer. */ }
  queue.listeners.forEach(listener => listener());
}
function update(id: string, jobId: string, patch: Partial<Transfer>): void {
  publish(id, getQueue(id).snapshot.jobs.map(j => j.id === jobId ? { ...j, ...patch } : j));
}
function current(id: string, jobId: string): Transfer | undefined { return getQueue(id).snapshot.jobs.find(j => j.id === jobId); }

async function sendCancellation(id: string, jobId: string): Promise<void> {
  const job = current(id, jobId);
  if (!job?.xferId || job.cancelSent) return;
  update(id, jobId, { cancelSent: true });
  try { await fileCancel(id, job.xferId); }
  catch (e) { update(id, jobId, { cancelSent: false, cancelRequested: false, message: `取消失败：${String(e)}` }); }
}

async function drain(id: string): Promise<void> {
  const queue = getQueue(id);
  if (queue.working) return;
  queue.working = true;
  try {
    while (!queue.snapshot.paused) {
      const job = queue.snapshot.jobs.find(j => j.phase === "queued");
      if (!job) break;
      update(id, job.id, { phase: job.direction === "send" ? "sending" : "receiving", message: null });
      const progress = (p: XferProgress) => {
        update(id, job.id, { xferId: p.xferId, bytes: p.bytes, total: p.total || job.total, message: p.message });
        if (current(id, job.id)?.cancelRequested) void sendCancellation(id, job.id);
      };
      try {
        let destination = job.destination;
        if (job.direction === "send") {
          await fileSend(id, [job.source], progress, job.destinationDir);
          const actual = current(id, job.id)?.message;
          if (actual && /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(actual)) destination = actual;
        } else destination = await filePull(id, job.source, job.destinationDir, progress);
        update(id, job.id, { phase: "done", destination, message: null });
      } catch (e) {
        update(id, job.id, { phase: current(id, job.id)?.cancelRequested ? "cancelled" : "error", message: e instanceof Error ? e.message : String(e) });
      }
    }
  } finally { queue.working = false; }
}

export function enqueueTransfers(deviceId: string, direction: "send" | "pull", files: Array<{ name: string; path: string; size: number }>, destinationDir: string): void {
  const queue = getQueue(deviceId);
  const unfinished = queue.snapshot.jobs.filter(j => !terminal(j.phase));
  if (unfinished.length + files.length > 200) throw new Error("单台设备最多排队 200 个文件，请等待部分任务完成。");
  const jobs: Transfer[] = files.map((f, index) => ({
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}-${index}`, deviceId, direction, name: f.name, source: f.path,
    destinationDir, destination: joinPath(destinationDir, f.name), bytes: 0, total: f.size, phase: "queued", message: null,
  }));
  publish(deviceId, [...queue.snapshot.jobs.filter(j => terminal(j.phase)).slice(-100), ...unfinished, ...jobs]);
  void drain(deviceId);
}
export function pauseQueue(id: string, paused: boolean): void { const q = getQueue(id); publish(id, q.snapshot.jobs, paused); if (!paused) void drain(id); }
export async function cancelTransfer(id: string, jobId: string): Promise<void> {
  const job = current(id, jobId);
  if (!job || terminal(job.phase)) return;
  if (job.phase === "queued") update(id, jobId, { phase: "cancelled", message: "已取消排队" });
  else { update(id, jobId, { cancelRequested: true, message: "正在取消…" }); await sendCancellation(id, jobId); }
}
export function retryTransfer(id: string, jobId: string): void {
  const job = current(id, jobId);
  if (!job || (job.phase !== "error" && job.phase !== "cancelled")) return;
  update(id, jobId, { phase: "queued", bytes: 0, message: null, xferId: undefined, cancelRequested: false, cancelSent: false });
  void drain(id);
}
export function clearCompleted(id: string): void { publish(id, getQueue(id).snapshot.jobs.filter(j => j.phase !== "done")); }
export function useTransferQueue(id: string): Snapshot {
  const subscribe = useCallback((listener: () => void) => { const queue = getQueue(id); queue.listeners.add(listener); return () => { queue.listeners.delete(listener); }; }, [id]);
  const snapshot = useCallback(() => getQueue(id).snapshot, [id]);
  return useSyncExternalStore(subscribe, snapshot);
}
