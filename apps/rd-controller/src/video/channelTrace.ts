/** Opt-in, bounded tracing for an owned WebView QA session. Not installed by the app. */
import { parseVideoHeader } from "./decoder";
import { Channel } from "@tauri-apps/api/core";

type Callback = (value: unknown) => unknown;
export interface TraceHost { fetch: typeof fetch }
interface Identity { windowId: string; seq: number; ptsUs: string; byteLength: number }
export type ChannelTraceRecord = Identity & (
  | { kind: "fetch"; startUnixMs: number; headersUnixMs: number; endUnixMs: number; elapsedMs: number }
  | { kind: "callback"; callbackUnixMs: number }
);
export interface ChannelTraceSnapshot {
  records: ChannelTraceRecord[]; dropped: number; parseErrors: number;
}
export interface ChannelTraceSample {
  renderedSeq: number; senderPtsUs: string; receivedUnixMs: number; nativeReceivedUnixMs: number | null;
}

export function installChannelTrace(host: TraceHost, callbacks: Map<number, Callback>, windowId: string, limit = 4096) {
  if (!/^\d+$/.test(windowId) || !Number.isInteger(limit) || limit < 1 || limit > 16384)
    throw new Error("Invalid channel trace scope or capacity");
  if (typeof host.fetch !== "function" || Object.getOwnPropertyDescriptor(host, "fetch")?.writable === false || !(callbacks instanceof Map))
    throw new Error("Channel trace requires standard fetch and the owned WebView callback registry");
  const originalFetch = host.fetch;
  const bound = new Map<number, { original: Callback; wrapped: Callback }>();
  const records: ChannelTraceRecord[] = [];
  let active = true, dropped = 0, parseErrors = 0;
  const unixNow = () => performance.timeOrigin + performance.now();
  const identity = (data: unknown): Identity | null => {
    if (!(data instanceof ArrayBuffer) || data.byteLength < 26 || new Uint8Array(data)[0] !== 1) return null;
    const h = parseVideoHeader(data, 1);
    if (h.windowId.toString() !== windowId) return null;
    if (26 + h.payloadLen > data.byteLength) throw new Error("Truncated video in channel trace");
    return { windowId, seq: h.seq, ptsUs: String(h.ptsUs), byteLength: data.byteLength };
  };
  const save = (make: () => ChannelTraceRecord | null) => {
    if (!active) return;
    try {
      const record = make();
      if (record) { if (records.length < limit) records.push(record); else dropped++; }
    } catch { parseErrors++; } // Diagnostics must never break native message delivery.
  };
  const isChannelFetch = (input: RequestInfo | URL) => {
    try {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(raw);
      return (url.protocol === "ipc:" || url.hostname === "ipc.localhost")
        && decodeURIComponent(url.pathname.slice(1)) === "plugin:__TAURI_CHANNEL__|fetch";
    } catch { return false; }
  };
  const tracedFetch: typeof fetch = function(this: TraceHost, input, init) {
    if (!isChannelFetch(input)) return originalFetch.call(this, input, init);
    const start = performance.now(), startUnixMs = performance.timeOrigin + start;
    return originalFetch.call(this, input, init).then(response => {
      const headersUnixMs = unixNow(), originalRead = response.arrayBuffer;
      try {
        response.arrayBuffer = function() {
          return originalRead.call(this).then(data => {
            const end = performance.now();
            save(() => {
              const id = identity(data);
              return id ? { ...id, kind: "fetch", startUnixMs, headersUnixMs,
                endUnixMs: performance.timeOrigin + end, elapsedMs: end - start } : null;
            });
            return data;
          });
        };
      } catch { parseErrors++; }
      return response; // Same Response and bytes; no clone, second body read or internal-function override.
    });
  };
  const bindChannel = (id: number) => {
    if (bound.has(id)) throw new Error("Channel already traced");
    const original = callbacks.get(id);
    if (!original) throw new Error("Owned Channel callback not found; refusing invented timings");
    const wrapped: Callback = function(value) {
      const callbackUnixMs = unixNow();
      save(() => {
        const frame = identity((value as { message?: unknown } | null)?.message);
        return frame ? { ...frame, kind: "callback", callbackUnixMs } : null;
      });
      return original(value);
    };
    callbacks.set(id, wrapped); bound.set(id, { original, wrapped });
  };
  host.fetch = tracedFetch;
  return {
    bindChannel,
    createChannel: (onFrame: (frame: ArrayBuffer) => void) => {
      const channel = new Channel<ArrayBuffer>(onFrame); bindChannel(channel.id); return channel;
    },
    snapshot: (): ChannelTraceSnapshot => ({ records: records.slice(), dropped, parseErrors }),
    stop: () => {
      active = false;
      if (host.fetch === tracedFetch) host.fetch = originalFetch;
      for (const [id, entry] of bound) if (callbacks.get(id) === entry.wrapped) callbacks.set(id, entry.original);
      bound.clear();
    },
  };
}

/** Match all three wire identities. Missing/ambiguous phases remain null. */
export function summarizeChannelTrace(snapshot: ChannelTraceSnapshot, samples: ChannelTraceSample[], windowId: string) {
  const index = new Map<string, ChannelTraceRecord[]>();
  const key = (seq: number, pts: string) => `${seq}:${pts}`;
  let invalid = 0;
  for (const record of snapshot.records) {
    if (record.windowId !== windowId) continue;
    const times = record.kind === "fetch" ? [record.startUnixMs, record.headersUnixMs, record.endUnixMs, record.elapsedMs] : [record.callbackUnixMs];
    if (!Number.isSafeInteger(record.seq) || record.seq < 0 || !/^\d+$/.test(record.ptsUs)
      || !times.every(Number.isFinite) || (record.kind === "fetch" && (record.elapsedMs < 0 || record.headersUnixMs < record.startUnixMs || record.endUnixMs < record.headersUnixMs))) {
      invalid++; continue;
    }
    const k = key(record.seq, record.ptsUs); const list = index.get(k) ?? [];
    list.push(record); index.set(k, list);
  }
  let ambiguous = 0, callbackMatched = 0, fetchMatched = 0;
  const joined = samples.map(sample => {
    const candidates = index.get(key(sample.renderedSeq, sample.senderPtsUs)) ?? [];
    const callbacks = candidates.filter(r => r.kind === "callback");
    const fetches = candidates.filter(r => r.kind === "fetch");
    if (callbacks.length > 1 || fetches.length > 1) ambiguous++;
    const callback = callbacks.length === 1 ? callbacks[0] : null;
    const fetch = fetches.length === 1 ? fetches[0] : null;
    if (callback) callbackMatched++; if (fetch) fetchMatched++;
    const native = sample.nativeReceivedUnixMs;
    return { renderedSeq: sample.renderedSeq, senderPtsUs: sample.senderPtsUs,
      path: fetch ? "observed-fetch" : "no-unique-fetch-observed",
      byteLength: callback?.byteLength ?? fetch?.byteLength ?? null,
      nativeToFetchStartMs: fetch && native !== null ? fetch.startUnixMs - native : null,
      fetchRoundTripMs: fetch?.elapsedMs ?? null,
      fetchResponseHeadersMs: fetch ? fetch.headersUnixMs - fetch.startUnixMs : null,
      fetchBodyMs: fetch ? fetch.endUnixMs - fetch.headersUnixMs : null,
      fetchResolvedToCallbackMs: callback && fetch ? callback.callbackUnixMs - fetch.endUnixMs : null,
      nativeToCallbackMs: callback && native !== null ? callback.callbackUnixMs - native : null,
      callbackToDecoderMs: callback ? sample.receivedUnixMs - callback.callbackUnixMs : null,
    };
  });
  const fields = ["nativeToFetchStartMs", "fetchRoundTripMs", "fetchResponseHeadersMs", "fetchBodyMs", "fetchResolvedToCallbackMs", "nativeToCallbackMs", "callbackToDecoderMs"] as const;
  return { scope: "owned WebView channel fetch and raw callback; adds opt-in parsing/microtasks, not a production optimization",
    recorded: snapshot.records.length, dropped: snapshot.dropped, parseErrors: snapshot.parseErrors, invalid, ambiguous,
    samples: samples.length, callbackMatched, fetchMatched,
    callbackCoverageComplete: samples.length > 0 && callbackMatched === samples.length && snapshot.dropped === 0 && snapshot.parseErrors === 0 && invalid === 0 && ambiguous === 0,
    summaryMs: Object.fromEntries(fields.map(field => {
      const values = joined.map(r => r[field]).filter((v): v is number => v !== null && Number.isFinite(v)).sort((a,b)=>a-b);
      const at = (p: number) => values.length ? values[Math.round((values.length-1)*p)] : null;
      return [field, { samples: values.length, p50: at(.5), p95: at(.95), p99: at(.99) }];
    })), joined, records: snapshot.records };
}
