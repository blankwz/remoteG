/**
 * 设置页 P1 批次行为锁定：
 * - P1-2 中继地址保存前格式校验（错误不写入）+ 生效文案写实；
 * - P1-4 全局 UI 缩放（切换即时生效 + 持久化）。
 */
// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Settings, relayAddrError } from "./Settings";
import { Nav } from "../App";

const { callMock } = vi.hoisted(() => ({ callMock: vi.fn() }));

vi.mock("../api/bridge", () => ({
  call: callMock,
  isTauriRuntime: () => true,
  listenStub: vi.fn().mockResolvedValue(() => undefined),
}));

function mockReply(cmd: string): unknown {
  switch (cmd) {
    case "inspect_ssh_host": return { host: "1.2.3.4", port: 22, status: "known", selected: { algorithm: "ssh-ed25519", publicKey: "fixture", fingerprint: "SHA256:fixture" }, previousFingerprints: [] };
    case "get_media_fec":
      return false;
    case "get_relay_addr":
      return null;
    case "get_easytier":
      return {
        enabled: false,
        binaryPath: "",
        cliPath: "",
        networkName: "",
        networkSecret: "",
        peerUrls: [],
        virtualIp: "",
        noTun: true,
        forwards: [],
      };
    case "get_license_status":
      return { plan: "free", name: "", devicesMax: 2 };
    case "activate_license":
      return { plan: "pro", name: "测试用户", devicesMax: 99 };
    default:
      return true;
  }
}

beforeEach(() => {
  callMock.mockReset();
  callMock.mockImplementation((cmd: string) => Promise.resolve(mockReply(cmd)));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("relayAddrError 校验规则（P1-2）", () => {
  it.each([
    ["", null], // 空串 = 清除，合法
    ["https://xxx.workers.dev", null],
    ["wss://relay.example.com", null],
    ["http://1.2.3.4:8080", null],
    ["1.2.3.4:21118", null],
    ["1.2.3.4", null], // 省端口，后端补默认 21118
    ["abc", "格式不对"],
    ["1.2.3.4:abc", "格式不对"],
    ["myhost:21118", "格式不对"], // 主机名不带协议：后端 SocketAddr 拒绝
    ["https://", "缺主机名"],
  ])("%j → %j", (input, expectedPrefix) => {
    const err = relayAddrError(input);
    if (expectedPrefix === null) {
      expect(err).toBeNull();
    } else {
      expect(err).toContain(expectedPrefix);
    }
  });
});

describe("中继地址保存（P1-2）", () => {
  beforeEach(() => {
    window.localStorage.setItem("rd.advancedMode", "1");
  });

  it("格式错误：hint 位置出错误提示，且不写入后端", async () => {
    render(<Settings />);
    const input = await screen.findByLabelText("原生中继地址");
    fireEvent.change(input, { target: { value: "随便填的地址" } });
    fireEvent.click(screen.getAllByText("保存")[0]);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("格式不对");
    expect(
      callMock.mock.calls.some(([cmd]) => cmd === "set_relay_addr"),
    ).toBe(false);
  });

  it("合法地址：写入后端，成功文案写明重启 rd-controller 生效", async () => {
    render(<Settings />);
    const input = await screen.findByLabelText("原生中继地址");
    fireEvent.change(input, { target: { value: "https://xxx.workers.dev" } });
    fireEvent.click(screen.getAllByText("保存")[0]);
    await vi.waitFor(() => {
      expect(
        callMock.mock.calls.some(
          ([cmd, args]) => cmd === "set_relay_addr" && args?.relay === "https://xxx.workers.dev",
        ),
      ).toBe(true);
    });
    expect(await screen.findByText(/重启 rd-controller 后生效/)).toBeTruthy();
  });
});

describe("自定义常用语添加（R16）", () => {
  it("输入新短语回车：出现在列表、持久化到存储、输入框清空", async () => {
    render(<Settings />);
    const input = screen.getByLabelText("新增常用短语");
    fireEvent.change(input, { target: { value: "收到，这就处理" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText("收到，这就处理")).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe(""); // 清空输入
    expect(
      JSON.parse(window.localStorage.getItem("rd-phrases") ?? "[]"),
    ).toEqual(["收到，这就处理"]);
  });

  it("空串不添加：仅空白字符点「添加」，列表仍为空且不写入存储", () => {
    render(<Settings />);
    const input = screen.getByLabelText("新增常用短语");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(screen.getByText("暂无自定义短语")).toBeTruthy();
    expect(window.localStorage.getItem("rd-phrases")).toBeNull();
  });

  it("已存在短语不重复添加：点「添加」后存储仍为原集合", () => {
    window.localStorage.setItem("rd-phrases", JSON.stringify(["你好呀"]));
    render(<Settings />);
    const input = screen.getByLabelText("新增常用短语");
    fireEvent.change(input, { target: { value: "你好呀" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(
      JSON.parse(window.localStorage.getItem("rd-phrases") ?? "[]"),
    ).toEqual(["你好呀"]); // 去重取舍：短语文本即渲染 key，重复项撞 key 且无线索价值
  });
});

describe("版本与授权一键激活", () => {
  it("粘贴授权码点「激活」：调用 activate_license，成功切为专业版并提示重启生效", async () => {
    render(<Settings />);
    const input = await screen.findByLabelText("授权码");
    fireEvent.change(input, { target: { value: "RD1.payload.sig" } });
    fireEvent.click(screen.getByRole("button", { name: "激活" }));
    await vi.waitFor(() => {
      expect(
        callMock.mock.calls.some(
          ([cmd, args]) => cmd === "activate_license" && args?.code === "RD1.payload.sig",
        ),
      ).toBe(true);
    });
    expect(await screen.findByText(/专业版（Pro）/)).toBeTruthy();
    expect(await screen.findByText(/重启 rd-controller 后生效/)).toBeTruthy();
  });

  it("验签失败：红字 alert 显示后端原因，不清空输入框", async () => {
    callMock.mockImplementation((cmd: string) =>
      cmd === "activate_license"
        ? Promise.reject(new Error("授权码格式错误（应为 RD1.payload.sig）"))
        : Promise.resolve(mockReply(cmd)),
    );
    render(<Settings />);
    const input = await screen.findByLabelText("授权码");
    fireEvent.change(input, { target: { value: "bad-code" } });
    fireEvent.click(screen.getByRole("button", { name: "激活" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("授权码格式错误");
    expect((input as HTMLInputElement).value).toBe("bad-code");
  });
});

describe("全局 UI 缩放（P1-4）", () => {
  it("切档即时改根节点变量并持久化", async () => {
    render(<Settings />);
    const select = screen.getByLabelText("界面缩放");
    fireEvent.change(select, { target: { value: "1.5" } });
    expect(
      document.documentElement.style.getPropertyValue("--rd-ui-scale"),
    ).toBe("1.5");
    expect(window.localStorage.getItem("rd.uiScale")).toBe("1.5");
    // 换档再验证
    fireEvent.change(select, { target: { value: "1.25" } });
    expect(
      document.documentElement.style.getPropertyValue("--rd-ui-scale"),
    ).toBe("1.25");
  });

  it("挂载时回显已保存档位", async () => {
    window.localStorage.setItem("rd.uiScale", "1.25");
    render(<Settings />);
    const select = screen.getByLabelText("界面缩放") as HTMLSelectElement;
    expect(select.value).toBe("1.25");
  });
});

describe("EasyTier 组网设置（T-043）", () => {
  beforeEach(() => {
    window.localStorage.setItem("rd.advancedMode", "1");
  });

  it("启用但未填网络名：错误提示且不写入后端", async () => {
    render(<Settings />);
    const sw = await screen.findByRole("switch", { name: "启用 EasyTier 组网" });
    fireEvent.click(sw);
    fireEvent.click(screen.getByRole("button", { name: "保存 EasyTier 设置" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("网络名");
    expect(
      callMock.mock.calls.some(([cmd]) => cmd === "set_easytier"),
    ).toBe(false);
  });

  it("完整配置：snake_case 载荷写入后端，成功文案写明重启生效", async () => {
    render(<Settings />);
    const sw = await screen.findByRole("switch", { name: "启用 EasyTier 组网" });
    fireEvent.click(sw);
    fireEvent.change(await screen.findByLabelText("EasyTier 网络名"), {
      target: { value: "rd-mesh" },
    });
    fireEvent.change(await screen.findByLabelText("easytier-core 路径"), {
      target: { value: "C:\tools\et\easytier-core.exe" },
    });
    fireEvent.change(await screen.findByLabelText("EasyTier 转发规则"), {
      target: { value: "10.126.126.3:21118@21130" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存 EasyTier 设置" }));
    await vi.waitFor(() => {
      expect(
        callMock.mock.calls.some(([cmd, args]) => {
          if (cmd !== "set_easytier") {
            return false;
          }
          const s = args?.settings;
          return (
            s?.enabled === true &&
            s?.network_name === "rd-mesh" &&
            s?.no_tun === true &&
            Array.isArray(s?.forwards) &&
            s.forwards[0] === "10.126.126.3:21118@21130"
          );
        }),
      ).toBe(true);
    });
    expect(await screen.findByText(/重启 rd 后生效/)).toBeTruthy();
  });

  it("转发规则格式错误：错误提示且不写入后端", async () => {
    render(<Settings />);
    const sw = await screen.findByRole("switch", { name: "启用 EasyTier 组网" });
    fireEvent.click(sw);
    fireEvent.change(await screen.findByLabelText("EasyTier 网络名"), {
      target: { value: "rd-mesh" },
    });
    fireEvent.change(await screen.findByLabelText("easytier-core 路径"), {
      target: { value: "C:\tools\et\easytier-core.exe" },
    });
    fireEvent.change(await screen.findByLabelText("EasyTier 转发规则"), {
      target: { value: "坏的规则" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存 EasyTier 设置" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("转发规则格式错误");
    expect(
      callMock.mock.calls.some(([cmd]) => cmd === "set_easytier"),
    ).toBe(false);
  });
});

describe("简洁模式与高级模式 + SSH 一键部署中继（宪法 #2/#3）", () => {
  it("移动导航一键切换模式，即时同步已经打开的设置与高级入口", async () => {
    render(<><Nav active="settings" isMobile /><Settings /></>);
    expect(screen.queryByLabelText("SSH 服务器地址")).toBeNull();
    expect(screen.queryByRole("link", { name: "实验室" })).toBeNull();
    expect(screen.queryByRole("button", { name: "打开方案实验室 →" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "切换到高级模式" }));
    expect(await screen.findByLabelText("SSH 服务器地址")).toBeTruthy();
    expect((screen.getByRole("switch", { name: "高级模式（极客调优）" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("link", { name: "实验室" })).toBeTruthy();
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "切换到简洁模式" }).getAttribute("aria-busy")).toBe("false"));
    fireEvent.click(screen.getByRole("button", { name: "切换到简洁模式" }));
    await vi.waitFor(() => expect(screen.queryByLabelText("SSH 服务器地址")).toBeNull());
    expect(screen.queryByRole("link", { name: "实验室" })).toBeNull();
    expect(window.localStorage.getItem("rd.advancedMode")).toBe("0");
  });

  it("原生保存失败时不解锁高级入口，显示错误后可重试", async () => {
    callMock.mockImplementation((cmd: string) => cmd === "set_advanced_mode" ? Promise.reject(new Error("disk fixture")) : Promise.resolve(mockReply(cmd)));
    render(<Nav active="devices" isMobile />);
    fireEvent.click(screen.getByRole("button", { name: "切换到高级模式" }));
    expect((await screen.findByRole("alert")).textContent).toContain("未保存");
    expect(screen.queryByRole("link", { name: "实验室" })).toBeNull();
    expect(window.localStorage.getItem("rd.advancedMode")).toBeNull();
    callMock.mockImplementation((cmd: string) => Promise.resolve(mockReply(cmd)));
    fireEvent.click(screen.getByRole("button", { name: "切换到高级模式" }));
    expect(await screen.findByRole("link", { name: "实验室" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("首次主机必须核对指纹再发送密码，部署结束不保留密码", async () => {
    window.localStorage.setItem("rd.advancedMode", "1");
    const password = "ui-test-only-secret";
    callMock.mockImplementation((cmd: string) => {
      if (cmd === "inspect_ssh_host") return Promise.resolve({ host: "1.2.3.4", port: 22, status: "new", selected: { algorithm: "ssh-ed25519", publicKey: "fixture", fingerprint: "SHA256:verify-with-console" }, previousFingerprints: [] });
      if (cmd === "deploy_relay_ssh") return Promise.resolve({ ok: false, relayAddr: "", summary: "密码错误", log: "Permission denied" });
      return Promise.resolve(mockReply(cmd));
    });
    render(<Settings />);
    fireEvent.change(await screen.findByLabelText("SSH 服务器地址"), { target: { value: "1.2.3.4" } });
    fireEvent.change(screen.getByLabelText("SSH 登录方式"), { target: { value: "password" } });
    fireEvent.change(screen.getByLabelText("SSH 密码"), { target: { value: password } });
    fireEvent.click(screen.getByRole("button", { name: "一键上传并部署" }));
    expect(await screen.findByText("SHA256:verify-with-console")).toBeTruthy();
    expect(callMock.mock.calls.some(([cmd]) => cmd === "deploy_relay_ssh")).toBe(false);
    fireEvent.click(screen.getByLabelText("已通过服务器控制台或管理员核对上述指纹，继续部署"));
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "一键上传并部署" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "一键上传并部署" }));
    await vi.waitFor(() => expect(callMock.mock.calls.some(([cmd, args]) => cmd === "deploy_relay_ssh" && args?.req?.authMode === "password" && args.req.password === password && args.req.hostKey.fingerprint === "SHA256:verify-with-console")).toBe(true));
    expect((screen.getByLabelText("SSH 密码") as HTMLInputElement).value).toBe("");
    expect(JSON.stringify(window.localStorage)).not.toContain(password);
  });
  it("主机地址变化后重新核对身份，切换登录方式清空密码", async () => {
    window.localStorage.setItem("rd.advancedMode", "1");
    callMock.mockImplementation((cmd: string) => cmd === "inspect_ssh_host" ? Promise.resolve({ host: "1.2.3.4", port: 22, status: "changed", selected: { algorithm: "ssh-ed25519", publicKey: "fixture", fingerprint: "SHA256:new-key" }, previousFingerprints: ["SHA256:old-key"] }) : Promise.resolve(mockReply(cmd)));
    render(<Settings />);
    fireEvent.change(await screen.findByLabelText("SSH 服务器地址"), { target: { value: "1.2.3.4" } });
    fireEvent.click(screen.getByRole("button", { name: "一键上传并部署" }));
    expect(await screen.findByText("服务器身份已变化")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("已通过服务器控制台或管理员核对上述指纹，继续部署"));
    fireEvent.change(screen.getByLabelText("SSH 服务器地址"), { target: { value: "1.2.3.5" } });
    expect(screen.queryByLabelText("SSH 主机身份")).toBeNull();
    fireEvent.change(screen.getByLabelText("SSH 登录方式"), { target: { value: "password" } });
    fireEvent.change(screen.getByLabelText("SSH 密码"), { target: { value: "do-not-retain" } });
    fireEvent.change(screen.getByLabelText("SSH 登录方式"), { target: { value: "key" } });
    fireEvent.change(screen.getByLabelText("SSH 登录方式"), { target: { value: "password" } });
    expect((screen.getByLabelText("SSH 密码") as HTMLInputElement).value).toBe("");
  });
  it("默认简洁模式隐藏底层网络与实验室；切换高级模式后立即展开并持久化", async () => {
    render(<Settings />);
    // 自建中继地址在网络分类中常驻可配；底层 SSH 一键部署与 EasyTier 仅高级模式展开
    expect(screen.getByLabelText("原生中继地址")).toBeTruthy();
    expect(screen.queryByLabelText("SSH 服务器地址")).toBeNull();

    const modeSwitch = screen.getByRole("switch", { name: "高级模式（极客调优）" });
    fireEvent.click(modeSwitch);

    expect(await screen.findByLabelText("SSH 服务器地址")).toBeTruthy();
    expect(window.localStorage.getItem("rd.advancedMode")).toBe("1");
  });

  it("高级模式下填写 SSH 信息并点击一键上传并部署：调用 deploy_relay_ssh 并自动回填保存", async () => {
    window.localStorage.setItem("rd.advancedMode", "1");
    callMock.mockImplementation((cmd: string) => {
      if (cmd === "deploy_relay_ssh") {
        return Promise.resolve({
          ok: true,
          relayAddr: "1.2.3.4:21118",
          relaySecret: "generated-relay-token",
          summary: "部署成功！中继地址：1.2.3.4:21118",
          log: "[✓] SSH 连接 root@1.2.3.4:22 成功\nRD_RELAY_DEPLOY_OK",
        });
      }
      return Promise.resolve(mockReply(cmd));
    });

    render(<Settings />);
    fireEvent.change(await screen.findByLabelText("SSH 服务器地址"), {
      target: { value: "1.2.3.4" },
    });
    fireEvent.click(screen.getByRole("button", { name: "一键上传并部署" }));

    await vi.waitFor(() => {
      expect(
        callMock.mock.calls.some(
          ([cmd, args]) => cmd === "deploy_relay_ssh" && args?.req?.host === "1.2.3.4",
        ),
      ).toBe(true);
      expect(
        callMock.mock.calls.some(
          ([cmd, args]) => cmd === "set_relay_addr" && args?.relay === "1.2.3.4:21118" && args?.relaySecret === "generated-relay-token",
        ),
      ).toBe(true);
    });
    expect(await screen.findByText(/部署成功！中继地址：1\.2\.3\.4:21118/)).toBeTruthy();
  });

  it("主机框填入 IP:端口 且私钥路径带引号时自动归一化拆分", async () => {
    window.localStorage.setItem("rd.advancedMode", "1");
    callMock.mockImplementation((cmd: string) => {
      if (cmd === "deploy_relay_ssh") {
        return Promise.resolve({
          ok: true,
          relayAddr: "43.135.129.15:21118",
          summary: "部署成功！中继地址：43.135.129.15:21118",
          log: "RD_RELAY_DEPLOY_OK",
        });
      }
      return Promise.resolve(mockReply(cmd));
    });

    render(<Settings />);
    fireEvent.change(await screen.findByLabelText("SSH 服务器地址"), {
      target: { value: "43.135.129.15:22" },
    });
    fireEvent.change(screen.getByLabelText("SSH 私钥路径"), {
      target: { value: '"G:\\work.pem"' },
    });
    fireEvent.click(screen.getByRole("button", { name: "一键上传并部署" }));

    await vi.waitFor(() => {
      expect(
        callMock.mock.calls.some(
          ([cmd, args]) =>
            cmd === "deploy_relay_ssh" &&
            args?.req?.host === "43.135.129.15" &&
            args?.req?.port === 22 &&
            args?.req?.keyPath === "G:\\work.pem",
        ),
      ).toBe(true);
    });
  });
});

describe("设置页 Bug 修复回归校验（FEC 挂载稳定 & 分类导航联动）", () => {
  it("get_media_fec 仅在挂载时查询一次，切换 FEC 开关不触发重复读取覆盖", async () => {
    render(<Settings />);
    const fecSwitch = await screen.findByRole("switch", { name: "弱网纠错（FEC）" });
    await vi.waitFor(() => {
      expect((fecSwitch as HTMLInputElement).disabled).toBe(false);
    });
    expect(callMock.mock.calls.filter(([cmd]) => cmd === "get_media_fec")).toHaveLength(1);

    fireEvent.click(fecSwitch);
    await vi.waitFor(() => {
      expect(
        callMock.mock.calls.some(([cmd, args]) => cmd === "set_media_fec" && args?.enabled === true),
      ).toBe(true);
    });
    expect(callMock.mock.calls.filter(([cmd]) => cmd === "get_media_fec")).toHaveLength(1);
    await vi.waitFor(() => {
      expect((fecSwitch as HTMLInputElement).checked).toBe(true);
    });
  });

  it("点击左侧分类导航更新激活态 aria-current", async () => {
    render(<Settings />);
    const netBtn = screen.getByRole("button", { name: "网络与中转" });
    const genBtn = screen.getByRole("button", { name: "常规与外观" });
    expect(genBtn.getAttribute("aria-current")).toBe("true");
    fireEvent.click(netBtn);
    expect(netBtn.getAttribute("aria-current")).toBe("true");
    expect(genBtn.getAttribute("aria-current")).toBeNull();
  });

  it("简洁模式隐藏设置与会话开发者教学，高级模式显示对应折叠指南", async () => {
    localStorage.setItem("rd.ui.advancedMode", "0");
    render(<Settings />);
    await waitFor(() => expect(screen.getByText("设置")).toBeTruthy());
    expect(screen.queryByText("设置与基础设施：场景、来源与生效范围")).toBeNull();
    expect(screen.queryByText("会话画面、输入与触控：场景、来源与生效范围")).toBeNull();

    fireEvent.click(screen.getByRole("switch", { name: /高级模式/ }));
    await waitFor(() => {
      expect(screen.getByText("设置与基础设施：场景、来源与生效范围")).toBeTruthy();
      expect(screen.getByText("会话画面、输入与触控：场景、来源与生效范围")).toBeTruthy();
    });
  });
});
