/**
 * 设备命令封装（T-019）：列表 / 6 位码配对 / 连接 / 断开 / 探测 / 解码能力上报。
 *
 * DTO 字段为 camelCase（Rust 侧 `#[serde(rename_all = "camelCase")]`）。
 */
import { call } from "./bridge";

/** Agent 默认监听端口（地址省略端口时由 Rust 侧补全）。 */
export const AGENT_DEFAULT_PORT = 21118;

/** 控制端自身版本（vite define 注入 package.json version）。 */
declare const __APP_VERSION__: string;
export const APP_VERSION = __APP_VERSION__;

// ---------------------------------------------------------------------------
// 融合模式被控状态（D-013 包5 UI 化）
// ---------------------------------------------------------------------------

/** 被控端在线状态（本机=被控机）。 */
export interface HostStatusDto {
  listenAddrs: string[];
  peers: { name: string; sinceSecs: number }[];
  paused: boolean;
}

/** 配对码 + 建议地址。 */
export interface PairCodeDto {
  code: string;
  addrs: string[];
  paused: boolean;
}

export function hostStatus(): Promise<HostStatusDto> {
  return call("host_status");
}

export function generatePairCode(): Promise<PairCodeDto> {
  return call("generate_pair_code");
}

/** 编辑已配对设备（名称/地址）。 */
export function editDevice(
  id: string,
  name: string,
  addr: string,
  relay: string,
): Promise<DeviceDto> {
  return call("edit_device", { id, name, addr, relay: relay || null });
}

/** Tailscale 链路测试（直达 or DERP 中继 + 逐跳延迟）。 */
export function tailscalePing(ip: string): Promise<string> {
  return call("tailscale_ping", { ip });
}

/** 已配对设备（含在线状态）。 */
export interface DeviceDto {
  id: string;
  name: string;
  addr: string;
  /** SHA-256(证书 DER) 的 64 字符小写 hex。 */
  fingerprintHex: string;
  /** 加入时间（Unix 秒）。 */
  addedAt: number;
  online: boolean;
  /** 物理网卡 MAC（WOL 远程开机用；空 = 未采集过）。 */
  macAddrs: string[];
  /** 原生中继地址（T-032；直连失败时自动回退）。 */
  relay: string | null;
}

/** 远程开机（T-031 WOL）：向本网段广播魔术包（需同网段）。 */
export function wakeDevice(id: string): Promise<void> {
  return call("wake_device", { id });
}

/** 读被控端原生中继地址（T-033；未配置 = null）。 */
export function getRelayAddr(): Promise<string | null> {
  return call("get_relay_addr");
}

/** 写被控端原生中继地址（空串 = 清除）；被控核心随 rd-controller 启动，重启生效。 */
export function setRelayAddr(relay: string, relaySecret?: string): Promise<void> {
  return call("set_relay_addr", { relay, ...(relaySecret !== undefined ? { relaySecret } : {}) });
}

/** EasyTier 组网设置（T-043；对应 agent.toml 的 [easytier] 节）。 */
export interface EasyTierSettings {
  enabled: boolean;
  binaryPath: string;
  cliPath: string;
  networkName: string;
  networkSecret: string;
  peerUrls: string[];
  virtualIp: string;
  noTun: boolean;
  forwards: string[];
}

/** 读 EasyTier 设置（未配置 = 全默认、enabled=false）。 */
export function getEasytier(): Promise<EasyTierSettings> {
  return call("get_easytier");
}

/** 写 EasyTier 设置（整体替换 [easytier] 节）；重启 rd 后生效。 */
export function setEasytier(settings: EasyTierSettings): Promise<void> {
  return call("set_easytier", {
    settings: {
      enabled: settings.enabled,
      binary_path: settings.binaryPath,
      cli_path: settings.cliPath,
      network_name: settings.networkName,
      network_secret: settings.networkSecret,
      peer_urls: settings.peerUrls,
      virtual_ip: settings.virtualIp,
      no_tun: settings.noTun,
      forwards: settings.forwards,
    },
  });
}

/** connect_device 返回的对端能力。 */
export interface HelloAckDto {
  protoVer: number;
  hostName: string;
  encodeCaps: string[];
  /** 被控端应用版本（v0.1，版本一致性排查用）。 */
  hostVersion: string;
}

// ---------------------------------------------------------------------------
// 被控端版本记录（连接成功时写入；设备卡/会话 HUD 展示，版本一致性排查）
// ---------------------------------------------------------------------------

const HOST_VERSION_PREFIX = "rd.hostVersion.";

/** 记录某设备的被控端版本（connect 成功时调用）。 */
export function rememberHostVersion(deviceId: string, version: string): void {
  try {
    window.localStorage.setItem(HOST_VERSION_PREFIX + deviceId, version);
  } catch {
    // 存储不可用：仅失去版本展示，不影响功能
  }
}

/** 读取某设备的被控端版本；未连接过返回 null。 */
export function getHostVersion(deviceId: string): string | null {
  try {
    return window.localStorage.getItem(HOST_VERSION_PREFIX + deviceId);
  } catch {
    return null;
  }
}

/** UDP 局域网发现的设备（未配对，仅提供"添加设备"建议地址）。 */
export interface DiscoveredDeviceDto {
  name: string;
  addr: string;
  fingerprintShortHex: string;
}

/** 本机解码能力（前端探测后上报，连接握手时填入 Hello）。 */
export interface DecodeCapsDto {
  h264Baseline420: boolean;
  h264High444: boolean;
  hevc?: boolean;
  av1?: boolean;
}

// ---------------------------------------------------------------------------
// 最后连接的设备（导航栏「窗口列表 / 会话」入口指向它；localStorage 持久化）
// ---------------------------------------------------------------------------

const LAST_DEVICE_KEY = "rd.lastDeviceId";

/** 记住最后连接的设备 id（连接成功 / 窗口列表装载成功时调用）。 */
export function rememberLastDeviceId(id: string): void {
  try {
    window.localStorage.setItem(LAST_DEVICE_KEY, id);
  } catch {
    // 存储不可用（隐私模式等）：仅失去导航快捷入口，不影响功能
  }
}

/** 读取最后连接的设备 id；从未连接过返回 null。 */
export function getLastDeviceId(): string | null {
  try {
    const id = window.localStorage.getItem(LAST_DEVICE_KEY);
    return id !== null && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

/** 清除记忆（删除该设备时调用，避免导航指向不存在的设备）。 */
export function clearLastDeviceId(): void {
  try {
    window.localStorage.removeItem(LAST_DEVICE_KEY);
  } catch {
    // 同上，忽略
  }
}

export function listDevices(): Promise<DeviceDto[]> {
  return call("list_devices");
}

/** 广播扫描局域网内的 rd-agent（约 1.5s，发现≠信任）。 */
export function discoverDevices(): Promise<DiscoveredDeviceDto[]> {
  return call("discover_devices");
}

export function pairDevice(addr: string, code: string, name: string): Promise<DeviceDto> {
  return call("pair_device", { addr, code, name });
}

export function removeDevice(id: string): Promise<void> {
  return call("remove_device", { id });
}

export function connectDevice(id: string): Promise<HelloAckDto> {
  return call("connect_device", { id });
}

export function disconnectDevice(id: string): Promise<void> {
  return call("disconnect_device", { id });
}

export function probeDevice(id: string): Promise<boolean> {
  return call("probe_device", { id });
}

export function setDecodeCaps(caps: DecodeCapsDto): Promise<void> {
  return call("set_decode_caps", { caps });
}

/** 授权状态快照（设置页「版本与授权」）。 */
export interface LicenseStatusDto {
  plan: "free" | "pro";
  name: string;
  devicesMax: number;
}

export function getLicenseStatus(): Promise<LicenseStatusDto> {
  return call("get_license_status");
}

export function activateLicense(code: string): Promise<LicenseStatusDto> {
  return call("activate_license", { code });
}

/**
 * WebCodecs 解码能力探测（应用启动时调用一次）：
 * - H.264 Baseline 4:2:0：avc1.42E033（兜底能力，默认视为支持）；
 * - H.264 High 4:4:4：avc1.F40033（supports_444 探测）。
 */
export async function probeDecodeCaps(): Promise<DecodeCapsDto> {
  const safeProbe = (codec: string) =>
    VideoDecoder.isConfigSupported({ codec })
      .then((r) => r.supported === true)
      .catch(() => false);
  const probeHevc = async (): Promise<boolean> => {
    if (await safeProbe("hvc1.1.6.L153.B0")) return true;
    // 主流 profile 不支持时，再依次探测备选 HEVC profile/level（仅在失败路径触发）
    if (await safeProbe("hev1.1.6.L153.B0")) return true;
    return safeProbe("hvc1.1.6.L120.B0");
  };
  const [h264Baseline420, h264High444, hevc, av1] = await Promise.all([
    safeProbe("avc1.42E033"),
    safeProbe("avc1.F40033"),
    probeHevc(),
    safeProbe("av01.0.12M.08"),
  ]);
  return {
    h264Baseline420,
    h264High444,
    hevc,
    av1,
  };
}

const decodeCapsKey = Symbol.for("rd.controller.decodeCapsInitialization");
const decodeCapsHost = globalThis as typeof globalThis & { [decodeCapsKey]?: Promise<void> };
/** One startup probe per WebView, including StrictMode and Vite module reloads. */
export function initializeDecodeCaps(): Promise<void> {
  return decodeCapsHost[decodeCapsKey] ??= probeDecodeCaps().then(setDecodeCaps);
}

// ---------------------------------------------------------------------------
// 连接历史（R12 设计#3：设备行「上次连接」时间感；localStorage 先例 lastDeviceId）
// ---------------------------------------------------------------------------

const CONNECT_LOG_KEY = "rd.connectLog";
const CONNECT_LOG_MAX = 50;

interface ConnectLogEntry {
  readonly id: string;
  readonly ts: number;
}

function readConnectLog(): readonly ConnectLogEntry[] {
  try {
    const raw = window.localStorage.getItem(CONNECT_LOG_KEY);
    if (raw === null) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ConnectLogEntry[]) : [];
  } catch {
    return [];
  }
}

/** 记录一次成功连接（进入窗口页即记；重复连同一设备只更新时刻）。 */
export function recordConnect(deviceId: string): void {
  try {
    const next = [
      { id: deviceId, ts: Date.now() },
      ...readConnectLog().filter((e) => e.id !== deviceId),
    ].slice(0, CONNECT_LOG_MAX);
    window.localStorage.setItem(CONNECT_LOG_KEY, JSON.stringify(next));
  } catch {
    // 存储不可用仅失去时间感，不致命
  }
}

/** 上次成功连接时刻；无记录返回 null。 */
export function lastConnectedAt(deviceId: string): number | null {
  return readConnectLog().find((e) => e.id === deviceId)?.ts ?? null;
}

/** 相对时间人话（刚刚/n 分钟前/n 小时前/n 天前/更早）。 */
export function relativeTime(ts: number): string {
  const secs = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (secs < 60) {
    return "刚刚";
  }
  if (secs < 3600) {
    return `${Math.floor(secs / 60)} 分钟前`;
  }
  if (secs < 86400) {
    return `${Math.floor(secs / 3600)} 小时前`;
  }
  if (secs < 86400 * 30) {
    return `${Math.floor(secs / 86400)} 天前`;
  }
  return "更早";
}

export interface EasyTierPeerDto {
  hostname: string;
  ipv4: string;
  cost: string;
  latencyMs: number | null;
}

export interface EasyTierStatusDto {
  installed: boolean;
  binaryPath: string;
  defaultInstallDir?: string;
  enabled: boolean;
  running?: boolean;
  noTun?: boolean;
  networkName: string;
  virtualIp: string;
  peerUrls: string[];
  inviteCode: string | null;
  peers: EasyTierPeerDto[];
}

export interface EasyTierInviteResultDto {
  ok: boolean;
  launched?: boolean;
  noTun?: boolean;
  inviteCode: string;
  networkName: string;
  peerUrls: string[];
  binaryFound: boolean;
  binaryPath: string;
  hint: string;
}

export function easytierDetectStatus(): Promise<EasyTierStatusDto> {
  return call("easytier_detect_status");
}

export function easytierGenerateInvite(
  peerUrls: string[],
): Promise<EasyTierInviteResultDto> {
  return call("easytier_generate_invite", { peerUrls });
}

export function easytierJoinInvite(
  inviteCode: string,
): Promise<EasyTierInviteResultDto> {
  return call("easytier_join_invite", { inviteCode });
}

export interface EasyTierAutoInstallDto {
  ok: boolean;
  version: string;
  binaryPath: string;
  toolsDir: string;
  detail: string;
  logs?: string[];
}

export function easytierAutoInstall(
  installDir?: string | null,
): Promise<EasyTierAutoInstallDto> {
  return call("easytier_auto_install", {
    installDir: installDir?.trim() || null,
  });
}

export function easytierBindLocalPath(
  path: string,
  installDir?: string | null,
): Promise<EasyTierAutoInstallDto> {
  return call("easytier_bind_local_path", {
    path: path.trim(),
    installDir: installDir?.trim() || null,
  });
}

export interface RelayIdStatusDto {
  numericId: string;
  rawId: number;
  relayAddr: string | null;
  fingerprintShort: string;
}

export interface RelayResolveIdResultDto {
  ok: boolean;
  online: boolean;
  numericId: string;
  rttMs: number | null;
  peerFingerprintShort: string | null;
  detail: string;
}

export function relayIdStatus(): Promise<RelayIdStatusDto> {
  return call("relay_id_status");
}

export function relayResolveId(
  relayAddr: string,
  numericId: string,
): Promise<RelayResolveIdResultDto> {
  return call("relay_resolve_id", { relayAddr, numericId });
}

export interface DirectConnectOutcomeDto {
  ok: boolean;
  needPairCode: boolean;
  device: DeviceDto | null;
  routeTag: string;
  detail: string;
}

export function labConnectDirectOrMesh(params: {
  targetAddr: string;
  relayAddr?: string;
  code?: string;
  name?: string;
}): Promise<DirectConnectOutcomeDto> {
  return call("lab_connect_direct_or_mesh", {
    targetAddr: params.targetAddr.trim(),
    relayAddr: params.relayAddr?.trim() || null,
    code: params.code?.trim() || null,
    name: params.name?.trim() || null,
  });
}

export function connectByRelayId(params: {
  relayAddr: string;
  numericId: string;
  code?: string;
  name?: string;
}): Promise<DirectConnectOutcomeDto> {
  return call("connect_by_relay_id", {
    relayAddr: params.relayAddr.trim(),
    numericId: params.numericId.trim(),
    code: params.code?.trim() || null,
    name: params.name?.trim() || null,
  });
}

/** 开关远端系统音频内录回传（WASAPI Loopback → IMA-ADPCM），可选自动静音被控端。 */
export function setRemoteAudio(
  deviceId: string,
  enabled: boolean,
  muteHost = false,
): Promise<boolean> {
  return call("set_remote_audio", { deviceId, enabled, muteHost });
}

/** 查询 Windows RDService 系统服务状态（支持 UAC / 锁屏穿透）。 */
export function winServiceStatus(): Promise<{ installed: boolean; running: boolean; detail: string }> {
  return call("win_service_status");
}

/** 一键 UAC 提权安装并启动 Windows RDService 系统服务。 */
export function winServiceInstall(): Promise<string> {
  return call("win_service_install");
}

/** 一键 UAC 提权卸载 Windows RDService 系统服务。 */
export function winServiceUninstall(): Promise<string> {
  return call("win_service_uninstall");
}
