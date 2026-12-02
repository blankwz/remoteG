/**
 * 《中间站》（Waystation）前端 API 与本地持久化配置。
 *
 * 与「方案实验室」完全解耦，面向日常极简房间化远控：
 * - 支持 Cloudflare Workers 免费版（零 VPS）或自建 IP:端口；
 * - 支持整体开启/关闭（关闭后不产生任何后台心跳与网络请求）；
 * - 所有 IPC 统一经 `bridge.call` 收口。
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
}

const ENABLED_KEY = "rd.waystation.enabled";
const CONFIG_KEY = "rd.waystation.config.v1";
const ENABLED_EVENT = "rd:waystation-enabled-change";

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

export function waystationLocalProfile(
  forceRefresh = false,
): Promise<WaystationLocalProfileDto> {
  return call("waystation_local_profile", { forceRefresh });
}

export function waystationSync(params: {
  serverHost: string;
  serverPort: number | null;
  roomId: string;
  nickname?: string;
  token?: string;
  roomSecret?: string;
  forceRefreshLocal?: boolean;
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
    },
  });
}

export function waystationLeave(params: {
  serverHost: string;
  serverPort: number | null;
  roomId: string;
  token?: string;
}): Promise<void> {
  return call("waystation_leave", {
    serverHost: params.serverHost.trim(),
    serverPort: params.serverPort,
    roomId: params.roomId.trim(),
    token: params.token?.trim() || null,
  });
}

export function waystationResolveCode(params: {
  serverHost: string;
  serverPort: number | null;
  code9: string;
  token?: string;
}): Promise<WaystationCodeEntryDto> {
  return call("waystation_resolve_code", {
    serverHost: params.serverHost.trim(),
    serverPort: params.serverPort,
    code9: params.code9.trim(),
    token: params.token?.trim() || null,
  });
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
