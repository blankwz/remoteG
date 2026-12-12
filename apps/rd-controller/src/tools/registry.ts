/** Tool catalog shared by navigation and advanced-mode documentation.
 * Reference UI does not imply importing a vendor's source or network protocol.
 */
export const TOOL_REGISTRY = [
  { id: "files", name: "文件传输", detail: "本机与远端双栏浏览，双向传输文件", href: "#/files",
    scenario: "跨机拷贝文件、远程运维", source: "UU 远程双栏交互（用户截图）；RD 自有文件协议",
    ends: "控制端浏览本机；被控端读写远端文件", timing: "选择文件并点击发送后执行，队列独立于页面运行",
    modules: "proto/rd.proto · rd-transport · src/files/transferQueue.ts · file_handler.rs" },
  { id: "terminal", name: "终端", detail: "打开远端命令行，无需进入桌面", href: "#/tools/terminal",
    scenario: "远程开发、弱网命令行维护", source: "系统 PTY / ConPTY + xterm.js",
    ends: "被控端运行 shell；控制端本地绘制终端", timing: "选定设备和终端类型，点击打开终端后生效",
    modules: "crates/rd-term · src/term/TermView.tsx" },
  { id: "tunnels", name: "端口映射", detail: "访问远端服务，建立 SSH 安全隧道", href: "#/tunnels",
    scenario: "访问远端 Web、数据库及 SSH", source: "quinn / Tokio；RD 配对与指纹认证",
    ends: "控制端监听本机回环端口；被控端连接允许的服务", timing: "规则保存后手动启动，停止或断线时释放监听",
    modules: "crates/rd-tunnel · crates/rd-transport · commands/tunnels.rs" },
  { id: "launcher", name: "快速启动", detail: "扫描应用、添加快捷方式，在本机或远端打开", href: "#/tools/launcher",
    scenario: "常用应用一键打开、远程开发准备", source: "系统应用菜单与启动接口；UU 远程功能参考（用户说明）",
    ends: "所选本机或已配对远端扫描、保存目录并打开应用", timing: "手动扫描更新目录；点击打开后交给执行端操作系统",
    modules: "crates/rd-launcher · launcher_handler.rs · commands/launcher.rs · QuickLauncher.tsx" },
  { id: "wake", name: "远程开机", detail: "向已记录 MAC 地址的设备发送唤醒包", href: "#/tools/wake",
    scenario: "同网段唤醒已配置 Wake-on-LAN 的电脑", source: "Wake-on-LAN Magic Packet 标准",
    ends: "控制端发送广播；被控机网卡接收", timing: "点击发送后立即发包，开机状态需另行确认",
    modules: "commands/devices.rs · magic_packet / wake_device" },
] as const;

export type ToolId = (typeof TOOL_REGISTRY)[number]["id"];

const TOOL_BASE_HREF: Record<ToolId, string> = Object.fromEntries(
  TOOL_REGISTRY.map((tool) => [tool.id, tool.href]),
) as Record<ToolId, string>;

/** 生成绑定到具体设备的工具路由，避免打开工具后再二次选设备。 */
export function toolHrefForDevice(id: ToolId, deviceId?: string): string {
  const base = TOOL_BASE_HREF[id];
  const trimmed = deviceId?.trim();
  return trimmed ? `${base}/${encodeURIComponent(trimmed)}` : base;
}
