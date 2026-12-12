// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Nav } from "../App";
import { DeviceToolsButton } from "./ToolsMenu";
import { saveAdvancedMode } from "./advancedMode";
afterEach(cleanup);

const sampleDevice = { id: "dev-1", name: "开发机", addr: "192.168.1.20:21118", online: true };

describe("设备卡片工具按钮与无「更多」顶栏", () => {
  it("顶部桌面/移动导航不再显示「更多」菜单", () => {
    const { rerender } = render(<Nav active="devices" isMobile={false} />);
    expect(screen.queryByRole("button", { name: "更多" })).toBeNull();
    rerender(<Nav active="devices" isMobile />);
    expect(screen.queryByRole("button", { name: "更多" })).toBeNull();
  });

  it("developer teaching appears only in advanced mode", () => {
    saveAdvancedMode(true);
    render(<DeviceToolsButton device={sampleDevice} />);
    fireEvent.click(screen.getByRole("button", { name: "开发机 的工具" }));
    expect(screen.getByText("开发者说明：场景、来源与复用模块")).toBeTruthy();
    expect(screen.getByText(/UU 远程双栏交互/)).toBeTruthy();
    expect(screen.getByText(/crates\/rd-tunnel/)).toBeTruthy();
    saveAdvancedMode(false);
  });

  it("provides device-bound tool routes in one click and closes on selection", () => {
    render(<DeviceToolsButton device={sampleDevice} />);
    fireEvent.click(screen.getByRole("button", { name: "开发机 的工具" }));
    expect(screen.getByRole("dialog", { name: "开发机 工具" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /文件传输/ }).getAttribute("href")).toBe("#/files/dev-1");
    expect(screen.getByRole("link", { name: /终端/ }).getAttribute("href")).toBe("#/tools/terminal/dev-1");
    expect(screen.getByRole("link", { name: /端口映射/ }).getAttribute("href")).toBe("#/tunnels/dev-1");
    expect(screen.getByRole("link", { name: /远程开机/ }).getAttribute("href")).toBe("#/tools/wake/dev-1");
    expect(screen.getByRole("link", { name: /快速启动/ }).getAttribute("href")).toBe("#/tools/launcher/dev-1");
    fireEvent.click(screen.getByRole("link", { name: /文件传输/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape closes tools and restores focus to the card Tools button", () => {
    render(<DeviceToolsButton device={sampleDevice} />);
    const trigger = screen.getByRole("button", { name: "开发机 的工具" });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "开发机 工具" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
