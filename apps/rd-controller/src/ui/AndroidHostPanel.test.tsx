// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "../api/androidHost";
import { AndroidHostPanel } from "./AndroidHostPanel";

afterEach(cleanup);

describe("AndroidHostPanel", () => {
  it("stays hidden on non-Android hosts unless forceVisible is true", () => {
    const { container } = render(
      <ul>
        <AndroidHostPanel />
      </ul>,
    );
    expect(container.querySelector("li")).toBeNull();
  });

  it("dispatches discovery and 6-digit pairing code actions when visible", async () => {
    const spy = vi.spyOn(api, "runAndroidHostAction").mockImplementation(async (action, value) => ({
      supported: true,
      hostMode: action === "setHostMode" && value === "enhanced" ? "enhanced" : "basic",
      isActive: false,
      privilegeBadge: "inactive",
      pairingPort: action === "startWirelessDiscovery" ? 37111 : 0,
      connectPort: 0,
      isListeningMdns: action === "startWirelessDiscovery",
      isBusy: false,
      hasRootCandidate: true,
      statusMessage: action === "submitPairingCode" ? `已提交 ${value}` : "就绪",
      lastError: "",
    }));

    render(
      <ul>
        <AndroidHostPanel forceVisible />
      </ul>,
    );

    await waitFor(() => expect(spy).toHaveBeenCalledWith("getStatus", undefined));

    fireEvent.click(screen.getByRole("button", { name: "扫描无线调试" }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith("startWirelessDiscovery", undefined));

    const input = screen.getByRole("textbox", { name: "无线 ADB 6 位配对码" });
    fireEvent.change(input, { target: { value: "482910" } });
    fireEvent.click(screen.getByRole("button", { name: "提交配对码" }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith("submitPairingCode", "482910"));

    expect(screen.getByRole("button", { name: "Root 一键激活" })).toBeTruthy();
    spy.mockRestore();
  });
});
