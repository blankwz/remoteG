/**
 * 《空间站》（Waystation）前端 API、本地持久化配置与全局后台心跳会话。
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

/** 是否启用《空间站》功能（默认开启，搭建者/用户可随时关闭）。 */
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
  recordWaystationRoom(cfg);
  startHeartbeat();
  emitRuntime();
  return res;
}

// ---------------------------------------------------------------------------
// 空间站房间历史 / 收藏 + 简单加密分享口令（RD-STATION-v1:...）
// ---------------------------------------------------------------------------

const WAYSTATION_ROOMS_KEY = "rd.waystation.rooms.v1";
const WAYSTATION_ROOMS_EVENT = "rd:waystation-rooms-changed";
const STATION_INVITE_PREFIX = "RD-STATION-v1:";
const STATION_OBFUSCATION_KEY = "rd-space-station-2026-xor-key!";

export interface WaystationRoomRecord {
  id: string;
  serverHost: string;
  serverPort: string;
  roomId: string;
  token: string;
  roomSecret: string;
  useSystemProxy: boolean;
  favorite: boolean;
  lastJoinedAt: number;
}

function makeRoomRecordId(serverHost: string, serverPort: string, roomId: string): string {
  return `${serverHost.trim().toLowerCase()}:${serverPort.trim() || "443"}/${roomId.trim()}`;
}

export function loadWaystationRooms(): WaystationRoomRecord[] {
  try {
    const raw = window.localStorage.getItem(WAYSTATION_ROOMS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as WaystationRoomRecord[];
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && typeof x.serverHost === "string" && typeof x.roomId === "string")
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.lastJoinedAt - a.lastJoinedAt);
  } catch {
    return [];
  }
}

export function saveWaystationRooms(rooms: WaystationRoomRecord[]): void {
  try {
    window.localStorage.setItem(WAYSTATION_ROOMS_KEY, JSON.stringify(rooms.slice(0, 24)));
    window.dispatchEvent(new CustomEvent(WAYSTATION_ROOMS_EVENT, { detail: rooms }));
  } catch {
    // ignore storage errors
  }
}

export function recordWaystationRoom(cfg: WaystationSavedConfig): WaystationRoomRecord[] {
  const host = cfg.serverHost.trim();
  const room = cfg.roomId.trim();
  if (!host || !room) return loadWaystationRooms();
  const id = makeRoomRecordId(host, cfg.serverPort, room);
  const existing = loadWaystationRooms();
  const prev = existing.find((r) => r.id === id);
  const rec: WaystationRoomRecord = {
    id,
    serverHost: host,
    serverPort: cfg.serverPort.trim() || "443",
    roomId: room,
    token: cfg.token,
    roomSecret: cfg.roomSecret,
    useSystemProxy: cfg.useSystemProxy,
    favorite: prev?.favorite ?? false,
    lastJoinedAt: Date.now(),
  };
  const next = [rec, ...existing.filter((r) => r.id !== id)].sort(
    (a, b) => Number(b.favorite) - Number(a.favorite) || b.lastJoinedAt - a.lastJoinedAt,
  );
  saveWaystationRooms(next);
  return next;
}

export function toggleWaystationRoomFavorite(id: string): WaystationRoomRecord[] {
  const next = loadWaystationRooms()
    .map((r) => (r.id === id ? { ...r, favorite: !r.favorite } : r))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.lastJoinedAt - a.lastJoinedAt);
  saveWaystationRooms(next);
  return next;
}

export function removeWaystationRoom(id: string): WaystationRoomRecord[] {
  const next = loadWaystationRooms().filter((r) => r.id !== id);
  saveWaystationRooms(next);
  return next;
}

export function subscribeWaystationRooms(cb: (rooms: WaystationRoomRecord[]) => void): () => void {
  const onEvt = () => cb(loadWaystationRooms());
  const onStorage = (e: StorageEvent) => {
    if (e.key === WAYSTATION_ROOMS_KEY) cb(loadWaystationRooms());
  };
  window.addEventListener(WAYSTATION_ROOMS_EVENT, onEvt);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(WAYSTATION_ROOMS_EVENT, onEvt);
    window.removeEventListener("storage", onStorage);
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/** 将当前空间站房间配置编码为简单加密分享口令（不含本机昵称），方便直接发给对方一键解析入房。 */
export function encodeWaystationInvite(cfg: Pick<WaystationSavedConfig, "serverHost" | "serverPort" | "roomId" | "token" | "roomSecret" | "useSystemProxy">): string {
  const payload = JSON.stringify({
    h: cfg.serverHost.trim(),
    p: cfg.serverPort.trim() || "443",
    r: cfg.roomId.trim(),
    t: cfg.token,
    s: cfg.roomSecret,
    x: cfg.useSystemProxy ? 1 : 0,
  });
  const plain = new TextEncoder().encode(payload);
  const salt = new Uint8Array(4);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(salt);
  } else {
    salt.set([0x42, 0x7a, 0x19, 0xc3]);
  }
  const keyBytes = new TextEncoder().encode(STATION_OBFUSCATION_KEY);
  const out = new Uint8Array(4 + plain.length + 1);
  out.set(salt, 0);
  let checksum = 0x5a;
  for (let i = 0; i < plain.length; i += 1) {
    const b = plain[i] ?? 0;
    checksum = (checksum + b * 31 + i) & 0xff;
    const mask = (keyBytes[i % keyBytes.length] ?? 0) ^ (salt[i % 4] ?? 0) ^ ((i * 17) & 0xff);
    out[4 + i] = b ^ mask;
  }
  out[4 + plain.length] = checksum;
  return `${STATION_INVITE_PREFIX}${bytesToBase64Url(out)}`;
}

/** 从任意粘贴文本中自动提取并解析空间站加密分享口令。 */
export function decodeWaystationInvite(raw: string): Partial<WaystationSavedConfig> | null {
  const match = raw.match(/RD-STATION-v1:[A-Za-z0-9_-]+/);
  if (!match) return null;
  try {
    const tokenBody = match[0].slice(STATION_INVITE_PREFIX.length);
    const buf = base64UrlToBytes(tokenBody);
    if (buf.length < 6) return null;
    const salt = buf.slice(0, 4);
    const cipherLen = buf.length - 5;
    const expectedSum = buf[buf.length - 1] ?? 0;
    const keyBytes = new TextEncoder().encode(STATION_OBFUSCATION_KEY);
    const plain = new Uint8Array(cipherLen);
    let checksum = 0x5a;
    for (let i = 0; i < cipherLen; i += 1) {
      const mask = (keyBytes[i % keyBytes.length] ?? 0) ^ (salt[i % 4] ?? 0) ^ ((i * 17) & 0xff);
      const b = (buf[4 + i] ?? 0) ^ mask;
      plain[i] = b;
      checksum = (checksum + b * 31 + i) & 0xff;
    }
    if (checksum !== expectedSum) return null;
    const obj = JSON.parse(new TextDecoder().decode(plain)) as {
      h?: string;
      p?: string;
      r?: string;
      t?: string;
      s?: string;
      x?: number;
    };
    if (!obj.h || !obj.r) return null;
    return {
      serverHost: String(obj.h),
      serverPort: String(obj.p || "443"),
      roomId: String(obj.r),
      token: String(obj.t || ""),
      roomSecret: String(obj.s || ""),
      useSystemProxy: obj.x === 1,
    };
  } catch {
    return null;
  }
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
