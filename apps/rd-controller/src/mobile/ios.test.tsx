// @vitest-environment jsdom
/**
 * iOS 初版运行时能力与顶部会话栏单元测试。
 *
 * 覆盖：
 * 1. iPhone / iPad（含 iPadOS 13+ 桌面 UA 伪装）平台识别；
 * 2. iOS 切后台再回到前台触发 `subscribeAppResume` 恢复回调；
 * 3. `IosSessionBar` 展示、快捷按钮触发与折叠/展开切换。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isIOS, isIPad, isMobileOS, subscribeAppResume } from "./ios";
import { IosSessionBar } from "./IosSessionBar";

const origUA = navigator.userAgent;
const origMaxTouch = navigator.maxTouchPoints;

function mockNavigator(ua: string, maxTouchPoints: number) {
  Object.defineProperty(navigator, "userAgent", {
    value: ua,
    configurable: true,
  });
  Object.defineProperty(navigator, "maxTouchPoints", {
    value: maxTouchPoints,
    configurable: true,
  });
}

afterEach(() => {
  cleanup();
  mockNavigator(origUA, origMaxTouch);
});

describe("iOS 平台识别与生命周期恢复", () => {
  it("能准确识别 iPhone 与 iPadOS 桌面 UA 伪装", () => {
    mockNavigator("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)", 5);
    expect(isIOS()).toBe(true);
    expect(isIPad()).toBe(false);
    expect(isMobileOS()).toBe(true);

    // iPadOS 13+ Safari/WKWebView 上报 Macintosh + maxTouchPoints = 5
    mockNavigator("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5);
    expect(isIPad()).toBe(true);
    expect(isIOS()).toBe(true);
    expect(isMobileOS()).toBe(true);

    // 真实 macOS 桌面端（maxTouchPoints = 0）不应误判为 iOS
    mockNavigator("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0);
    expect(isIPad()).toBe(false);
    expect(isIOS()).toBe(false);
    expect(isMobileOS()).toBe(false);
  });

  it("subscribeAppResume 在从 hidden 回到 visible 时触发恢复回调", () => {
    const onResume = vi.fn();
    const unsub = subscribeAppResume(onResume);

    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(onResume).not.toHaveBeenCalled();

    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(onResume).toHaveBeenCalledTimes(1);

    unsub();
  });
});

describe("IosSessionBar 顶部极简会话状态栏", () => {
  it("渲染设备名、链路标签并支持折叠/展开与快捷切换", () => {
    const onToggleInputMode = vi.fn();
    const onToggleDeck = vi.fn();
    const onToggleKeyboard = vi.fn();
    const onResetZoom = vi.fn();
    const onBackDevices = vi.fn();

    render(
      <IosSessionBar
        deviceName="MacBook-Pro"
        routeTag="LAN 直连"
        inputMode="trackpad"
        deckOpen={false}
        keyboardOpen={false}
        zoomScale={2.0}
        onToggleInputMode={onToggleInputMode}
        onToggleDeck={onToggleDeck}
        onToggleKeyboard={onToggleKeyboard}
        onResetZoom={onResetZoom}
        onBackDevices={onBackDevices}
      />,
    );

    expect(screen.getByText("MacBook-Pro")).toBeTruthy();
    expect(screen.getByText("LAN 直连")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "重置画面缩放" }));
    expect(onResetZoom).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "切换分屏触控底座" }));
    expect(onToggleDeck).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "切换快捷键盘条" }));
    expect(onToggleKeyboard).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "收起移动端会话状态栏" }));
    expect(screen.getByRole("button", { name: "展开移动端会话状态栏" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "展开移动端会话状态栏" }));
    fireEvent.click(screen.getByRole("button", { name: "返回设备列表" }));
    expect(onBackDevices).toHaveBeenCalledTimes(1);
  });
});
