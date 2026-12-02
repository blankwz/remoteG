// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Sandbox } from "./Sandbox";

const { callMock } = vi.hoisted(() => ({ callMock: vi.fn() }));

vi.mock("../api/bridge", () => ({
  call: callMock,
  isTauriRuntime: () => true,
  listenStub: vi.fn().mockResolvedValue(() => undefined),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}));

function mockReply(cmd: string): unknown {
  switch (cmd) {
    case "sandbox_probe":
      return [
        {
          backend: "docker",
          displayName: "Docker 隔离桌面",
          supportedOnOs: true,
          installed: true,
          ready: true,
          recommended: true,
          version: "Docker 27.3.1",
          detail: "Docker 引擎已就绪",
          installHint: "",
        },
        {
          backend: "win_session",
          displayName: "Windows 独立会话",
          supportedOnOs: true,
          installed: true,
          ready: true,
          recommended: true,
          version: "TermService RUNNING",
          detail: "检测到 2 个会话",
          installHint: "",
        },
      ];
    case "sandbox_presets":
      return [
        {
          id: "ubuntu-xfce",
          label: "Ubuntu XFCE 轻量桌面（推荐）",
          image: "lscr.io/linuxserver/webtop:ubuntu-xfce",
          defaultWebPort: 3000,
          description: "完整 Linux 桌面",
        },
      ];
    case "sandbox_list":
      return [
        {
          id: "c1",
          name: "rd-sandbox-work",
          backend: "docker",
          status: "running",
          connectAddr: "127.0.0.1:21119",
          webUrl: "http://127.0.0.1:3000",
          osHint: "lscr.io/linuxserver/webtop:ubuntu-xfce",
          notes: "Up 5m",
        },
      ];
    case "sandbox_create":
      return {
        ok: true,
        message: "后台隔离桌面已启动",
        instance: null,
        commandPreview: "docker run -d --name rd-sandbox-work-01 ...",
      };
    case "sandbox_action":
      return { ok: true, message: "Docker 沙箱 c1 已停止。", instance: null, commandPreview: null };
    default:
      return null;
  }
}

describe("Sandbox 页面", () => {
  beforeEach(() => {
    callMock.mockReset();
    callMock.mockImplementation((cmd: string) => Promise.resolve(mockReply(cmd)));
  });

  afterEach(() => {
    cleanup();
  });

  it("渲染四大引擎探测与已发现沙箱实例", async () => {
    render(<Sandbox />);
    expect(await screen.findByText("Docker 隔离桌面")).toBeTruthy();
    expect(await screen.findByText("rd-sandbox-work")).toBeTruthy();
    expect(screen.getByText("打开隔离桌面")).toBeTruthy();
  });

  it("支持提交新建 Docker 隔离桌面请求并展示命令预览", async () => {
    render(<Sandbox />);
    await screen.findByText("rd-sandbox-work");

    fireEvent.click(screen.getByRole("button", { name: "一键启动 Docker 隔离桌面" }));

    await waitFor(() => {
      expect(callMock).toHaveBeenCalledWith(
        "sandbox_create",
        expect.objectContaining({
          req: expect.objectContaining({
            backend: "docker",
            name: "work-01",
            webPort: 3000,
          }),
        }),
      );
    });
    expect(await screen.findByText("后台隔离桌面已启动")).toBeTruthy();
  });
});
