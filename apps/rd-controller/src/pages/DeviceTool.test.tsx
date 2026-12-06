// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeviceTool } from "./DeviceTool";
const { callMock } = vi.hoisted(() => ({ callMock: vi.fn() }));
vi.mock("../api/bridge", () => ({ call: callMock, isTauriRuntime: () => false }));
vi.mock("../files/FileTransferWorkspace", () => ({ FileTransferWorkspace: ({ deviceId }: { deviceId: string }) => <div>双栏工作区 {deviceId}</div> }));
afterEach(() => { cleanup(); callMock.mockReset(); });
describe("独立工具无需打开桌面", () => {
  it("connects a chosen offline device directly into the file tool", async () => {
    callMock.mockImplementation(async (cmd: string) => cmd === "list_devices" ? [{ id: "tool-device", name: "办公电脑", addr: "192.168.1.2", online: false, macAddrs: [] }] : {});
    render(<DeviceTool kind="files" />);
    const button = await screen.findByRole("button", { name: "连接并打开文件传输" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await screen.findByText("双栏工作区 tool-device");
    expect(callMock).toHaveBeenCalledWith("connect_device", { id: "tool-device" });
    expect(callMock.mock.calls.some(([cmd]) => cmd === "open_window")).toBe(false);
  });
  it("wake reports packet sending without inventing a successful boot", async () => {
    callMock.mockImplementation(async (cmd: string) => cmd === "list_devices" ? [{ id: "wake-device", name: "办公电脑", addr: "192.168.1.2", online: false, macAddrs: ["AA:BB:CC:DD:EE:FF"] }] : {});
    render(<DeviceTool kind="wake" />);
    fireEvent.click(await screen.findByRole("button", { name: "发送唤醒包" }));
    await screen.findByRole("status");
    expect(callMock).toHaveBeenCalledWith("wake_device", { id: "wake-device" });
    expect(screen.getByText(/是否成功开机取决于/)).toBeTruthy();
  });
});
