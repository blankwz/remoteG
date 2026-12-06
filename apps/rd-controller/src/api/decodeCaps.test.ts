import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { call } from "./bridge";
vi.mock("./bridge", () => ({ call: vi.fn() }));
beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("rd.controller.decodeCapsInitialization")];
  vi.resetModules(); vi.clearAllMocks();
});
afterEach(() => vi.unstubAllGlobals());

it("shares one startup probe and lets an awaited explicit codec choice remain last", async () => {
  const pending: Array<(value: { supported: boolean }) => void> = [];
  const probe = vi.fn(() => new Promise<{ supported: boolean }>(resolve => pending.push(resolve)));
  vi.stubGlobal("VideoDecoder", { isConfigSupported: probe });
  vi.mocked(call).mockResolvedValue(undefined);
  const api = await import("./devices");
  const first = api.initializeDecodeCaps(), second = api.initializeDecodeCaps();
  expect(first).toBe(second); expect(probe).toHaveBeenCalledTimes(4); expect(call).not.toHaveBeenCalled();
  pending.forEach(resolve => resolve({ supported: true })); await first;
  const fixed = { h264Baseline420: true, h264High444: false, hevc: false, av1: false };
  await api.setDecodeCaps(fixed); await api.initializeDecodeCaps();
  expect(call).toHaveBeenCalledTimes(2);
  expect(call).toHaveBeenLastCalledWith("set_decode_caps", { caps: fixed });
});
it("keeps rejected codec support false instead of inventing capabilities", async () => {
  vi.stubGlobal("VideoDecoder", { isConfigSupported: vi.fn(() => Promise.reject(new Error("unsupported"))) });
  vi.mocked(call).mockResolvedValue(undefined);
  const api = await import("./devices"); await api.initializeDecodeCaps();
  expect(call).toHaveBeenCalledWith("set_decode_caps", { caps: { h264Baseline420: false, h264High444: false, hevc: false, av1: false } });
});
it("propagates a native report failure through the shared initialization promise", async () => {
  vi.stubGlobal("VideoDecoder", { isConfigSupported: vi.fn(async () => ({ supported: true })) });
  const error = new Error("native report failed"); vi.mocked(call).mockRejectedValue(error);
  const api = await import("./devices"); const first = api.initializeDecodeCaps();
  await expect(first).rejects.toBe(error); expect(api.initializeDecodeCaps()).toBe(first);
});
it("keeps the same pending initialization across separate module instances", async () => {
  const resolvers: Array<(value: { supported: boolean }) => void> = [];
  const probe = vi.fn(() => new Promise<{ supported: boolean }>(resolve => resolvers.push(resolve)));
  vi.stubGlobal("VideoDecoder", { isConfigSupported: probe }); vi.mocked(call).mockResolvedValue(undefined);
  const firstApi = await import("./devices"); const first = firstApi.initializeDecodeCaps();
  vi.resetModules(); const secondApi = await import("./devices");
  expect(secondApi.initializeDecodeCaps()).toBe(first); expect(probe).toHaveBeenCalledTimes(4);
  resolvers.forEach(resolve => resolve({ supported: true })); await first;
});
