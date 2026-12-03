/**
 * 《中间站》（Waystation）前端 API、本地持久化配置与全局后台心跳会话。
 *
 * 与「方案实验室」完全解耦，面向日常极简房间化远控：
 * - 支持 Cloudflare Workers 免费版（零 VPS）或自建 IP:端口；
 * - 房间在线状态与 15s 心跳由模块级全局会话托管：切标签页或进入远程桌面会话后不断线；
 * - 支持整体开启/关闭（关闭后自动退房并停止心跳，不产生任何网络请求）。
 */
import { call } from "./bridge";
import type { DeviceDto } from "./devices";

export type WaystationScheme = "lan" | "iroh" | "p2p" | "relay" | "easytier";

export interface WaystationEndpointInput {
  scheme: WaystationScheme;
  label: string;
  target: string;
  preferredCode9?: string | null;
  meta: Record<string, string>;
}

export interface WaystationPublishedEndpoint {
  scheme: WaystationScheme;
  label: string;
  target: string;
  shortCode9: string;
  meta: Record<string, string>;
}

export interface WaystationMemberDto {
  peerId: string;
  nickname: string;
  os: string;
  pairCode: string;
  fingerprintShort: string;
  online: boolean;
  lastSeenMs: number;
  endpoints: WaystationPublishedEndpoint[];
}

export interface WaystationLocalProfileDto {
  peerId: string;
  defaultNickname: string;
  os: string;
  pairCode: string;
  fingerprintShort: string;
  endpoints: WaystationEndpointInput[];
}

export interface WaystationRoomSnapshotDto {
  ok: boolean;
  serverUrl: string;
  roomId: string;
  serverTimeMs: number;
  selfPeerId: string;
  sessionSecret?: string;
  members: WaystationMemberDto[];
}

export interface WaystationCodeEntryDto {
  code9: string;
  roomId: string;
  peerId: string;
  nickname: string;
  scheme: WaystationScheme;
  label: string;
  target: string;
  pairCode: string;
  fingerprintShort: string;
  meta: Record<string, string>;
  updatedAtMs: number;
}

export interface WaystationAttemptDto {
  scheme: string;
  label: string;
  shortCode9: string;
  probeRttMs: number | null;
  ok: boolean;
  detail: string;
}

export interface WaystationConnectOutcomeDto {
  ok: boolean;
  device: DeviceDto | null;
  winningScheme: string | null;
  winningLabel: string | null;
  detail: string;
  attempts: WaystationAttemptDto[];
}

export interface WaystationSavedConfig {
  serverHost: string;
  serverPort: string;
  roomId: string;
  nickname: string;
  token: string;
  roomSecret: string;
  useSystemProxy: boolean;
}

export interface WaystationDeployResultDto {
  ok: boolean;
  deployedUrl: string | null;
  needLogin: boolean;
  workerDir: string;
  log: string;
  summary: string;
}

export interface WaystationDeployLogRecord {
  id: string;
  createdAt: number;
  ok: boolean;
  deployedUrl: string | null;
  summary: string;
  log: string;
}

const ENABLED_KEY = "rd.waystation.enabled";
const CONFIG_KEY = "rd.waystation.config.v1";
const DEPLOY_LOGS_KEY = "rd.waystation.deployLogs.v1";
const ENABLED_EVENT = "rd:waystation-enabled-change";
const HEARTBEAT_MS = 15_000;

/** 是否启用《中间站》功能（默认开启，搭建者/用户可随时关闭）。 */
export function loadWaystationEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(ENABLED_KEY);
    return raw === null ? true : raw === "1";
  } catch {
    return true;
  }
}

export function saveWaystationEnabled(enabled: boolean): void {
  if (!enabled && runtimeState.joined) {
    void leaveWaystationRoom();
  }
  try {
    window.localStorage.setItem(ENABLED_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent<boolean>(ENABLED_EVENT, { detail: enabled }));
}

export function subscribeWaystationEnabled(cb: (enabled: boolean) => void): () => void {
  const onCustom = (ev: Event) => cb(Boolean((ev as CustomEvent<boolean>).detail));
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === ENABLED_KEY) cb(ev.newValue !== "0");
  };
  window.addEventListener(ENABLED_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(ENABLED_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

const DEFAULT_CONFIG: WaystationSavedConfig = {
  serverHost: "",
  serverPort: "443",
  roomId: "",
  nickname: "",
  token: "",
  roomSecret: "",
  useSystemProxy: true,
};

export function loadWaystationConfig(): WaystationSavedConfig {
  try {
    const raw = window.localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<WaystationSavedConfig>;
    return { ...DEFAULT_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveWaystationConfig(cfg: WaystationSavedConfig): void {
  try {
    window.localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

/** 将 9 位数字格式化为易读的 `123 456 789`。 */
export function formatCode9(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 9) return raw;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
}

export function parsePortOrNull(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return null;
  return n;
}

/**
 * 读取本机昵称与可选端点列表。
 * 默认 `collectEndpoints = false`（仅取计算机名，不触发 STUN/Iroh 或刷新配对码）。
 */
export function waystationLocalProfile(
  collectEndpoints = false,
  forceRefresh = false,
): Promise<WaystationLocalProfileDto> {
  return call("waystation_local_profile", { collectEndpoints, forceRefresh });
}

export function waystationSync(params: {
  serverHost: string;
  serverPort: number | null;
  roomId: string;
  nickname?: string;
  token?: string;
  roomSecret?: string;
  forceRefreshLocal?: boolean;
  useSystemProxy?: boolean;
}): Promise<WaystationRoomSnapshotDto> {
  return call("waystation_sync", {
    req: {
      serverHost: params.serverHost.trim(),
      serverPort: params.serverPort,
      roomId: params.roomId.trim(),
      nickname: params.nickname?.trim() || null,
      token: params.token?.trim() || null,
      roomSecret: params.roomSecret?.trim() || null,
      forceRefreshLocal: Boolean(params.forceRefreshLocal),
      useSystemProxy: params.useSystemProxy ?? true,
    },
  });
}

export function waystationLeave(params: {
  serverHost: string;
  serverPort: number | null;
  roomId: string;
  token?: string;
  roomSecret?: string;
  sessionSecret?: string;
  useSystemProxy?: boolean;
}): Promise<void> {
  return call("waystation_leave", {
    serverHost: params.serverHost.trim(),
    serverPort: params.serverPort,
    roomId: params.roomId.trim(),
    token: params.token?.trim() || null,
    roomSecret: params.roomSecret?.trim() || null,
    sessionSecret: params.sessionSecret?.trim() || null,
    useSystemProxy: params.useSystemProxy ?? true,
  });
}

export function waystationResolveCode(params: {
  serverHost: string;
  serverPort: number | null;
  code9: string;
  token?: string;
  roomSecret?: string;
  useSystemProxy?: boolean;
}): Promise<WaystationCodeEntryDto> {
  return call("waystation_resolve_code", {
    serverHost: params.serverHost.trim(),
    serverPort: params.serverPort,
    code9: params.code9.trim(),
    token: params.token?.trim() || null,
    roomSecret: params.roomSecret?.trim() || null,
    useSystemProxy: params.useSystemProxy ?? true,
  });
}

export function waystationDeployCf(params?: {
  action?: "deploy" | "login";
  workerDir?: string;
  useSystemProxy?: boolean;
}): Promise<WaystationDeployResultDto> {
  return call("waystation_deploy_cf", {
    action: params?.action ?? "deploy",
    workerDir: params?.workerDir?.trim() || null,
    useSystemProxy: params?.useSystemProxy ?? true,
  });
}

export function loadWaystationDeployLogs(): WaystationDeployLogRecord[] {
  try {
    const raw = window.localStorage.getItem(DEPLOY_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WaystationDeployLogRecord[]) : [];
  } catch {
    return [];
  }
}

export function appendWaystationDeployLog(
  res: WaystationDeployResultDto,
): WaystationDeployLogRecord[] {
  const entry: WaystationDeployLogRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    ok: res.ok,
    deployedUrl: res.deployedUrl,
    summary: res.summary,
    log: res.log,
  };
  const next = [entry, ...loadWaystationDeployLogs()].slice(0, 20);
  try {
    window.localStorage.setItem(DEPLOY_LOGS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  return next;
}

export function deleteWaystationDeployLog(id: string): WaystationDeployLogRecord[] {
  const next = loadWaystationDeployLogs().filter((x) => x.id !== id);
  try {
    window.localStorage.setItem(DEPLOY_LOGS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearWaystationDeployLogs(): WaystationDeployLogRecord[] {
  try {
    window.localStorage.removeItem(DEPLOY_LOGS_KEY);
  } catch {
    // ignore
  }
  return [];
}

export function waystationAutoConnect(params: {
  nickname: string;
  pairCode?: string;
  endpoints: WaystationPublishedEndpoint[];
  forcedScheme?: string | null;
  forcedCode9?: string | null;
}): Promise<WaystationConnectOutcomeDto> {
  return call("waystation_auto_connect", {
    req: {
      nickname: params.nickname,
      pairCode: params.pairCode?.trim() || null,
      endpoints: params.endpoints,
      forcedScheme: params.forcedScheme ?? null,
      forcedCode9: params.forcedCode9 ?? null,
    },
  });
}

// ---------------------------------------------------------------------------
// 全局后台心跳会话（修复 P0 #2：切换页面/进入远程桌面不断线）
// ---------------------------------------------------------------------------

export interface WaystationRuntimeState {
  joined: boolean;
  snapshot: WaystationRoomSnapshotDto | null;
  sessionSecret: string;
  activeConfig: WaystationSavedConfig | null;
}

let runtimeState: WaystationRuntimeState = {
  joined: false,
  snapshot: null,
  sessionSecret: "",
  activeConfig: null,
};

let heartbeatTimer: number | null = null;
const runtimeListeners = new Set<(st: WaystationRuntimeState) => void>();

function emitRuntime(): void {
  const snap = { ...runtimeState };
  for (const cb of runtimeListeners) {
    cb(snap);
  }
}

function stopHeartbeat(): void {
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeat(): void {
  stopHeartbeat();
  heartbeatTimer = window.setInterval(() => {
    if (!runtimeState.joined || !runtimeState.activeConfig) {
      stopHeartbeat();
      return;
    }
    syncWaystationRoom(runtimeState.activeConfig, false).catch(() => undefined);
  }, HEARTBEAT_MS);
}

export function getWaystationRuntime(): WaystationRuntimeState {
  return { ...runtimeState };
}

export function subscribeWaystationRuntime(
  cb: (st: WaystationRuntimeState) => void,
): () => void {
  runtimeListeners.add(cb);
  return () => {
    runtimeListeners.delete(cb);
  };
}

export async function syncWaystationRoom(
  cfg: WaystationSavedConfig,
  forceRefreshLocal = false,
): Promise<WaystationRoomSnapshotDto> {
  const res = await waystationSync({
    serverHost: cfg.serverHost,
    serverPort: parsePortOrNull(cfg.serverPort),
    roomId: cfg.roomId,
    nickname: cfg.nickname,
    token: cfg.token,
    roomSecret: cfg.roomSecret,
    forceRefreshLocal,
    useSystemProxy: cfg.useSystemProxy,
  });
  runtimeState = {
    joined: true,
    snapshot: res,
    sessionSecret: res.sessionSecret ?? runtimeState.sessionSecret,
    activeConfig: { ...cfg },
  };
  startHeartbeat();
  emitRuntime();
  return res;
}

export async function leaveWaystationRoom(): Promise<void> {
  const prevCfg = runtimeState.activeConfig ?? loadWaystationConfig();
  const prevSecret = runtimeState.sessionSecret;
  stopHeartbeat();
  runtimeState = {
    joined: false,
    snapshot: null,
    sessionSecret: "",
    activeConfig: null,
  };
  emitRuntime();
  if (prevCfg.serverHost.trim() && prevCfg.roomId.trim()) {
    try {
      await waystationLeave({
        serverHost: prevCfg.serverHost,
        serverPort: parsePortOrNull(prevCfg.serverPort),
        roomId: prevCfg.roomId,
        token: prevCfg.token,
        roomSecret: prevCfg.roomSecret,
        sessionSecret: prevSecret,
        useSystemProxy: prevCfg.useSystemProxy,
      });
    } catch {
      // ignore network failure on leave
    }
  }
}

/** 仅单测重置全局运行态使用。 */
export function resetWaystationRuntimeForTest(): void {
  stopHeartbeat();
  runtimeState = {
    joined: false,
    snapshot: null,
    sessionSecret: "",
    activeConfig: null,
  };
  emitRuntime();
}
