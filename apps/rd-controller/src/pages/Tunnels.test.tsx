// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Tunnels } from "./Tunnels";

const { callMock, nativeMock } = vi.hoisted(() => ({ callMock: vi.fn(), nativeMock: vi.fn(() => true) }));
vi.mock("../api/bridge", () => ({ call: callMock, isTauriRuntime: nativeMock }));

const saved = {
  id: "rule-1", name: "开发站点", deviceId: "device-1", protocol: "tcp", listenAddr: "127.0.0.1:8080", target: "127.0.0.1:3000", sshUser: "", runtime: null, sshCommand: null,
};
beforeEach(() => {
  localStorage.clear(); nativeMock.mockReturnValue(true); callMock.mockReset();
  callMock.mockImplementation(async (cmd: string) => {
    if (cmd === "list_devices") return [{ id: "device-1", name: "工作站", addr: "192.168.1.2:21118", online: false }];
    if (cmd === "tunnel_list") return [];
    if (cmd === "connect_device") return { hostVersion: "0.4.7" };
    if (cmd === "tunnel_save") return [saved];
    if (cmd === "tunnel_start") return [{ ...saved, runtime: { running: true, activeConnections: 0, totalConnections: 0, sentBytes: 0, receivedBytes: 0, failures: 0, lastError: null } }];
    return [];
  });
});
afterEach(cleanup);

describe("端口映射", () => {
  it("saves a per-device rule without automatically opening a listener", async () => {
    render(<Tunnels />);
    await waitFor(() => expect((screen.getByLabelText("远端设备") as HTMLSelectElement).value).toBe("device-1"));
    fireEvent.change(screen.getByLabelText("规则名称"), { target: { value: "开发站点" } });
    fireEvent.click(screen.getByRole("button", { name: "保存规则" }));
    await screen.findByText("开发站点");
    expect(callMock).toHaveBeenCalledWith("tunnel_save", { rule: expect.objectContaining({ deviceId: "device-1", listenAddr: "127.0.0.1:8080", target: "127.0.0.1:3000" }) });
    expect(callMock.mock.calls.some(([cmd]) => cmd === "tunnel_start")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "连接并启动" }));
    await screen.findByText("监听中");
    const commands = callMock.mock.calls.map(([cmd]) => cmd);
    expect(commands.indexOf("connect_device")).toBeLessThan(commands.indexOf("tunnel_start"));
    fireEvent.click(screen.getByRole("button", { name: "停止" }));
    await waitFor(() => expect(callMock).toHaveBeenCalledWith("tunnel_stop", { id: "rule-1" }));
  });

  it("SSH preset targets remote port 22 and does not collect credentials", async () => {
    render(<Tunnels />);
    await waitFor(() => expect((screen.getByLabelText("远端设备") as HTMLSelectElement).value).toBe("device-1"));
    fireEvent.change(screen.getByLabelText("用途"), { target: { value: "ssh" } });
    expect((screen.getByLabelText("本机监听地址") as HTMLInputElement).value).toBe("127.0.0.1:2222");
    expect((screen.getByLabelText("远端目标地址") as HTMLInputElement).value).toBe("127.0.0.1:22");
    fireEvent.change(screen.getByLabelText("远端 SSH 用户名"), { target: { value: "alice" } });
    fireEvent.click(screen.getByRole("button", { name: "保存规则" }));
    await waitFor(() => expect(callMock).toHaveBeenCalledWith("tunnel_save", { rule: expect.objectContaining({ protocol: "tcp", sshUser: "alice", target: "127.0.0.1:22" }) }));
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it("shows a real start failure instead of reporting a working tunnel", async () => {
    callMock.mockImplementation(async (cmd: string) => {
      if (cmd === "list_devices") return [{ id: "device-1", name: "工作站", addr: "192.168.1.2:21118" }];
      if (cmd === "tunnel_list") return [saved];
      if (cmd === "connect_device") return {};
      if (cmd === "tunnel_start") throw new Error("本地 TCP 端口被占用");
      return [];
    });
    render(<Tunnels />);
    fireEvent.click(await screen.findByRole("button", { name: "连接并启动" }));
    expect((await screen.findByRole("alert")).textContent).toContain("端口被占用");
    expect(screen.queryByText("监听中")).toBeNull();
  });

  it("browser preview never starts a listener", async () => {
    nativeMock.mockReturnValue(false);
    render(<Tunnels />);
    await screen.findByText(/浏览器预览不会创建真实网络监听/);
    expect(callMock).not.toHaveBeenCalled();
  });
});
