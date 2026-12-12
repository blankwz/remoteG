// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeviceDto } from "../api/devices";
import { saveLocale } from "../i18n";
import { MultiHostDock } from "./MultiHostDock";

const SAMPLE: DeviceDto[] = [
  { id: "d1", name: "家里电脑", addr: "192.168.1.10:21118", fingerprintHex: "aa", addedAt: 1, online: true, macAddrs: [], relay: null },
  { id: "d2", name: "公司电脑", addr: "192.168.1.20:21118", fingerprintHex: "bb", addedAt: 2, online: true, macAddrs: [], relay: null },
  { id: "d3", name: "离线备机", addr: "192.168.1.30:21118", fingerprintHex: "cc", addedAt: 3, online: false, macAddrs: [], relay: null },
];

describe("MultiHostDock", () => {
  afterEach(() => cleanup());

  it("renders active hosts and dispatches open/disconnect actions", () => {
    const onOpen = vi.fn();
    const onDisc = vi.fn();
    const onDiscAll = vi.fn();

    render(
      <MultiHostDock
        devices={SAMPLE}
        busyId={null}
        onOpenDevice={onOpen}
        onDisconnectDevice={onDisc}
        onDisconnectAll={onDiscAll}
      />,
    );

    expect(screen.getByText("多机并发控制台（2 台在线）")).toBeTruthy();
    expect(screen.queryByText("离线备机")).toBeNull();

    fireEvent.click(screen.getAllByRole("button", { name: "进入桌面" })[0]);
    expect(onOpen).toHaveBeenCalledWith(SAMPLE[0]);

    fireEvent.click(screen.getByRole("button", { name: "全部断开" }));
    expect(onDiscAll).toHaveBeenCalledTimes(1);
  });

  it("hot-switches labels when locale changes", () => {
    saveLocale("zh-CN");
    render(
      <MultiHostDock
        devices={SAMPLE}
        busyId={null}
        onOpenDevice={vi.fn()}
        onDisconnectDevice={vi.fn()}
        onDisconnectAll={vi.fn()}
      />,
    );
    expect(screen.getByText("多机并发控制台（2 台在线）")).toBeTruthy();

    act(() => saveLocale("en-US"));
    expect(screen.getByText("Multi-Host Console（2 Online）")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Disconnect All" })).toBeTruthy();

    act(() => saveLocale("ja-JP"));
    expect(screen.getByText("マルチホストコンソール（2 台オンライン）")).toBeTruthy();

    act(() => saveLocale("zh-CN"));
  });

  it("renders nothing when no devices are online", () => {
    const { container } = render(
      <MultiHostDock
        devices={[SAMPLE[2]]}
        busyId={null}
        onOpenDevice={vi.fn()}
        onDisconnectDevice={vi.fn()}
        onDisconnectAll={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});
