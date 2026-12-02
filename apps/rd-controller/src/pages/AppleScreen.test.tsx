// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { axeScan } from "../testing/axeScan";
import { deepLinkToHash, parseRdDeepLink } from "../api/deepLink";
import { domKeyToX11Keysym } from "../api/appleScreen";
import { InputMapper } from "../input/InputMapper";
import { AppleScreen } from "./AppleScreen";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("深度链接解析器 (OpenScreens AppLink 范式)", () => {
  it("解析 rd://open、rd://connect、rd://apple 与 vnc:// 为对应前端 hash 路由", () => {
    const d1 = parseRdDeepLink("rd://open?id=mac-studio");
    expect(d1).toEqual({ kind: "device", deviceId: "mac-studio" });
    expect(deepLinkToHash(d1!)).toBe("#/session/mac-studio");

    const d2 = parseRdDeepLink("rd://connect/dev-42");
    expect(d2).toEqual({ kind: "device", deviceId: "dev-42" });

    const a1 = parseRdDeepLink("vnc://192.168.1.20:5900");
    expect(a1).toEqual({ kind: "appleScreen", host: "192.168.1.20:5900" });
    expect(deepLinkToHash(a1!)).toBe("#/apple-screen?host=192.168.1.20%3A5900");

    const a2 = parseRdDeepLink("rd://apple/192.168.1.30");
    expect(a2).toEqual({ kind: "appleScreen", host: "192.168.1.30" });

    expect(parseRdDeepLink("not-a-url")).toBeNull();
  });
});

describe("InputMapper 跨键盘布局字符模式 (OpenScreens KeyboardLayout 范式)", () => {
  it("character 模式下 Option 组合符号直接走 text 注入，快捷键仍走扫描码", () => {
    const keys: unknown[] = [];
    const texts: string[] = [];
    const mapper = new InputMapper(
      {
        key: (p) => keys.push(p),
        text: (t) => texts.push(t),
      },
      { keyboardMode: "character" },
    );

    // 模拟德/法/土键盘 Option+Q 输出 '@'
    const res1 = mapper.handleKeyDown({
      code: "KeyQ",
      key: "@",
      ctrlKey: false,
      shiftKey: false,
      altKey: true,
      metaKey: false,
      isComposing: false,
    });
    expect(res1).toBe("forwarded");
    expect(texts).toEqual(["@"]);
    expect(keys).toHaveLength(0);

    // Ctrl+C 快捷键依然走物理扫描码
    const res2 = mapper.handleKeyDown({
      code: "KeyC",
      key: "c",
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      isComposing: false,
    });
    expect(res2).toBe("forwarded");
    expect(keys).toHaveLength(1);
  });
});

describe("AppleScreen 原生屏幕共享页面与 keysym 映射", () => {
  it("常用特殊键与 ASCII/Unicode 字符正确映射到 X11 keysym", () => {
    expect(domKeyToX11Keysym("Enter")).toBe(0xff0d);
    expect(domKeyToX11Keysym("Escape")).toBe(0xff1b);
    expect(domKeyToX11Keysym("A")).toBe(65);
    expect(domKeyToX11Keysym("中")).toBe(0x0100_0000 | "中".charCodeAt(0));
  });

  it("页面渲染完整且通过无障碍门禁", async () => {
    const { container } = render(<AppleScreen />);
    expect(screen.getByText(/Apple 原生屏幕共享/)).toBeTruthy();
    const input = screen.getByLabelText("目标 Mac 地址");
    fireEvent.change(input, { target: { value: "192.168.1.20" } });
    expect((screen.getByText("探测能力") as HTMLButtonElement).disabled).toBe(false);

    const results = await axeScan(container);
    const bad = results.violations.filter(
      (v) => v.id === "aria-hidden-focus" || v.id === "nested-interactive",
    );
    expect(bad).toEqual([]);
    vi.restoreAllMocks();
  });
});
