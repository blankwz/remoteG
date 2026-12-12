// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { openWindowTabPopout } from "./openSessionWindow";

describe("openWindowTabPopout", () => {
  it("returns false safely in non-Tauri browser demo runtime", async () => {
    const ok = await openWindowTabPopout("dev-1", "1001", "VS Code", "工作站");
    expect(ok).toBe(false);
  });

  it("spawns frameless Tauri popout window on desktop runtime", async () => {
    const ctorCalls: Array<{ label: string; opts: unknown }> = [];
    vi.doMock("../api/bridge", () => ({ isTauriRuntime: () => true }));
    vi.doMock("@tauri-apps/api/webviewWindow", () => ({
      WebviewWindow: class MockWebviewWindow {
        static async getByLabel() {
          return null;
        }
        constructor(label: string, opts: unknown) {
          ctorCalls.push({ label, opts });
        }
      },
    }));

    vi.resetModules();
    const { openWindowTabPopout: popout } = await import("./openSessionWindow");
    const ok = await popout("dev-1", "9876", "终端 PowerShell", "家里电脑");
    expect(ok).toBe(true);
    expect(ctorCalls).toHaveLength(1);
    expect(ctorCalls[0].label).toBe("session-dev-1-w-9876");
    vi.doUnmock("../api/bridge");
    vi.doUnmock("@tauri-apps/api/webviewWindow");
    vi.resetModules();
  });
});
