// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetWaystationRuntimeForTest } from "../api/waystation";
import { Waystation } from "./Waystation";
import { saveAdvancedMode } from "../ui/advancedMode";

const { callMock } = vi.hoisted(() => ({ callMock: vi.fn() }));

vi.mock("../api/bridge", () => ({
  call: callMock,
  isTauriRuntime: () => true,
  listenStub: vi.fn().mockResolvedValue(() => undefined),
}));

describe("Waystation（《空间站》）", () => {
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
        case "waystation_deploy_cf":
          return {
            ok: true,
            deployedUrl: "https://rd-waystation.auto.workers.dev",
            needLogin: false,
            workerDir: "workers/rd-waystation",
            log: "$ npx wrangler deploy\nhttps://rd-waystation.auto.workers.dev",
            summary: "部署成功！已自动识别地址：https://rd-waystation.auto.workers.dev",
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

  it("未入房仅取计算机名，入房后成员默认折叠细节、点击展开显示短码，切页不断线且双击直达会话", async () => {
    const view = render(<Waystation />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("DESKTOP-TEST")).toBeTruthy();
      expect(callMock).toHaveBeenCalledWith("waystation_local_profile", {
        collectEndpoints: false,
        forceRefresh: false,
      });
    });

    fireEvent.change(
      screen.getByPlaceholderText("ws.你的域名.com 或 rd-waystation.xxx.workers.dev"),
      { target: { value: "rd-waystation.demo.workers.dev" } },
    );
    // workers.dev 域名显示绑定自定义二级域名提醒
    expect(screen.getByText(/绑定自己的二级域名/)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("例如 my-home 或 8888"), {
      target: { value: "room-888" },
    });
    fireEvent.click(screen.getByRole("button", { name: "进入房间并自动上线" }));

    await waitFor(() => {
      expect(screen.getByText("504 918 273")).toBeTruthy();
      expect(screen.getByText("工作室主机")).toBeTruthy();
    });

    // 房间成员默认隐藏通道细节，只展示极速连接 + 展开按钮
    expect(screen.queryByText("741 920 384")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "展开" }));
    expect(screen.getByText("741 920 384")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
    expect(screen.queryByText("741 920 384")).toBeNull();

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

  it("支持部署弹窗自动/手动双 Tab、自动回填链接与保存/删除日志，以及短码直连与停用开关", async () => {
    render(<Waystation />);

    // 打开部署弹窗
    fireEvent.click(screen.getByRole("button", { name: "部署空间站" }));
    expect(screen.getByRole("tab", { name: "自动部署（本地终端执行）" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "手动部署（自敲命令）" })).toBeTruthy();

    // 一键自动部署：自动回填域名并持久化日志，支持手动删除
    fireEvent.click(screen.getByRole("button", { name: "一键自动部署" }));
    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        "waystation_deploy_cf",
        expect.objectContaining({ action: "deploy", useSystemProxy: true }),
      );
      expect(screen.getByDisplayValue("rd-waystation.auto.workers.dev")).toBeTruthy();
      expect(screen.getByRole("button", { name: "删除日志" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "删除日志" }));
    expect(screen.queryByRole("button", { name: "删除日志" })).toBeNull();

    // 切换手动部署 Tab 并关闭弹窗
    fireEvent.click(screen.getByRole("tab", { name: "手动部署（自敲命令）" }));
    expect(screen.getByRole("button", { name: "复制全部命令" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));

    // 手动短码直连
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
        expect.objectContaining({
          code9: "829301456",
          roomSecret: "my-secret",
          useSystemProxy: true,
        }),
      );
      expect(window.location.hash).toBe("#/session/dev-studio");
    });

    fireEvent.click(screen.getByRole("button", { name: "停用" }));
    expect(screen.getByText("空间站已关闭")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "开启空间站" }));
    expect(screen.getByText("进入我的房间")).toBeTruthy();
  });

  it("简洁模式隐藏空间站开发者教学，高级模式展开后展示场景与验证边界", async () => {
    await saveAdvancedMode(false);
    render(<Waystation />);
    expect(screen.queryByText("空间站与热升级：场景、来源与生效范围")).toBeNull();

    await saveAdvancedMode(true);
    await waitFor(() => {
      expect(screen.getByText("空间站与热升级：场景、来源与生效范围")).toBeTruthy();
      expect(screen.getByText("Make-Before-Break 后台打洞热升级")).toBeTruthy();
    });
    await saveAdvancedMode(false);
  });
});
