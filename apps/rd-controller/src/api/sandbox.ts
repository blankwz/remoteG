/**
 * 独立会话 / 轻量级 VM（后台隔离沙箱）前端 API。
 *
 * 对应 Rust `rd-sandbox` 引擎与 Tauri 命令：
 * - `sandbox_probe`：并发探测本机四大隔离引擎（Docker / Win 多会话 / Parallels / UTM）
 * - `sandbox_list`：列出所有已发现的隔离会话与轻量级 VM
 * - `sandbox_presets`：获取 Docker 隔离桌面镜像预设
 * - `sandbox_create`：创建 Docker 隔离桌面或生成 Windows 独立会话配置
 * - `sandbox_action`：启停 / 删除沙箱实例
 */
import { call } from "./bridge";

export type SandboxBackendKind = "docker" | "win_session" | "parallels" | "utm";

export type SandboxStatus = "running" | "stopped" | "paused" | "unknown";

export type SandboxActionKind = "start" | "stop" | "remove";

export interface BackendProbe {
  backend: SandboxBackendKind;
  displayName: string;
  supportedOnOs: boolean;
  installed: boolean;
  ready: boolean;
  recommended: boolean;
  version: string | null;
  detail: string;
  installHint: string;
}

export interface SandboxInstance {
  id: string;
  name: string;
  backend: SandboxBackendKind;
  status: SandboxStatus;
  connectAddr: string | null;
  webUrl: string | null;
  osHint: string;
  notes: string;
}

export interface DockerPreset {
  id: string;
  label: string;
  image: string;
  defaultWebPort: number;
  description: string;
}

export interface CreateSandboxRequest {
  backend: SandboxBackendKind;
  name: string;
  image?: string;
  webPort?: number;
  agentPort?: number;
  memoryMb?: number;
  shmMb?: number;
  winUsername?: string;
}

export interface SandboxActionResult {
  ok: boolean;
  message: string;
  instance: SandboxInstance | null;
  commandPreview: string | null;
}

export function sandboxProbe(): Promise<BackendProbe[]> {
  return call<BackendProbe[]>("sandbox_probe");
}

export function sandboxList(): Promise<SandboxInstance[]> {
  return call<SandboxInstance[]>("sandbox_list");
}

export function sandboxPresets(): Promise<DockerPreset[]> {
  return call<DockerPreset[]>("sandbox_presets");
}

export function sandboxCreate(req: CreateSandboxRequest): Promise<SandboxActionResult> {
  return call<SandboxActionResult>("sandbox_create", { req });
}

export function sandboxAction(
  backend: SandboxBackendKind,
  id: string,
  action: SandboxActionKind,
): Promise<SandboxActionResult> {
  return call<SandboxActionResult>("sandbox_action", {
    req: { backend, id, action },
  });
}
