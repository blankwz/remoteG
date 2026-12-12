/**
 * 会话命令封装（T-021）：窗口打开/关闭、视口上报、窗口组事件订阅、
 * 调试 PNG 导出（写入下载目录）。
 *
 * - window_id 沿用 T-020 约定：十进制字符串（u64 保精度）；
 * - 帧经 `Channel` 到达：Rust 侧 `InvokeResponseBody::Raw` → onmessage 收到
 *   `ArrayBuffer`，首字节为帧类型（1=视频 2=瓦片 3=失效，见 TileLayer.ts）；
 * - PNG 导出直接调用 tauri-plugin-fs 的 `write_file`（capabilities 已授权
 *   `fs:allow-download-write-recursive`），原始字节走 IPC raw body，
 *   不经 JSON 数组展开；下载目录经 core path 插件解析。
 */
import { Channel, invoke } from "@tauri-apps/api/core";
import { downloadDir } from "@tauri-apps/api/path";
import { call, isTauriRuntime } from "./bridge";

/** 适配模式（proto FitMode 的字符串形式）。 */
export type FitMode = "FIT" | "SCALE" | "NATIVE";

/** 可用缩放倍率（任务卡步骤 6：100% / 150% / 200%）。 */
export const ZOOM_LEVELS = [1, 1.5, 2] as const;

/** open_window 的 ack。流 id 仅透传展示（帧按帧头 window_id 路由）。 */
export interface OpenWindowAckDto {
  /** 窗口句柄的十进制字符串。 */
  windowId: string;
  /** RenderLevel 枚举名（M1 恒 L0_PIXEL）。 */
  level: string;
  /** Codec 枚举名（HUD 显示）。 */
  codec: string;
  w: number;
  h: number;
  videoStreamId: number;
  tileStreamId: number;
}

/** Agent 码率自适应统计（StatsReport，连接级）。 */
export interface StatsDto {
  fps: number;
  rttMs: number;
  kbps: number;
  decodeMs: number;
}

/** 窗口组内的窗口条目（子窗口或根）。 */
export interface GroupWindowDto {
  id: string;
  title: string;
  process: string;
  pid: number;
  /** 屏幕坐标（前端相对根原点换算偏移）。 */
  x: number;
  y: number;
  w: number;
  h: number;
  dpi: number;
  resizable: boolean;
}

/** 窗口组事件种类。 */
export type GroupEventKind =
  | "CHILD_ADDED"
  | "CHILD_REMOVED"
  | "MOVED"
  | "TITLE"
  | "DESTROYED"
  | "FIT_DEGRADED"
  | "STATS";

/** 窗口组事件。 */
export interface GroupEventDto {
  kind: GroupEventKind;
  /** 事件携带的窗口信息；FIT_DEGRADED / STATS 为 null。 */
  info: GroupWindowDto | null;
  /** FIT_DEGRADED 的提示文案。 */
  message: string | null;
  /** STATS 的统计值。 */
  stats: StatsDto | null;
  /** 事件所属窗口组根（十进制字符串）。 */
  rootId: string;
}

/**
 * 打开窗口会话（先注册帧路由再 RPC OpenWindow，Rust 侧保证顺序）。
 *
 * `maxFps` 传 0 表示未指定（Agent 用配置默认值）；帧异步到达 `onFrame`。
 * `viewOnly`（v0.1）= 只看不控：Agent 侧丢弃对该窗口的键鼠注入。
 */
export function openWindow(
  deviceId: string,
  windowId: string,
  fit: FitMode,
  maxFps: number,
  viewOnly: boolean,
  onFrame: (frame: ArrayBuffer) => void,
): Promise<OpenWindowAckDto> {
  if (!isTauriRuntime()) {
    // demo：假 ack（画面区域保持深色舞台，STATS 由 subscribeGroupEvents 喂）
    return Promise.resolve({
      windowId,
      level: "L0_PIXEL",
      codec: "L0_H264_420",
      w: 2560,
      h: 1392,
      videoStreamId: 1,
      tileStreamId: 2,
    });
  }
  const on_frame = new Channel<ArrayBuffer>();
  on_frame.onmessage = onFrame;
  return call("open_window", {
    deviceId,
    windowId,
    fit,
    maxFps,
    viewOnly,
    onFrame: on_frame,
  });
}

/** 主动请求 Agent 立即补发 1 帧 IDR 关键帧（Phase 1 黑屏/重建自愈）。 */
export function requestKeyframe(deviceId: string, windowId: string): Promise<void> {
  if (!isTauriRuntime()) {
    void deviceId;
    void windowId;
    return Promise.resolve();
  }
  return call("request_keyframe", { deviceId, windowId });
}

/** FreeRDP 风格帧级反压与 QoE 上报（解码/渲染完成时节流调用）。 */
export function reportFrameAck(
  deviceId: string,
  windowId: string,
  lastRenderedSeq: number,
  decodeQueue: number,
  decodeMs: number,
  renderMs = 0,
): Promise<void> {
  if (!isTauriRuntime()) {
    void deviceId;
    void windowId;
    void lastRenderedSeq;
    void decodeQueue;
    void decodeMs;
    void renderMs;
    return Promise.resolve();
  }
  return call("report_frame_ack", {
    deviceId,
    windowId,
    lastRenderedSeq,
    decodeQueue,
    decodeMs,
    renderMs,
  });
}

/** SessionState（v0.1）：Agent 会话级状态通知。 */
export interface SessionStateDto {
  /** proto SessionState.Kind：1=AGENT_CLOSING 2=PAUSED 3=RESUMED 4=LOCKED 5=UNLOCKED */
  kind: number;
  reason: string;
}

/** SessionState → 用户可读文案。 */
export function sessionStateText(s: SessionStateDto): string | null {
  switch (s.kind) {
    case 1:
      return s.reason || "被控端已退出 rd-agent";
    case 2:
      return "对方已暂停共享（画面/输入/终端全部停止）";
    case 3:
      return null; // 恢复：清横幅
    case 4:
      return "对方已锁屏，画面暂停；解锁后自动恢复";
    case 5:
      return null;
    case 6:
      return "对方正在使用电脑，远程控制已暂停（对方停手约 2 秒后自动恢复）";
    case 7:
      return null; // 本机空闲恢复：清横幅
    default:
      return null;
  }
}

/** 订阅 Agent 会话级状态（断开时任务自动退出）。demo 无推送源（Channel
 * 依赖 Tauri internals，浏览器环境不可构造）。 */
export function subscribeSessionState(
  deviceId: string,
  onState: (s: SessionStateDto) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    void deviceId;
    void onState;
    return Promise.resolve(() => undefined);
  }
  const ch = new Channel<SessionStateDto>();
  ch.onmessage = onState;
  return call("subscribe_session_state", { deviceId, onState: ch });
}

/** Agent 虚拟屏状态（T-044 一期；05_api §9.1）。 */
export interface VdisplayStateDto {
  /** 0 CREATED / 1 SWITCHED / 2 DESTROYED / 3 FAILED */
  kind: number;
  width: number;
  height: number;
  message: string;
}

/** 订阅虚拟屏状态（建屏/换档/撤屏/失败，断开时任务自动退出）。demo 推一条
 * CREATED 让更多菜单档位组在预览可见（Channel 依赖 Tauri internals，浏览器
 * 环境不可构造，故在守卫分支内模拟推送；档位点击静默成功）。 */
export function subscribeVdisplayState(
  deviceId: string,
  onState: (s: VdisplayStateDto) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    void deviceId;
    setTimeout(() => onState({ kind: 0, width: 540, height: 950, message: "" }), 300);
    return Promise.resolve(() => undefined);
  }
  const ch = new Channel<VdisplayStateDto>();
  ch.onmessage = onState;
  return call("subscribe_vdisplay_state", { deviceId, onState: ch });
}

/**
 * 虚拟屏换档（SetDisplayWidth RPC）：成功仅代表回执到位，新尺寸以
 * SWITCHED 通知为准；非法档位/未建屏 reject（Error{60}，message 大白话）。
 * 档位 540~1080 步进 10。
 */
export function setDisplayWidth(deviceId: string, width: number): Promise<void> {
  return call("set_display_width", { deviceId, width });
}

/** 发送文本到被控端剪贴板（v0.1）。 */
export function sendClipboard(deviceId: string, text: string): Promise<void> {
  return call("send_clipboard", { deviceId, text });
}

/** 读取被控端剪贴板文本（v0.1；超时 2s）。 */
export function requestClipboard(deviceId: string): Promise<string> {
  return call("request_clipboard", { deviceId });
}

/** 发送控制端剪贴板图片到被控端（PNG）。 */
export function sendClipboardImage(deviceId: string): Promise<number> {
  return call("send_clipboard_image", { deviceId });
}

/** 从被控端拉取剪贴板图片写入控制端（PNG）。 */
export function requestClipboardImage(deviceId: string): Promise<number> {
  return call("request_clipboard_image", { deviceId });
}

/** 关闭窗口会话（撤销帧路由 + 单向 CloseWindow；重复关闭安全）。 */
export function closeWindow(deviceId: string, windowId: string): Promise<void> {
  return call("close_window", { deviceId, windowId });
}

/** 上报视口（Fit 1:1 适配；`dpr` 传 devicePixelRatio / zoom）。 */
export function setViewport(
  deviceId: string,
  windowId: string,
  cssW: number,
  cssH: number,
  dpr: number,
): Promise<void> {
  return call("set_viewport", { deviceId, windowId, cssW, cssH, dpr });
}

/** 画质档位（T-028 F5；`windowId` 省略 = 会话内全部窗口）。 */
export type QualityPreset = "auto" | "high" | "medium" | "low";

export function setQuality(
  deviceId: string,
  preset: QualityPreset,
  windowId?: string,
): Promise<void> {
  return call("set_quality", { deviceId, preset, windowId: windowId ?? null });
}

/** 隐私屏开关（T-028 F9，Pro 功能；被控端断开自动解除）。 */
export function setPrivacy(deviceId: string, on: boolean): Promise<void> {
  return call("set_privacy", { deviceId, on });
}

/**
 * 订阅窗口组事件流；事件异步到达 `onEvent`。
 *
 * 订阅任务在 Channel 被回收或设备断开时由 Rust 侧自动结束。
 */
export function subscribeGroupEvents(
  deviceId: string,
  rootId: string,
  onEvent: (event: GroupEventDto) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    // demo：每 1s 推一条 STATS（HUD/码率显示有活数据）
    const timer = window.setInterval(() => {
      onEvent({
        kind: "STATS",
        info: null,
        message: null,
        stats: {
          fps: 58 + Math.floor(Math.random() * 5),
          rttMs: 5 + Math.floor(Math.random() * 4),
          kbps: 7800 + Math.floor(Math.random() * 900),
          decodeMs: 1.2,
        },
        rootId,
      });
    }, 1000);
    return Promise.resolve(() => window.clearInterval(timer));
  }
  const on_event = new Channel<GroupEventDto>();
  on_event.onmessage = onEvent;
  return call("subscribe_group_events", { deviceId, rootId, onEvent: on_event });
}

/**
 * 把 PNG 字节写入系统下载目录，返回完整路径（调试导出 Ctrl+Shift+S 用）。
 *
 * 直接调用 `plugin:fs|write_file`：payload 为 raw 字节，path/options 走
 * IPC headers（与 tauri-plugin-fs 官方 JS 封装的调用形态一致，避免为导出
 * 单帧 PNG 引入 plugin-fs npm 依赖）。
 */
export async function saveFileToDownloads(fileName: string, bytes: Uint8Array): Promise<string> {
  if (!isTauriRuntime()) {
    return `demo-downloads/${fileName}`;
  }
  const dir = await downloadDir();
  const path = `${dir}/${fileName}`;
  await invoke("plugin:fs|write_file", bytes, {
    headers: {
      path: encodeURIComponent(path),
      options: JSON.stringify({}),
    },
  });
  return path;
}
