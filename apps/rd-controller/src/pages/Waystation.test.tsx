// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Waystation } from "./Waystation";

const { callMock } = vi.hoisted(() => ({ callMock: vi.fn() }));

vi.mock("../api/bridge", () => ({
  call: callMock,
  isTauriRuntime: () => true,
  listenStub: vi.fn().mockResolvedValue(() => undefined),
}));

describe("Waystation（《中间站》）", () => {
  beforeEach(() => {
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
            pairCode: "123456",
            fingerprintShort: "abcd1234",
            endpoints: [
              {
                scheme: "lan",
                label: "局域网直连",
                target: "192.168.1.10:21118",
                meta: {},
              },
            ],
          };
        case "waystation_sync":
          return {
            ok: true,
            serverUrl: "https://rd-waystation.demo.workers.dev",
            roomId: "room-888",
            serverTimeMs: Date.now(),
            selfPeerId: "self-01",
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
    cleanup();
  });

  it("支持入房自动生成 9 位短码并双击好友自动直达会话", async () => {
    render(<Waystation />);

    // 自动读取本机计算机名作为默认昵称
    await waitFor(() => {
      expect(screen.getByDisplayValue("DESKTOP-TEST")).toBeTruthy();
    });

    fireEvent.change(
      screen.getByPlaceholderText("rd-waystation.xxx.workers.dev 或 192.168.1.10"),
      { target: { value: "rd-waystation.demo.workers.dev" } },
    );
    fireEvent.change(screen.getByPlaceholderText("例如 my-home 或 8888"), {
      target: { value: "room-888" },
    });
    fireEvent.click(screen.getByRole("button", { name: "进入房间并自动上线" }));

    // 展示本机 9 位短码与房间在线好友
    await waitFor(() => {
      expect(screen.getByText("504 918 273")).toBeTruthy();
      expect(screen.getByText("工作室主机")).toBeTruthy();
    });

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

  it("支持手动输入 9 位短码切换指定通道并支持停用/开启中间站", async () => {
    render(<Waystation />);

    fireEvent.change(
      screen.getByPlaceholderText("rd-waystation.xxx.workers.dev 或 192.168.1.10"),
      { target: { value: "rd-waystation.demo.workers.dev" } },
    );
    fireEvent.change(screen.getByLabelText("输入 9 位数字短码"), {
      target: { value: "829 301 456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "按短码直连" }));

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        "waystation_resolve_code",
        expect.objectContaining({ code9: "829301456" }),
      );
      expect(window.location.hash).toBe("#/session/dev-studio");
    });

    // 停用后再开启
    fireEvent.click(screen.getByRole("button", { name: "停用中间站" }));
    expect(screen.getByText("中间站已关闭")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "开启中间站" }));
    expect(screen.getByText("进入我的房间")).toBeTruthy();
  });
});
