// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickLauncher } from "./QuickLauncher";
import type { LauncherCatalog } from "../api/launcher";
const { callMock } = vi.hoisted(() => ({ callMock: vi.fn() }));
vi.mock("../api/bridge", () => ({ call: callMock, isTauriRuntime: () => false }));
const catalog = (name = "编辑器", count = 1): LauncherCatalog => ({ version: 1, platform: "windows", canScan: true, canLaunch: true, lastScanUnix: 0, warnings: [], applications: Array.from({ length: count }, (_, i) => ({ id: `app-${i}`, name: `${name}${i || ""}`, path: `C:\\Apps\\${i}.exe`, kind: "executable", custom: false, available: true, source: "开始菜单" })) });
function mock(online = true) {
  callMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
    if (command === "list_devices") return [{ id: "office", name: "办公电脑", online, addr: "192.168.1.2" }];
    if (command === "launcher_action") return { catalog: catalog(), launchedId: null, message: (args?.request as { action: string }).action === "launch" ? "已将应用交给系统打开" : "" };
    return {};
  });
}
afterEach(() => { cleanup(); callMock.mockReset(); });

describe("快速启动的执行端和真实操作反馈", () => {
  it("loads a cached local catalog without scanning or launching automatically", async () => {
    mock(); render(<QuickLauncher />);
    await screen.findByRole("button", { name: "打开 编辑器" });
    expect(callMock).toHaveBeenCalledWith("launcher_action", { request: { deviceId: null, action: "list" } });
    expect(callMock.mock.calls.some(([, args]) => ["launch", "scan"].includes(args?.request?.action))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "打开 编辑器" }));
    await screen.findByRole("status");
    expect(callMock).toHaveBeenCalledWith("launcher_action", { request: { deviceId: null, action: "launch", id: "app-0" } });
  });
  it("connects a remote device and sends the launcher request to that device without opening a desktop", async () => {
    mock(false); render(<QuickLauncher />);
    await screen.findByRole("option", { name: /办公电脑/ });
    fireEvent.change(screen.getByRole("combobox", { name: "启动位置" }), { target: { value: "office" } });
    fireEvent.click(screen.getByRole("button", { name: "连接并加载应用" }));
    await screen.findByRole("button", { name: "打开 编辑器" });
    expect(callMock).toHaveBeenCalledWith("connect_device", { id: "office" });
    fireEvent.click(screen.getByRole("button", { name: "扫描应用" }));
    await waitFor(() => expect(callMock).toHaveBeenCalledWith("launcher_action", { request: { deviceId: "office", action: "scan" } }));
    expect(callMock.mock.calls.some(([command]) => command === "open_window")).toBe(false);
  });
  it("adds a remote application using the browsed remote path", async () => {
    mock(); const previous = callMock.getMockImplementation()!;
    callMock.mockImplementation(async (command: string, args) => command === "file_list" ? { path: "D:\\应用", entries: [{ name: "编辑器.lnk", dir: false, size: 20 }] } : previous(command, args));
    render(<QuickLauncher />); await screen.findByRole("option", { name: /办公电脑/ });
    fireEvent.change(screen.getByRole("combobox", { name: "启动位置" }), { target: { value: "office" } });
    await screen.findByRole("button", { name: "打开 编辑器" });
    fireEvent.click(screen.getByRole("button", { name: "添加应用" }));
    fireEvent.click(screen.getByRole("button", { name: "浏览远端" }));
    fireEvent.click(await screen.findByRole("button", { name: /编辑器.lnk/ }));
    expect((screen.getByRole("textbox", { name: "应用路径" }) as HTMLInputElement).value).toBe("D:\\应用\\编辑器.lnk");
    fireEvent.click(screen.getByRole("button", { name: "保存应用" }));
    await waitFor(() => expect(callMock).toHaveBeenCalledWith("launcher_action", { request: { deviceId: "office", action: "add", name: "", path: "D:\\应用\\编辑器.lnk" } }));
    expect(callMock).toHaveBeenCalledWith("file_list", { deviceId: "office", path: "" });
  });
  it("bounds rendered results, searches, and disables stale application paths", async () => {
    mock(); const many = catalog("应用", 101); many.applications[0].available = false;
    const previous = callMock.getMockImplementation()!;
    callMock.mockImplementation(async (command, args) => command === "launcher_action" ? { catalog: many, launchedId: null, message: "" } : previous(command, args));
    render(<QuickLauncher />); await screen.findByRole("button", { name: "打开 应用" });
    expect(screen.getAllByRole("article")).toHaveLength(50);
    expect((screen.getByRole("button", { name: "打开 应用" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "下一页" })); expect(screen.getByText("2 / 3")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "搜索应用" }), { target: { value: "应用100" } });
    expect(screen.getAllByRole("article")).toHaveLength(1); expect(screen.getByText("应用100")).toBeTruthy();
  });
  it("shows backend failures without claiming a successful launch", async () => {
    mock(); const previous = callMock.getMockImplementation()!;
    callMock.mockImplementation(async (command, args) => {
      if (command === "launcher_action" && args.request.action === "launch") throw new Error("被控端已暂停共享");
      return previous(command, args);
    });
    render(<QuickLauncher />); fireEvent.click(await screen.findByRole("button", { name: "打开 编辑器" }));
    expect((await screen.findByRole("alert")).textContent).toContain("被控端已暂停共享");
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("ignores a late local response after switching to a remote catalog", async () => {
    mock(); const previous = callMock.getMockImplementation()!;
    let resolveLocal!: (value: unknown) => void;
    callMock.mockImplementation(async (command, args) => command === "launcher_action" && !args.request.deviceId ? new Promise(resolve => { resolveLocal = resolve; }) : previous(command, args));
    render(<QuickLauncher />); await screen.findByRole("option", { name: /办公电脑/ });
    fireEvent.change(screen.getByRole("combobox", { name: "启动位置" }), { target: { value: "office" } });
    await screen.findByRole("button", { name: "打开 编辑器" });
    resolveLocal({ catalog: catalog("本机旧结果"), launchedId: null, message: "" });
    await waitFor(() => expect(screen.queryByText("本机旧结果")).toBeNull());
  });
});
