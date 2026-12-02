// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetWaystationRuntimeForTest } from "../api/waystation";
import { Waystation } from "./Waystation";

const { callMock } = vi.hoisted(() => ({ callMock: vi.fn() }));

vi.mock("../api/bridge", () => ({
  call: callMock,
  isTauriRuntime: () => true,
  listenStub: vi.fn().mockResolvedValue(() => undefined),
}));

describe("Waystation（《中间站》）", () => {
  beforeEach(() => {
    resetWaystationRuntimeForTest();
    window.localStorage.clear();
    window.location.hash = "#/waystation";
    callMock.mockReset();
    callMock.mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "waystation_local_profile":
          return {
            peerId: "self-01",
            defaultNickname: "DESKTOP-TEST",
            os: "windows",
            pairCode: "",
            fingerprintShort: "abcd1234",
            endpoints: [],
          };
        case "waystation_sync":
          return {
            ok: true,
            serverUrl: "https://rd-waystation.demo.workers.dev",
            roomId: "room-888",
            serverTimeMs: Date.now(),
            selfPeerId: "self-01",
            sessionSecret: "sec-xyz-123",
            members: [
              {
                peerId: "self-01",
                nickname: "DESKTOP-TEST",
                os: "windows",
                pairCode: "123456",
                fingerprintShort: "abcd1234",
                online: true,
                lastSeenMs: Date.now(),
                endpoints: [
                  {
                    scheme: "iroh",
                    label: "rd-iroh P2P",
                    target: "rd-iroh://abc",
                    shortCode9: "504918273",
                    meta: {},
                  },
                ],
              },
              {
                peerId: "peer-02",
                nickname: "工作室主机",
                os: "windows",
                pairCode: "654321",
                fingerprintShort: "efgh5678",
                online: true,
                lastSeenMs: Date.now(),
                endpoints: [
                  {
                    scheme: "lan",
                    label: "局域网直连",
                    target: "192.168.1.88:21118",
                    shortCode9: "741920384",
                    meta: {},
                  },
                ],
              },
            ],
          };
        case "waystation_auto_connect":
          return {
            ok: true,
            device: {
              id: "dev-studio",
              name: "工作室主机",
              addr: "192.168.1.88:21118",
              fingerprintHex: "a1".repeat(32),
              addedAt: 0,
              online: true,
              macAddrs: [],
              relay: null,
            },
            winningScheme: "lan",
            winningLabel: "局域网直连",
            detail: "局域网直连成功",
            attempts: [
              {
                scheme: "lan",
                label: "局域网直连",
                shortCode9: "741920384",
                probeRttMs: 2.1,
                ok: true,
                detail: "ok",
              },
            ],
          };
        case "waystation_resolve_code":
          return {
            code9: "829301456",
            roomId: "room-888",
            peerId: "peer-02",
            nickname: "工作室主机",
            scheme: "iroh",
            label: "rd-iroh P2P",
            target: "rd-iroh://studio",
            pairCode: "654321",
            fingerprintShort: "efgh5678",
            meta: {},
            updatedAtMs: Date.now(),
          };
        case "waystation_leave":
          return null;
        default:
          return null;
      }
    });
  });

  afterEach(() => {
    resetWaystationRuntimeForTest();
    cleanup();
  });

  it("未入房仅取计算机名，入房后切页重挂不断线并支持双击直达会话", async () => {
    const view = render(<Waystation />);

    // 默认不触发端点采集，仅读取本机计算机名
    await waitFor(() => {
      expect(screen.getByDisplayValue("DESKTOP-TEST")).toBeTruthy();
      expect(callMock).toHaveBeenCalledWith("waystation_local_profile", {
        collectEndpoints: false,
        forceRefresh: false,
      });
    });

    fireEvent.change(
      screen.getByPlaceholderText("rd-waystation.xxx.workers.dev 或 192.168.1.10"),
      { target: { value: "rd-waystation.demo.workers.dev" } },
    );
    fireEvent.change(screen.getByPlaceholderText("例如 my-home 或 8888"), {
      target: { value: "room-888" },
    });
    fireEvent.click(screen.getByRole("button", { name: "进入房间并自动上线" }));

    await waitFor(() => {
      expect(screen.getByText("504 918 273")).toBeTruthy();
      expect(screen.getByText("工作室主机")).toBeTruthy();
    });

    // 模拟切换页面卸载后再切回：依然保持在线房间状态
    view.unmount();
    render(<Waystation />);
    expect(screen.getByText("504 918 273")).toBeTruthy();
    expect(screen.getByText("工作室主机")).toBeTruthy();

    // 双击好友卡片零输入自动连接并跳转到桌面会话
    fireEvent.doubleClick(screen.getByText("工作室主机"));
    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        "waystation_auto_connect",
        expect.objectContaining({
          req: expect.objectContaining({
            nickname: "工作室主机",
            pairCode: "654321",
          }),
        }),
      );
      expect(window.location.hash).toBe("#/session/dev-studio");
    });
  });

  it("支持手动 9 位短码携带房间口令直连，并支持停用/开启中间站", async () => {
    render(<Waystation />);

    fireEvent.change(
      screen.getByPlaceholderText("rd-waystation.xxx.workers.dev 或 192.168.1.10"),
      { target: { value: "rd-waystation.demo.workers.dev" } },
    );
    fireEvent.change(screen.getByPlaceholderText("首个设口令者自动锁定该房间"), {
      target: { value: "my-secret" },
    });
    fireEvent.change(screen.getByLabelText("输入 9 位数字短码"), {
      target: { value: "829 301 456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "按短码直连" }));

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        "waystation_resolve_code",
        expect.objectContaining({ code9: "829301456", roomSecret: "my-secret" }),
      );
      expect(window.location.hash).toBe("#/session/dev-studio");
    });

    fireEvent.click(screen.getByRole("button", { name: "停用中间站" }));
    expect(screen.getByText("中间站已关闭")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "开启中间站" }));
    expect(screen.getByText("进入我的房间")).toBeTruthy();
  });
});
