// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ native: true, call: vi.fn() }));
vi.mock("../api/bridge", () => ({ isTauriRuntime: () => fixture.native, call: fixture.call }));
beforeEach(() => { vi.resetModules(); fixture.native = true; fixture.call.mockReset(); localStorage.clear(); });

describe("原生界面模式提交", () => {
  it("启动时原生值覆盖尚未刷盘的WebView镜像", async () => {
    localStorage.setItem("rd.advancedMode", "0"); fixture.call.mockResolvedValue(true);
    const mode = await import("./advancedMode"); await mode.initializeAdvancedMode();
    expect(mode.loadAdvancedMode()).toBe(true);
    expect(localStorage.getItem(mode.ADVANCED_MODE_KEY)).toBe("1");
    expect(fixture.call).toHaveBeenCalledTimes(1);
  });
  it("首次迁移等待旧偏好写入原生存储，后续不反向覆盖", async () => {
    localStorage.setItem("rd.advancedMode", "1");
    fixture.call.mockResolvedValueOnce(null).mockResolvedValueOnce(undefined);
    const mode = await import("./advancedMode"); await mode.initializeAdvancedMode();
    expect(fixture.call).toHaveBeenNthCalledWith(2, "set_advanced_mode", { enabled: true });
    expect(mode.loadAdvancedMode()).toBe(true);
  });
  it("保存确认前不广播成功、不改变当前模式", async () => {
    let commit!: () => void;
    fixture.call.mockImplementation(() => new Promise<void>(resolve => { commit = resolve; }));
    const mode = await import("./advancedMode"); const changed = vi.fn(); const off = mode.subscribeAdvancedMode(changed);
    const saving = mode.saveAdvancedMode(true);
    await vi.waitFor(() => expect(fixture.call).toHaveBeenCalled());
    expect(mode.loadAdvancedMode()).toBe(false); expect(changed).not.toHaveBeenCalled();
    commit(); await saving;
    expect(mode.loadAdvancedMode()).toBe(true); expect(changed).toHaveBeenCalledExactlyOnceWith(true); off();
  });
  it("写失败保留旧模式，下一次重试不会被失败的队列阻塞", async () => {
    const mode = await import("./advancedMode");
    fixture.call.mockRejectedValueOnce(new Error("disk fixture")).mockResolvedValueOnce(undefined);
    await expect(mode.saveAdvancedMode(true)).rejects.toThrow("disk fixture");
    expect(mode.loadAdvancedMode()).toBe(false);
    await mode.saveAdvancedMode(true); expect(mode.loadAdvancedMode()).toBe(true);
  });
  it("快速请求按提交顺序写入，旧请求不覆盖新选择", async () => {
    const releases: (() => void)[] = [];
    fixture.call.mockImplementation(() => new Promise<void>(resolve => releases.push(resolve)));
    const mode = await import("./advancedMode"); const first = mode.saveAdvancedMode(true); const last = mode.saveAdvancedMode(false);
    await vi.waitFor(() => expect(fixture.call).toHaveBeenCalledTimes(1));
    releases[0]!(); await first;
    await vi.waitFor(() => expect(fixture.call).toHaveBeenCalledTimes(2));
    releases[1]!(); await last; expect(mode.loadAdvancedMode()).toBe(false);
    expect(fixture.call.mock.calls.map(args => args[1])).toEqual([{ enabled: true }, { enabled: false }]);
  });
  it("读取失败时仍能打开简洁界面，并留下可见错误状态", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fixture.call.mockRejectedValue(new Error("corrupt fixture"));
    const mode = await import("./advancedMode"); await mode.initializeAdvancedMode();
    expect(mode.loadAdvancedMode()).toBe(false); expect(mode.loadAdvancedModeError()).toContain("无法读取"); log.mockRestore();
  });
});
