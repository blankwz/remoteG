// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ToolsMenu } from "./ToolsMenu";
import { saveAdvancedMode } from "./advancedMode";
afterEach(cleanup);

describe("更多 → 工具", () => {
  it("developer teaching appears only in advanced mode", () => {
    saveAdvancedMode(true);
    render(<ToolsMenu />);
    fireEvent.click(screen.getByRole("button", { name: "更多" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /工具/ }));
    expect(screen.getByText("开发者说明：场景、来源与复用模块")).toBeTruthy();
    expect(screen.getByText(/UU 远程双栏交互/)).toBeTruthy();
    expect(screen.getByText(/crates\/rd-tunnel/)).toBeTruthy();
    saveAdvancedMode(false);
  });
  it("provides real tool routes and closes the panel on selection", () => {
    render(<ToolsMenu />);
    fireEvent.click(screen.getByRole("button", { name: "更多" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /工具/ }));
    expect(screen.getByRole("dialog", { name: "更多工具" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /文件传输/ }).getAttribute("href")).toBe("#/files");
    expect(screen.getByRole("link", { name: /终端/ }).getAttribute("href")).toBe("#/tools/terminal");
    expect(screen.getByRole("link", { name: /端口映射/ }).getAttribute("href")).toBe("#/tunnels");
    expect(screen.getByRole("link", { name: /远程开机/ }).getAttribute("href")).toBe("#/tools/wake");
    expect(screen.getByRole("link", { name: /快速启动/ }).getAttribute("href")).toBe("#/tools/launcher");
    fireEvent.click(screen.getByRole("link", { name: /文件传输/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("Escape closes tools and restores focus to More", () => {
    render(<ToolsMenu />);
    const trigger = screen.getByRole("button", { name: "更多" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: /工具/ }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
