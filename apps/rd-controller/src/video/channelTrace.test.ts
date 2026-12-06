import { afterEach, describe, expect, it, vi } from "vitest";
import { installChannelTrace, summarizeChannelTrace, type ChannelTraceRecord, type TraceHost } from "./channelTrace";
afterEach(() => vi.restoreAllMocks());
const url = "http://ipc.localhost/plugin%3A__TAURI_CHANNEL__%7Cfetch";
function frame(windowId = 7n, seq = 4, pts = 100n) {
  const bytes = new Uint8Array(30); bytes[0] = 1;
  const d = new DataView(bytes.buffer); d.setBigUint64(1, windowId, true);
  d.setUint32(9, seq, true); d.setBigUint64(13, pts, true); d.setUint32(22, 4, true);
  return bytes.buffer;
}
function fixture(data = frame()) {
  const response = new Response(data); const original = vi.fn(() => "original callback");
  const callbacks = new Map<number, (value: unknown) => unknown>([[9, original]]);
  const host: TraceHost = { fetch: vi.fn(async () => response) };
  return { host, response, original, callbacks };
}
const sample = { renderedSeq: 4, senderPtsUs: "100", receivedUnixMs: 130, nativeReceivedUnixMs: 100 };
const callback: ChannelTraceRecord = { windowId: "7", seq: 4, ptsUs: "100", byteLength: 30, kind: "callback", callbackUnixMs: 125 };
const fetchRecord: ChannelTraceRecord = { windowId: "7", seq: 4, ptsUs: "100", byteLength: 30, kind: "fetch", startUnixMs: 110, headersUnixMs: 118, endUnixMs: 120, elapsedMs: 10 };
describe("owned native channel diagnostics", () => {
  it("preserves fetch receiver/arguments, Response identity and one body read, then restores hooks", async () => {
    const { host, response, original, callbacks } = fixture(); const input = { method: "POST" };
    const fetch = vi.fn(function(this: TraceHost, received: RequestInfo | URL, options?: RequestInit) {
      expect(this).toBe(host); expect(received).toBe(url); expect(options).toBe(input); return Promise.resolve(response);
    }); host.fetch = fetch;
    const trace = installChannelTrace(host, callbacks, "7"); trace.bindChannel(9);
    expect(await host.fetch(url, input)).toBe(response);
    expect(await response.arrayBuffer()).toEqual(frame()); expect(response.bodyUsed).toBe(true);
    expect(callbacks.get(9)?.({ message: frame(), index: 0 })).toBe("original callback");
    expect(trace.snapshot().records.map(r=>r.kind)).toEqual(["fetch", "callback"]);
    trace.stop(); trace.stop(); expect(host.fetch).toBe(fetch); expect(callbacks.get(9)).toBe(original);
  });
  it("ignores other windows and preserves unrelated fetch promises", async () => {
    const { host, response, callbacks } = fixture(frame(8n)); const pending = Promise.resolve(response);
    host.fetch = vi.fn(() => pending); const trace = installChannelTrace(host, callbacks, "7"); trace.bindChannel(9);
    expect(host.fetch("http://127.0.0.1:1420/other")).toBe(pending);
    await host.fetch(url); await response.arrayBuffer(); callbacks.get(9)?.({ message: frame(8n) });
    expect(trace.snapshot()).toEqual({ records: [], dropped: 0, parseErrors: 0 }); trace.stop();
  });
  it("keeps delivery working after parser failure and capacity overflow", async () => {
    const { host, response, callbacks, original } = fixture();
    const trace = installChannelTrace(host, callbacks, "7", 1); trace.bindChannel(9);
    await host.fetch(url); await response.arrayBuffer(); callbacks.get(9)?.({ message: frame() });
    const bad = frame(); new DataView(bad).setUint32(22, 999, true); callbacks.get(9)?.({ message: bad });
    expect(trace.snapshot()).toMatchObject({ dropped: 1, parseErrors: 1 }); expect(original).toHaveBeenCalledTimes(2); trace.stop();
  });
  it("propagates fetch rejection, ignores late reads and never reinstalls a deleted channel", async () => {
    const { host, response, callbacks } = fixture(); let resolve!: (r: Response) => void;
    host.fetch = vi.fn(() => new Promise<Response>(r=>{ resolve=r; }));
    const trace = installChannelTrace(host, callbacks, "7"); trace.bindChannel(9); const pending = host.fetch(url);
    callbacks.delete(9); trace.stop(); resolve(response); await (await pending).arrayBuffer();
    expect(trace.snapshot().records).toEqual([]); expect(callbacks.has(9)).toBe(false);
    const error = new Error("native fetch failed"); host.fetch = vi.fn(() => Promise.reject(error));
    const trace2 = installChannelTrace(host, callbacks, "7"); await expect(host.fetch(url)).rejects.toBe(error); trace2.stop();
  });
  it("refuses missing callback identities and leaves newer hooks intact", () => {
    const { host, callbacks } = fixture(); const trace = installChannelTrace(host, callbacks, "7");
    expect(()=>trace.bindChannel(8)).toThrow("not found"); trace.bindChannel(9); expect(()=>trace.bindChannel(9)).toThrow("already");
    const newer = vi.fn(async()=>new Response()); host.fetch = newer;
    const laterCallback = vi.fn(); callbacks.set(9, laterCallback); trace.stop();
    expect(host.fetch).toBe(newer); expect(callbacks.get(9)).toBe(laterCallback);
  });
});
describe("channel timing association", () => {
  it("joins window, sequence and PTS regardless of arrival order", () => {
    const records = [callback, { ...fetchRecord, ptsUs: "101" }, { ...callback, windowId: "8" }, fetchRecord];
    const summary = summarizeChannelTrace({ records, dropped: 0, parseErrors: 0 }, [sample], "7");
    expect(summary.callbackCoverageComplete).toBe(true);
    expect(summary.joined[0]).toMatchObject({ path: "observed-fetch", nativeToFetchStartMs: 10, fetchRoundTripMs: 10,
      fetchResponseHeadersMs: 8, fetchBodyMs: 2, fetchResolvedToCallbackMs: 5, nativeToCallbackMs: 25, callbackToDecoderMs: 5 });
  });
  it("keeps missing, ambiguous and invalid phases null", () => {
    const direct = summarizeChannelTrace({ records: [callback], dropped: 0, parseErrors: 0 }, [sample], "7");
    expect(direct.joined[0]).toMatchObject({ path: "no-unique-fetch-observed", nativeToFetchStartMs: null, fetchRoundTripMs: null });
    const ambiguous = summarizeChannelTrace({ records: [callback, callback, fetchRecord], dropped: 1, parseErrors: 0 }, [sample], "7");
    expect(ambiguous.callbackCoverageComplete).toBe(false); expect(ambiguous.joined[0]?.callbackToDecoderMs).toBeNull();
    const bad = summarizeChannelTrace({ records: [{ ...fetchRecord, elapsedMs: -1 }], dropped: 0, parseErrors: 0 }, [sample], "7");
    expect(bad.invalid).toBe(1); expect(bad.summaryMs.fetchRoundTripMs.p95).toBeNull();
    expect(summarizeChannelTrace({ records: [], dropped: 0, parseErrors: 0 }, [], "7").callbackCoverageComplete).toBe(false);
  });
});
