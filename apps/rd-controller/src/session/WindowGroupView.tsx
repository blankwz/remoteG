/**
 * 窗口组视图（T-021）：单标签内容。每组一个 Channel（root + 子窗口帧都路由
 * 到此），视频层之上叠瓦片层；Fit 模式 ResizeObserver 去抖上报视口实现远端
 * 1:1 适配；Scale 本地等比缩放（contain）；Native 1:1 可滚动；zoom 经
 * effectiveDpr 生效。断线遮罩 + 3 次自动重连；Ctrl+Shift+S 导出函数注册到
 * exportFnRef 由页面层快捷键触发。
 *
 * 帧分发（模块级纯函数 dispatchFrame）：按首字节类型 + 帧头 window_id
 * 路由到对应窗口的 H264Decoder / TileLayer，未知窗口的帧安全忽略。
 *
 * 处理面注册表不变量：surfacesRef 只能经 registerSurface 增删（WindowSurface
 * 挂载注册/卸载注销），主会话 effect 重建（断线重连 epoch++）不得清空——
 * 否则注册 effect 依赖未变、无人重新注册，帧被 dispatchFrame 静默丢弃（黑屏）。
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CompositionEvent,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { connectDevice } from "../api/devices";
import {
  keyEvent,
  mouseButton,
  mouseMove,
  mouseWheel,
  textInput,
  touchGesture,
  type TouchGestureEvent,
} from "../api/input";
import { getHostVersion } from "../api/devices";
import { call, listenStub } from "../api/bridge";
import {
  closeWindow,
  openWindow,
  reportFrameAck,
  requestClipboard,
  requestKeyframe,
  saveFileToDownloads,
  sendClipboard,
  sessionStateText,
  setViewport,
  subscribeGroupEvents,
  subscribeSessionState,
} from "../api/session";
import {
  hitWindow,
  InputMapper,
  loadCmdToCtrl,
  loadKeyboardInputMode,
  mapButton,
  mapGroupPoint,
  MouseMovePacer,
  normalizeWheel,
  saveCmdToCtrl,
  type KeyInput,
} from "../input/InputMapper";
import {
  codecStringFor,
  H264Decoder,
  parseVideoHeader,
  VIDEO_HEADER_LEN,
  type DecodeStats,
} from "../video/decoder";
import {
  loadHudConfig,
  subscribeHudConfig,
  type HudConfig,
  type HudFieldKey,
} from "../ui/sessionPrefs";
import {
  buildCanvasFilter,
  buildSharpenKernel,
  loadPictureSettings,
  subscribePictureSettings,
  type PictureSettings,
} from "../video/pictureEnhancer";
import {
  CanvasTileSurface,
  FRAME_INVALIDATE,
  FRAME_TILE,
  FRAME_VIDEO,
  parseTileHeader,
  TILE_HEADER_LEN,
  TileLayer,
  tilePayloadLen,
  type TileHeader,
} from "./TileLayer";
import {
  childOffset,
  effectiveDpr,
  useSessionSnapshot,
  type SessionStore,
} from "./SessionStore";
import styles from "./Session.module.css";
import { recordFrameDiagnostics } from "../video/frameDiagnostics";

/** Fit 视口上报去抖（任务卡步骤 6；Agent 侧另有 150ms trailing 去抖）。 */
const VIEWPORT_DEBOUNCE_MS = 150;
/** 断线自动重连退避基数（第 n 次失败后等待 min(n×基数, 上限) 再试）。 */
const RECONNECT_BACKOFF_MS = 800;
/** 重连退避上限（D-013 包2：睡眠唤醒/Agent 重启场景持续重试直到恢复）。 */
const RECONNECT_BACKOFF_MAX_MS = 30_000;

/** 隐藏的键盘捕获 textarea（任务卡步骤 5）：1px 透明，不参与指针命中。 */
const CAPTURE_STYLE: CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  width: 1,
  height: 1,
  opacity: 0,
  border: "none",
  padding: 0,
  margin: 0,
  resize: "none",
  outline: "none",
  overflow: "hidden",
  pointerEvents: "none",
};

/** 会话阶段。 */
type Phase = "connecting" | "open" | "reconnecting" | "failed";

/** 单窗口的帧处理面（视频解码器 + 瓦片层 + 对应 canvas 引用 + 暂停标记）。
 * 不继承 FrameSink（那是 dispatchFrame 的最小结构视图）；结构兼容可直接
 * 传入帧分发。 */
interface SurfaceHandle {
  /** 后台标签降流（P0-3）：true 时 dispatchFrame 在入口丢弃该窗口全部帧。 */
  paused: boolean;
  onKeyframe?: (slice: ArrayBuffer) => void;
  decoder: H264Decoder | null;
  tile: TileLayer | null;
  videoCanvas: HTMLCanvasElement | null;
  tileCanvas: HTMLCanvasElement | null;
}

/** 把 Error/unknown 统一成消息文本。 */
function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 等待毫秒。 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/** 等待画面占位：阶段化文案 + 超时兜底（>20s 给出行动出口，不无限装死）。 */
function WaitingPlaceholder({ phase }: { phase: Phase }) {
  const [waitedMs, setWaitedMs] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const iv = window.setInterval(() => setWaitedMs(Date.now() - start), 1000);
    return () => window.clearInterval(iv);
  }, []);
  const text =
    phase !== "open"
      ? "正在连接远端…"
      : waitedMs < 4000
        ? "已连接 · 等待远端画面…"
        : "仍在等待画面…对方屏幕可能已锁定，或被控端正在启动";
  const timedOut = phase === "open" && waitedMs >= 20000;
  return (
    <div className={styles.stageWaiting} aria-live="polite">
      <div className={styles.stageWaitingCard}>
        <span className={styles.stageWaitingSpin} aria-hidden="true" />
        <span>
          {text}
          {timedOut && (
            <span className={styles.stageWaitingTimeout}>
              已等待 {Math.round(waitedMs / 1000)} 秒仍未出画。
              <button
                type="button"
                className={styles.stageWaitingRetry}
                onClick={goWindowsList}
              >
                返回窗口列表检查
              </button>
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

/** 返回该设备的窗口列表（遮罩出口用）。 */
function goWindowsList(): void {
  const m = new RegExp("#/session/([^/?]+)").exec(window.location.hash);
  window.location.hash = m !== null ? `#/windows/${m[1] ?? ""}` : "#/devices";
}

/** 帧分发目标的最小结构（SurfaceHandle 结构兼容；测试可注入替身）。 */
export interface FrameSink {
  /** 暂停门控（P0-3）：true = 该窗口的帧在入口丢弃（解码/绘制全跳过）。
   * 缺省（undefined）视为不暂停——测试替身与既有用例无需感知。 */
  readonly paused?: boolean;
  /** 最近一帧关键帧（25B 头 + AU），供 ack.codec 晚于首帧到达重建解码器时零延迟回放。 */
  onKeyframe?: (slice: ArrayBuffer) => void;
  decoder: { push(buf: ArrayBuffer, byteOffset?: number): void } | null;
  tile: {
    handleTile(
      header: TileHeader,
      rgba: Uint8ClampedArray<ArrayBuffer>,
    ): boolean;
    handleInvalidate(header: TileHeader): boolean;
    onVideoSeq?: (seq: number) => void;
  } | null;
}

/**
 * 处理面注册表的唯一增删入口：handle 为 null 注销（WindowSurface 卸载），
 * 否则按 winId 注册/覆盖。条目只能由此增删——主会话 effect 重建（断线重连
 * epoch++）不清空注册表，否则重连后注册 effect 依赖未变、无人重新注册，
 * 帧会被 dispatchFrame 静默丢弃（重连黑屏，切标签重挂载才恢复）。
 */
export function registerSurface<H>(
  surfaces: Map<string, H>,
  id: string,
  handle: H | null,
): void {
  if (handle === null) {
    surfaces.delete(id);
  } else {
    surfaces.set(id, handle);
  }
}

/**
 * 帧分发：首字节为类型，视频/瓦片帧头自偏移 1 起解析，按 window_id
 * 路由到对应窗口的处理面；未知窗口的帧安全忽略。
 *
 * 暂停门控（P0-3 后台标签降流）：sink.paused = true 的窗口在入口丢弃全部
 * 帧（视频不解码、瓦片不绘制）。恢复由调用方负责：先 resetForKeyframe
 * （参考链已断，等下个 keyframe），帧重新路由后画面续播。
 */
export function dispatchFrame(
  surfaces: ReadonlyMap<string, FrameSink>,
  buf: ArrayBuffer,
): void {
  if (buf.byteLength < 1 + TILE_HEADER_LEN) {
    return;
  }
  const type = new Uint8Array(buf)[0] ?? 0;
  if (type === FRAME_VIDEO) {
    if (buf.byteLength < 1 + VIDEO_HEADER_LEN) {
      return;
    }
    const header = parseVideoHeader(buf, 1);
    const sink = surfaces.get(header.windowId.toString());
    if (sink === undefined) {
      return;
    }
    if (header.keyframe && sink.onKeyframe) {
      sink.onKeyframe(buf.slice(1));
    }
    if (sink.paused === true) {
      return;
    }
    sink.tile?.onVideoSeq?.(header.seq);
    sink.decoder?.push(buf, 1);
  } else if (type === FRAME_TILE) {
    const header = parseTileHeader(buf, 1);
    const len = tilePayloadLen(header);
    if (buf.byteLength < 1 + TILE_HEADER_LEN + len) {
      return;
    }
    const sink = surfaces.get(header.windowId.toString());
    if (sink === undefined || sink.paused === true) {
      return;
    }
    const rgba = new Uint8ClampedArray(buf, 1 + TILE_HEADER_LEN, len);
    sink.tile?.handleTile(header, rgba);
  } else if (type === FRAME_INVALIDATE) {
    const header = parseTileHeader(buf, 1);
    const sink = surfaces.get(header.windowId.toString());
    if (sink === undefined || sink.paused === true) {
      return;
    }
    sink.tile?.handleInvalidate(header);
  }
}

interface WindowSurfaceProps {
  /** 窗口 id（十进制字符串，帧路由键）。 */
  winId: string;
  /** 挂载时注册处理面、卸载时注销。 */
  register: (id: string, handle: SurfaceHandle | null) => void;
  /** 解码统计回调（父层只关心根窗口）。 */
  onStats: (winId: string, stats: DecodeStats) => void;
  /** 定位样式（absolute + left/top）。 */
  style: CSSProperties;
  /** 1:1 物理映射（CSS 像素 = 物理像素 / dpr）。 */
  effDpr: number;
  /** 整数倍缩放时启用 pixelated。 */
  pixelated: boolean;
  /** WebCodecs codec string（按 ack.codec 选定，组内窗口一致）。 */
  codec: string;
  /** 解码器缺首帧 / 错误重建 / 重置时主动请求 Agent 补发 IDR。 */
  /** 仅作用于有损 videoCanvas 的色彩/锐化滤镜，避免对无损 tileCanvas 二次卷积产生振铃白边。 */
  videoFilter?: string;
  onNeedKeyframe?: () => void;
  onFrameAck?: (ack: { lastRenderedSeq: number; decodeQueue: number; decodeMs: number; renderMs: number }) => void;
  /** 会话重开代数：变更时注销旧处理面并重建（重连成功后帧路由随之恢复）。 */
  sessionEpoch: number;
}

/** 单窗口叠层：{视频 canvas, 瓦片 canvas}，瓦片在上、透明背景。 */
function WindowSurface({
  winId,
  register,
  onStats,
  style,
  effDpr,
  pixelated,
  codec,
  videoFilter,
  onNeedKeyframe,
  onFrameAck,
  sessionEpoch,
}: WindowSurfaceProps) {
  const videoRef = useRef<HTMLCanvasElement>(null);
  const tileRef = useRef<HTMLCanvasElement>(null);
  const lastKeyframeRef = useRef<{ epoch: number; slice: ArrayBuffer | null }>({
    epoch: -1,
    slice: null,
  });
  const [size, setSize] = useState({ width: 0, height: 0 });
  // 回调走 ref，避免 effect 因回调身份变化反复重建 decoder
  const onStatsRef = useRef(onStats);
  useEffect(() => {
    onStatsRef.current = onStats;
  }, [onStats]);
  const onNeedKeyframeRef = useRef(onNeedKeyframe);
  useEffect(() => {
    onNeedKeyframeRef.current = onNeedKeyframe;
  }, [onNeedKeyframe]);
  const onFrameAckRef = useRef(onFrameAck);
  useEffect(() => {
    onFrameAckRef.current = onFrameAck;
  }, [onFrameAck]);

  useEffect(() => {
    const video = videoRef.current;
    const tileEl = tileRef.current;
    if (video === null || tileEl === null) {
      return undefined;
    }
    if (lastKeyframeRef.current.epoch !== sessionEpoch) {
      lastKeyframeRef.current = { epoch: sessionEpoch, slice: null };
    }
    const handle: SurfaceHandle = {
      // paused 由 register 包装按当前 active 覆盖（挂载即降流对齐）
      paused: false,
      onKeyframe: (slice) => {
        lastKeyframeRef.current = { epoch: sessionEpoch, slice };
      },
      decoder: null,
      tile: null,
      videoCanvas: video,
      tileCanvas: tileEl,
    };
    handle.tile = new TileLayer(new CanvasTileSurface(tileEl));
    try {
      handle.decoder = new H264Decoder(
        video,
        (stats) => {
          // 视频尺寸变化（重新 IDR）→ 瓦片层整层清空（任务卡步骤 4）
          handle.tile?.setSize(stats.width, stats.height);
          setSize({ width: stats.width, height: stats.height });
          onStatsRef.current(winId, stats);
        },
        codec,
        () => {
          onNeedKeyframeRef.current?.();
        },
        (ack) => {
          onFrameAckRef.current?.(ack);
        },
      );
      // 若首帧 IDR 早于 OpenWindowAck 到达（因 codec 变更触发本次重建），立即回放该 IDR 防黑屏
      if (lastKeyframeRef.current.slice !== null) {
        handle.decoder.push(lastKeyframeRef.current.slice);
      }
    } catch (err) {
      // 解码器初始化失败不崩挂载 effect：decoder 保持 null，帧分发安全忽略，
      // 占位层（等待画面）持续显示
      console.error("decoder init failed", err);
      handle.decoder = null;
    }
    register(winId, handle);
    return () => {
      handle.decoder?.close();
      register(winId, null);
    };
    // codec 变化（ack 到达后 444 协商命中）→ 关闭旧解码器、按协商 profile
    // 重建；420（默认值不变）时不重跑，零开销。sessionEpoch 变化（断线重连
    // 成功后 epoch++ 重建会话）→ 同样注销并重建，保证解码器/瓦片层不跨会话
    // 复用。React 子 effect 先于父主 effect 运行：重建后的注册先于新会话的
    // openWindow，首帧不丢；若重建时已有帧到达（竞争窗口极小），新解码器
    // 等待下一个 keyframe。
  }, [winId, register, codec, sessionEpoch]);

  // canvas 像素尺寸 = 视频尺寸（decoder 内部设置）；CSS = 像素 / effectiveDpr
  const css: CSSProperties =
    size.width > 0
      ? {
          ...style,
          width: `${size.width / effDpr}px`,
          height: `${size.height / effDpr}px`,
        }
      : { ...style, visibility: "hidden" };
  const rendering = pixelated ? "pixelated" : "auto";
  return (
    <div className={styles.surface} style={css}>
      <canvas
        ref={videoRef}
        className={styles.videoCanvas}
        style={{ imageRendering: rendering, filter: videoFilter }}
      />
      <canvas
        ref={tileRef}
        className={styles.tileCanvas}
        style={{ imageRendering: rendering }}
      />
    </div>
  );
}

/** 录屏控制器（T-028 F10）：页面层经 ref 调 start/stop；stop 完成返回文件路径。 */
export interface RecordControl {
  start: () => Promise<void>;
  stop: () => Promise<string>;
}

/** 会话操作控制器（悬浮工具栏迁移，2026-10-27）：只看切换 + 剪贴板互传。 */
export interface SessionControl {
  /** 翻转只看不控（即时生效——输入门控在发送层逐条判定）。 */
  toggleViewOnly: () => void;
  /** 控制端剪贴板 → 远端。空内容/失败抛错（人话）。 */
  copyToRemote: () => Promise<void>;
  /** 远端剪贴板 → 控制端。空内容/失败抛错（人话）。 */
  copyFromRemote: () => Promise<void>;
  /** 当前只看态（工具栏高亮）。 */
  viewOnly: boolean;
}

interface GroupViewProps {
  deviceId: string;
  windowId: string;
  store: SessionStore;
  /** 是否为激活标签（R13 保活：非激活实例隐藏挂载——ref 注册与视口上报
   * 必须让位给激活实例，否则工具栏控制器指错标签、Fit 上报 1×1）。 */
  active: boolean;
  /** HUD 显隐（Ctrl+Shift+H 切换）。 */
  showHud: boolean;
  /** 导出函数注册位（页面层 Ctrl+Shift+S 触发）。 */
  exportFnRef: RefObject<(() => Promise<string>) | null>;
  /** 录屏控制注册位（页面层工具栏 ⏺ 触发；null = 未挂载）。 */
  recordCtlRef: RefObject<RecordControl | null>;
  /** 会话操作注册位（只看/剪贴板；null = 未挂载）。 */
  sessionCtlRef: RefObject<SessionControl | null>;
  /** 录制中标签被关闭：卸载路径自动落盘后回调（path=null 表示保存失败），
   * 页面层据此复位 REC 徽标并告知用户（R11 D01）。 */
  onRecordingAutoStop: (path: string | null, error?: string) => void;
  /** 根窗口被远端销毁（DESTROYED 事件命中根）→ 页面移除标签。 */
  onRootGone: () => void;
  /** 设备名（首帧品牌时刻显示，R14 设计：产品的第二个记忆瞬间）。 */
  deviceName: string | null;
  /** 本次会话握手实时获取的被控端版本（优先于 localStorage 缓存）。 */
  hostVersion?: string;
  /** 虚拟屏当前档位宽（物理像素；null = 未启用虚拟屏）。块 4/T-049：触屏
   * 手势阈值的 scale 语义在虚拟屏窗口上切为「虚拟屏宽 / 画面 css 宽」——
   * 虚拟屏换档会改变远程侧的物理宽度，普通「窗口物理宽」语义的阈值会随
   * 档位漂移，按虚拟屏宽取才与手指所见比例一致。 */
  vdisplayWidth: number | null;
}

/** 窗口组视图：一个标签的全部内容。 */
export function WindowGroupView({
  deviceId,
  hostVersion,
  windowId,
  store,
  active,
  deviceName,
  showHud,
  exportFnRef,
  recordCtlRef,
  sessionCtlRef,
  onRecordingAutoStop,
  onRootGone,
  vdisplayWidth,
}: GroupViewProps) {
  const snapshot = useSessionSnapshot(store);
  const containerRef = useRef<HTMLDivElement>(null);
  const surfacesRef = useRef(new Map<string, SurfaceHandle>());
  const [phase, setPhase] = useState<Phase>("connecting");
  const [error, setError] = useState<string | null>(null);
  /** 当前是第几次重连尝试（遮罩文案用；0 = 不在重连中）。 */
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  /** 只看不控（R12 迁入 SessionStore：随标签持久 + 快照驱动高亮）。 */
  const viewOnly = snapshot.viewOnly;
  /** Agent 会话级状态横幅（锁屏/暂停/退出；null = 不显示）。 */
  const [banner, setBanner] = useState<string | null>(null);
  /** 被控机本机有人在用（D-013 包5）：仅首次弹 3s 轻提示，后续仅保持禁止光标。 */
  const [hostBusy, setHostBusy] = useState(false);
  const [hostBusyHint, setHostBusyHint] = useState(false);
  const hostBusyNotifiedRef = useRef(false);
  const hostBusyTimerRef = useRef<number | undefined>(undefined);
  /** HUD「复制」按钮的已复制闪示。 */
  const [copiedFlash, setCopiedFlash] = useState(false);
  const [hudConfig, setHudConfig] = useState<HudConfig>(() => loadHudConfig());
  useEffect(() => subscribeHudConfig(setHudConfig), []);
  /** 重开代数：重连成功/模式切换需重建会话时递增。 */
  const [epoch, setEpoch] = useState(0);
  const [rootStats, setRootStats] = useState<DecodeStats | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  // 回调走 ref，避免主 effect 因回调身份变化被反复重建
  const onRootGoneRef = useRef(onRootGone);
  useEffect(() => {
    onRootGoneRef.current = onRootGone;
  });
  const onRecordingAutoStopRef = useRef(onRecordingAutoStop);
  useEffect(() => {
    onRecordingAutoStopRef.current = onRecordingAutoStop;
  });

  /** 首帧品牌时刻：画面首帧（rootStats 首次非空）浮现设备名 2.6s（R14 设计
   * ——产品的第二个记忆瞬间；装饰层 aria-hidden，连接成功已由占位层播报）。 */
  const [brandFlash, setBrandFlash] = useState(false);
  const seenFrameRef = useRef(false);
  useEffect(() => {
    if (seenFrameRef.current || rootStats === null || !active || deviceName === null) {
      return undefined;
    }
    seenFrameRef.current = true;
    setBrandFlash(true);
    const t = window.setTimeout(() => setBrandFlash(false), 2600);
    return () => window.clearTimeout(t);
  }, [rootStats, active, deviceName]);

  /** 处理面注册表（子组件挂载注册、卸载注销）；条目只能经 registerSurface 增删。
   * 保持解码器常热（不暂停丢帧）：Stream 模式编码器无周期 IDR，若切签暂停丢帧会
   * 破坏参考链导致切回后必须等待超时并整路重连；保持解码器常热可实现 0ms 秒切。 */
  const register = useCallback((id: string, handle: SurfaceHandle | null) => {
    registerSurface(
      surfacesRef.current,
      id,
      handle === null ? null : { ...handle, paused: false },
    );
  }, []);

  const onSurfaceStats = useCallback(
    (winId: string, stats: DecodeStats) => {
      recordFrameDiagnostics(deviceIdRef.current, winId, stats);
      if (winId === windowId) {
        setRootStats(stats);
      }
    },
    [windowId],
  );

  // ---- 输入映射（T-022 挂载）----

  const groupRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** Cmd→Ctrl（任务卡步骤 7，默认开，localStorage 持久化）。 */
  const [cmdToCtrl, setCmdToCtrl] = useState<boolean>(() => loadCmdToCtrl());
  /** 发送时读取最新 deviceId，避免闭包捕获旧连接。 */
  const deviceIdRef = useRef(deviceId);
  useEffect(() => {
    deviceIdRef.current = deviceId;
  }, [deviceId]);
  /** 根窗口视频物理尺寸（坐标映射基准；未出首帧 stats 时回退 open_window ack 尺寸）。 */
  const rootStatsRef = useRef(rootStats);
  rootStatsRef.current = rootStats;
  const ackRef = useRef(snapshot.ack);
  ackRef.current = snapshot.ack;

  /** 吞掉发送错误：输入丢失不弹错，断连由会话层遮罩与重连兜底。 */
  const sendInput = useCallback((p: Promise<void>) => {
    void p.catch(() => undefined);
  }, []);

  /** 键盘 / IME 映射器（生命周期 = 本标签；失焦抬起全部按下键）。 */
  const mapperRef = useRef<InputMapper | null>(null);
  if (mapperRef.current === null) {
    mapperRef.current = new InputMapper(
      {
        key: (k) => {
          sendInput(
            keyEvent(deviceIdRef.current, k.scancode, k.extended, k.down, k.modifiers),
          );
        },
        text: (t) => {
          sendInput(textInput(deviceIdRef.current, t));
        },
      },
      { cmdToCtrl, keyboardMode: loadKeyboardInputMode() },
    );
  }
  useEffect(() => {
    const mapper = mapperRef.current;
    if (mapper !== null) {
      mapper.cmdToCtrl = cmdToCtrl;
    }
  }, [cmdToCtrl]);

  /** 鼠标移动 144Hz 首沿直发 + rAF 合并器（卸载丢弃挂起帧）。 */
  const pacerRef = useRef<MouseMovePacer | null>(null);
  if (pacerRef.current === null) {
    pacerRef.current = new MouseMovePacer(
      (m) => {
        sendInput(mouseMove(deviceIdRef.current, m.windowId, m.x, m.y));
      },
      undefined,
      undefined,
      true,
    );
  }
  useEffect(
    () => () => {
      pacerRef.current?.cancel();
      mapperRef.current?.releaseAll();
      if (touchTimerRef.current !== null) {
        clearTimeout(touchTimerRef.current);
        touchTimerRef.current = null;
      }
    },
    [sendInput],
  );

  /**
   * 触控手势路径（改造项 C）：pointerType==="touch" 的事件不走鼠标路径，
   * 采集原始事件（窗口相对物理坐标）16ms 批量喂控制端翻译
   * （rd-touch-translate）。手势期间钉住按下命中的窗口（capture 语义）；
   * 惯性帧由控制端常驻任务驱动，前端松手即止。
   */
  const touchTargetRef = useRef<{
    winId: string;
    ox: number;
    oy: number;
    w: number;
    h: number;
    scale: number;
  } | null>(null);
  const touchBufRef = useRef<TouchGestureEvent[]>([]);
  const touchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushTouch = useCallback(() => {
    if (touchTimerRef.current !== null) {
      clearTimeout(touchTimerRef.current);
      touchTimerRef.current = null;
    }
    const buf = touchBufRef.current;
    touchBufRef.current = [];
    const target = touchTargetRef.current;
    if (buf.length === 0 || target === null) {
      return;
    }
    void touchGesture(
      deviceIdRef.current,
      target.winId,
      { w: target.w, h: target.h, scale: target.scale },
      buf,
    ).catch(() => undefined);
  }, []);
  const queueTouch = useCallback(
    (kind: TouchGestureEvent["kind"], x: number, y: number, t: number): void => {
      touchBufRef.current.push({ kind, x, y, t });
      if (touchTimerRef.current === null) {
        touchTimerRef.current = setTimeout(flushTouch, 16);
        // release 是手势终点，立即发不延迟——调用方 queueTouch 后自行
        // flushTouch()（此处统一 16ms 批量只为拖动降噪）
      }
    },
    [flushTouch],
  );

  /** 组容器 CSS 坐标 → 根窗口物理像素（优先取根 videoCanvas 真实绘制矩形，消除黑边/边框偏移）。 */
  const toPhys = useCallback(
    (clientX: number, clientY: number) => {
      const rootCanvas = surfacesRef.current.get(windowId)?.videoCanvas ?? null;
      const canvasRect = rootCanvas?.getBoundingClientRect() ?? null;
      const el = groupRef.current;
      const rect =
        canvasRect !== null && canvasRect.width > 0 && canvasRect.height > 0
          ? canvasRect
          : el?.getBoundingClientRect() ?? null;
      if (rect === null) {
        return null;
      }
      const rs = rootStatsRef.current;
      const ack = ackRef.current;
      const physW = rs !== null && rs.width > 0 ? rs.width : (ack?.w ?? 0);
      const physH = rs !== null && rs.height > 0 ? rs.height : (ack?.h ?? 0);
      if (rect.width <= 0 || rect.height <= 0 || physW <= 0 || physH <= 0) {
        return null;
      }
      return mapGroupPoint(
        clientX - rect.left,
        clientY - rect.top,
        rect.width,
        rect.height,
        physW,
        physH,
      );
    },
    [windowId],
  );

  /** 物理坐标命中的窗口记录（子窗口上层优先，回退根窗口）。 */
  const hitAt = useCallback(
    (p: { x: number; y: number }) => {
      const rs = rootStatsRef.current;
      const ack = ackRef.current;
      const physW = rs !== null && rs.width > 0 ? rs.width : (ack?.w ?? 0);
      const physH = rs !== null && rs.height > 0 ? rs.height : (ack?.h ?? 0);
      if (physW <= 0 || physH <= 0) {
        return null;
      }
      return hitWindow(p.x, p.y, windowId, physW, physH, snapshot.children);
    },
    [windowId, snapshot.children],
  );

  /**
   * 按下中的鼠标按钮：按下时命中的窗口（含其在根坐标系中的偏移）与
   * **该窗口相对坐标**（协议 x/y 为目标窗口客户区坐标，Agent 按窗口自身
   * 原点换算）。抬起按原窗原位发送。
   */
  const downWinsRef = useRef(
    new Map<number, { id: string; ox: number; oy: number; x: number; y: number }>(),
  );

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (phase !== "open" || viewOnly) {
      return;
    }
    // 触控手势路径：手势期间钉住按下窗口（capture 语义，同鼠标按下拖拽）
    if (e.pointerType === "touch") {
      const target = touchTargetRef.current;
      const p = toPhys(e.clientX, e.clientY);
      if (target === null || p === null) {
        return;
      }
      queueTouch("drag", p.x - target.ox, p.y - target.oy, e.timeStamp / 1000);
      return;
    }
    const p = toPhys(e.clientX, e.clientY);
    if (p === null) {
      return;
    }
    // 有按钮按下（拖拽/拖选）：移动继续发给按下的窗口（捕获语义），
    // 不随光标跨越子窗口边界换目标
    const downs = [...downWinsRef.current.values()];
    if (downs.length > 0) {
      const target = downs[downs.length - 1];
      if (target !== undefined) {
        target.x = p.x - target.ox;
        target.y = p.y - target.oy;
        pacerRef.current?.submit({ windowId: target.id, x: target.x, y: target.y });
      }
      return;
    }
    const hit = hitAt(p);
    if (hit === null) {
      return;
    }
    pacerRef.current?.submit({
      windowId: hit.id,
      x: p.x - hit.x,
      y: p.y - hit.y,
    });
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (phase !== "open" || viewOnly) {
      return;
    }
    // macOS WKWebView 下先 preventDefault 再 focus 隐藏 textarea，避免默认点击行为吞掉焦点
    e.preventDefault();
    textareaRef.current?.focus({ preventScroll: true });
    queueMicrotask(() => {
      if (document.activeElement !== textareaRef.current) {
        textareaRef.current?.focus({ preventScroll: true });
      }
    });
    const p = toPhys(e.clientX, e.clientY);
    if (p !== null) {
      // 触控手势路径（改造项 C）：钉住命中窗口，原始事件交控制端翻译；
      // scale=远程物理宽/画面 css 宽（阈值语义），w/h=窗口客户区尺寸。
      // 块 4（T-049）：虚拟屏窗口（vdisplayWidth 非 null）改按虚拟屏档位宽
      // 取——换档改变远程侧物理宽度，普通语义（窗口物理宽/画面宽）的阈值
      // 会随换档漂移，按虚拟屏宽取才与手指所见比例一致。
      if (e.pointerType === "touch") {
        const hit = hitAt(p);
        if (hit !== null) {
          const el = groupRef.current;
          const rs = rootStatsRef.current;
          const scale =
            el !== null && el.clientWidth > 0
              ? vdisplayWidth !== null && vdisplayWidth > 0
                ? vdisplayWidth / el.clientWidth
                : vdisplayWidth === null && rs !== null && rs.width > 0
                  ? rs.width / el.clientWidth
                  : 1
              : 1;
          touchTargetRef.current = {
            winId: hit.id,
            ox: hit.x,
            oy: hit.y,
            w: hit.w,
            h: hit.h,
            scale,
          };
          queueTouch("press", p.x - hit.x, p.y - hit.y, e.timeStamp / 1000);
        }
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // 捕获失败不影响本次手势（指针未离开容器时事件仍按几何命中）
        }
        return;
      }
      const hit = hitAt(p);
      if (hit !== null) {
        const btn = mapButton(e.button);
        const rel = { x: p.x - hit.x, y: p.y - hit.y };
        downWinsRef.current.set(btn, {
          id: hit.id,
          ox: hit.x,
          oy: hit.y,
          x: rel.x,
          y: rel.y,
        });
        sendInput(mouseButton(deviceIdRef.current, hit.id, rel.x, rel.y, btn, true));
      }
    }
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 捕获失败不影响本次点击（指针未离开容器时事件仍按几何命中）
    }
  };

  /** 按下按钮抬起（pointerup / pointercancel 共用）；触控手势终点立即
   * flush（release 后惯性帧由控制端驱动，前端到此收工）。 */
  const releaseButton = (e: PointerEvent<HTMLDivElement>): void => {
    if (phase !== "open" || viewOnly) {
      return;
    }
    if (e.pointerType === "touch") {
      const target = touchTargetRef.current;
      if (target !== null) {
        const p = toPhys(e.clientX, e.clientY);
        queueTouch(
          "release",
          p === null ? target.ox : p.x - target.ox,
          p === null ? target.oy : p.y - target.oy,
          e.timeStamp / 1000,
        );
        flushTouch();
        touchTargetRef.current = null;
      }
      return;
    }
    const btn = mapButton(e.button);
    const down = downWinsRef.current.get(btn);
    if (down === undefined) {
      return;
    }
    downWinsRef.current.delete(btn);
    sendInput(mouseButton(deviceIdRef.current, down.id, down.x, down.y, btn, false));
  };

  /** 捕获丢失（Alt+Tab / 系统手势）：抬起全部按下按钮防远端卡键。 */
  const onLostPointerCapture = (): void => {
    for (const [btn, down] of downWinsRef.current) {
      sendInput(mouseButton(deviceIdRef.current, down.id, down.x, down.y, btn, false));
    }
    downWinsRef.current.clear();
  };

  // 滚轮：原生监听（passive:false 才能 preventDefault 阻止页面滚动）
  useEffect(() => {
    const el = groupRef.current;
    if (el === null) {
      return undefined;
    }
    const onWheel = (e: WheelEvent): void => {
      if (phase !== "open" || viewOnly) {
        return;
      }
      e.preventDefault();
      const p = toPhys(e.clientX, e.clientY);
      if (p === null) {
        return;
      }
      const hit = hitAt(p);
      if (hit === null) {
        return;
      }
      const { dx, dy } = normalizeWheel(e.deltaMode, e.deltaX, e.deltaY, e.shiftKey);
      if (dx !== 0 || dy !== 0) {
        sendInput(
          mouseWheel(deviceIdRef.current, hit.id, p.x - hit.x, p.y - hit.y, dx, dy),
        );
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
    };
    // viewOnly 进入门控判定，随行重建监听
  }, [phase, viewOnly, toPhys, hitAt, sendInput]);

  const keyInputOf = (e: KeyboardEvent<HTMLTextAreaElement>): KeyInput & { key: string } => ({
    code: e.code,
    key: e.key,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    altKey: e.altKey,
    metaKey: e.metaKey,
    // React 合成事件类型未暴露 isComposing/AltGraph，从原生事件读取
    isComposing: e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229,
    altGraph: e.nativeEvent.getModifierState("AltGraph"),
  });

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (viewOnly) {
      return; // 只看：键鼠停发（R11 D10，门控在发送层）
    }
    const action = mapperRef.current?.handleKeyDown(keyInputOf(e)) ?? "ignored";
    if (action === "forwarded") {
      e.preventDefault();
    }
  };

  const onKeyUp = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (viewOnly) {
      return;
    }
    const action = mapperRef.current?.handleKeyUp(keyInputOf(e)) ?? "ignored";
    if (action === "forwarded") {
      e.preventDefault();
    }
  };

  const onCompositionStart = (): void => {
    const mapper = mapperRef.current;
    if (mapper !== null) {
      mapper.composing = true;
    }
  };

  const onCompositionEnd = (e: CompositionEvent<HTMLTextAreaElement>): void => {
    const mapper = mapperRef.current;
    if (mapper !== null) {
      mapper.handleCompositionEnd(e.data);
    }
    e.currentTarget.value = "";
  };

  const onCaptureBlur = (e: FocusEvent<HTMLTextAreaElement>): void => {
    e.currentTarget.value = "";
    mapperRef.current?.releaseAll();
  };

  // 会话失活（断线重连 / 失败）：抬起远端按键与鼠标按钮，防切走后卡键
  useEffect(() => {
    if (phase !== "open") {
      mapperRef.current?.releaseAll();
      downWinsRef.current.clear();
    }
  }, [phase]);

  // 窗口失焦：发送已按下键的抬起（任务卡步骤 8）
  useEffect(() => {
    const onWinBlur = (): void => {
      mapperRef.current?.releaseAll();
    };
    window.addEventListener("blur", onWinBlur);
    return () => {
      window.removeEventListener("blur", onWinBlur);
    };
  }, []);

  // 会话打开后聚焦键盘捕获（键盘即生效；点 HUD 控件可正常夺走焦点）
  useEffect(() => {
    if (phase === "open" && active) {
      textareaRef.current?.focus({ preventScroll: true });
    }
  }, [phase, active]);

  // 容器尺寸跟踪（Scale 模式计算缩放比；Fit 视口上报另有观察器）
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) {
      return undefined;
    }
    const update = () => {
      if (el.clientWidth === 0 || el.clientHeight === 0) {
        return; // 任一维度为 0（隐藏挂载或尚未布局完成）均不采样，防止 fitScale=0 死锁黑屏
      }
      setContainerSize({ w: el.clientWidth, h: el.clientHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, []);

  // 主会话 effect：订阅组事件 + 打开窗口；epoch 变更（重连/重开）时整体重建。
  // 不变量：此处不得清空 surfacesRef——注册表由 WindowSurface 的注册 effect
  // 持有，会话重建时其依赖随 sessionEpoch 变化自行注销重注册；在此清空会使
  // 重连后的帧路由指向空表（帧被 dispatchFrame 静默丢弃 → 黑屏，切标签才恢复）。
  useEffect(() => {
    let cancelled = false;
    setPhase("connecting");
    setError(null);
    setRootStats(null);

    const onFrame = (frame: ArrayBuffer) => {
      dispatchFrame(surfacesRef.current, frame);
    };
    const sub = subscribeGroupEvents(deviceId, windowId, (ev) => {
      if (cancelled) {
        return;
      }
      store.applyGroupEvent(ev);
      if (ev.kind === "DESTROYED" && ev.info !== null && ev.info.id === windowId) {
        onRootGoneRef.current();
      }
    });
    sub.catch((e: unknown) => {
      if (!cancelled) {
        setError(errText(e));
        setPhase("failed");
      }
    });
    // 默认以 SCALE 打开（本地等比 contain，无需等远端适配首帧更快）；用户
    // 切到 FIT 才走视口上报（见下方 Fit effect）。viewOnly 恒 false：只看
    // 门控在控制端发送层逐条判定（D10），不再以重开会话为代价。
    openWindow(deviceId, windowId, "SCALE", 0, false, onFrame)
      .then((ack) => {
        if (cancelled) {
          return;
        }
        store.setAck(ack);
        setPhase("open");
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(errText(e));
          setPhase("failed");
        }
      });

    return () => {
      cancelled = true;
      // 注：不清空 surfacesRef。条目随 WindowSurface 卸载/重建由其自身注销
      // （register(id, null)）；清理函数若在此 clear，主 effect 重跑（重连
      // epoch++）时会先抹掉全部注册，且无人重新注册 → 重连黑屏。
      void sub.catch(() => undefined);
      // Agent 对未打开窗口的 CloseWindow 静默忽略，重复发送安全
      void closeWindow(deviceId, windowId).catch(() => undefined);
    };
  }, [deviceId, windowId, epoch, store]);

  // 被控端主动踢出标记（收到 AGENT_CLOSING=1 后禁止进入无限自动重连死循环）
  const kickedByHostRef = useRef(false);
  // 仅在切换设备时重置主动踢出标记，绝不在 phase 变化时清零（防止与 device-disconnected 竞态触发误重连）
  useEffect(() => {
    kickedByHostRef.current = false;
  }, [deviceId]);

  // 会话级状态（v0.1）：锁屏/暂停/Agent 退出 → 顶部横幅
  useEffect(() => {
    if (phase === "failed") {
      return undefined;
    }
    let alive = true;
    let unlisten: (() => void) | null = null;
    void subscribeSessionState(deviceId, (s) => {
      if (!alive) {
        return;
      }
      if (s.kind === 1) {
        kickedByHostRef.current = true;
        setError(s.reason || "被控端已主动断开连接");
        setPhase("failed");
        return;
      }
      // 本机优先(D-013 包5):被控机有人在用时仅首次弹 3 秒轻提示，随后自动消失仅保持禁止光标
      setBanner(s.kind === 6 ? null : sessionStateText(s));
      const busy = s.kind === 6;
      setHostBusy(busy);
      if (busy) {
        if (!hostBusyNotifiedRef.current) {
          hostBusyNotifiedRef.current = true;
          setHostBusyHint(true);
          window.clearTimeout(hostBusyTimerRef.current);
          hostBusyTimerRef.current = window.setTimeout(() => {
            setHostBusyHint(false);
          }, 3000);
        }
      } else {
        hostBusyNotifiedRef.current = false;
        setHostBusyHint(false);
        window.clearTimeout(hostBusyTimerRef.current);
      }
    })
      .then((fn) => {
        if (alive) {
          unlisten = fn;
        } else {
          fn?.();
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [deviceId, phase]);

  /** 只看不控切换（R11 D10）：即时生效——输入门控在发送层逐条判定（下方
   * 各输入 handler 入口），不再 epoch++ 重开会话（曾每次切换黑屏重连，
   * 误触恢复代价是第二次重开）。Agent 侧 open 参数恒 false，客户端不发
   * 输入即等效只看。 */
  const onToggleViewOnly = useCallback(() => {
    store.setViewOnly(!snapshot.viewOnly);
  }, [store, snapshot.viewOnly]);

  const onCopyToRemote = useCallback(async (): Promise<void> => {
    // 本机剪贴板走 Rust 侧（WebView 的 navigator.clipboard 在 Tauri 下无权限）；
    // 经 bridge call()（demo 模式给人话，R11 D06）
    const text = await call<string>("local_clipboard_read");
    // 空内容静默成功 = 假绿灯（R11 D03）：对端粘不出才开始猜，必须如实报
    if (text.length === 0) {
      throw new Error("本机剪贴板是空的，先复制点内容再发送");
    }
    await sendClipboard(deviceId, text);
  }, [deviceId]);

  const onCopyFromRemote = useCallback(async (): Promise<void> => {
    const text = await requestClipboard(deviceId);
    if (text.length === 0) {
      throw new Error("远端剪贴板当前为空");
    }
    await call<void>("local_clipboard_write", { text });
  }, [deviceId]);

  // 断线感知：区分「主动断开（被控端托盘断开/本机断开）」与「网络异常断开」；
  // 主动断开时弹出明确提示且彻底禁止自动重连，仅异常断网时进入指数退避自动重连。
  useEffect(() => {
    const un = listenStub(
      "device-disconnected",
      (e: { payload?: { deviceId?: string; intentional?: boolean; reason?: string } }) => {
        if (e.payload?.deviceId === deviceId) {
          if (kickedByHostRef.current || e.payload?.intentional === true) {
            kickedByHostRef.current = true;
            setError(e.payload?.reason || "连接已被对方主动断开（不会自动重连）");
            setPhase("failed");
            return;
          }
          setPhase((cur) => (cur === "open" ? "reconnecting" : cur));
        }
      },
    );
    return () => {
      void un.then((finalize) => finalize());
    };
  }, [deviceId]);

  // 自动重连：持续指数退避（上限 30s），成功后递增 epoch 重建会话。
  // D-013 包2：不再 3 次放弃——被控端睡眠唤醒/Agent 重启需要等待对方恢复，
  // 放弃意味着必须有人守在控制端手动点重试。
  useEffect(() => {
    if (phase !== "reconnecting") {
      return undefined;
    }
    let cancelled = false;
    const run = async () => {
      for (let attempt = 1; ; attempt += 1) {
        try {
          await connectDevice(deviceId);
          if (cancelled) {
            return;
          }
          setEpoch((n) => n + 1);
          setPhase("open");
          return;
        } catch {
          if (cancelled) {
            return;
          }
          setReconnectAttempt(attempt);
          await delay(
            Math.min(RECONNECT_BACKOFF_MS * attempt, RECONNECT_BACKOFF_MAX_MS),
          );
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [phase, deviceId]);

  // 重连成功回 open 时清零次数显示，并闪示「已重新连接」（2.5s）
  const [reconnectedFlash, setReconnectedFlash] = useState(false);
  useEffect(() => {
    if (phase === "open") {
      if (reconnectAttempt > 0) {
        setReconnectedFlash(true);
        const t = window.setTimeout(() => setReconnectedFlash(false), 2500);
        setReconnectAttempt(0);
        return () => window.clearTimeout(t);
      }
      setReconnectAttempt(0);
    }
    return undefined;
  }, [phase, reconnectAttempt]);

  // Fit 模式视口上报：初始一次 + ResizeObserver 去抖 + zoom 变化/重开后重报
  useEffect(() => {
    if (snapshot.fit !== "FIT" || !active) {
      return undefined;
    }
    const el = containerRef.current;
    if (el === null) {
      return undefined;
    }
    const isDesktopWin = (() => {
      try {
        const n = BigInt(windowId);
        return n >= 0xffff000000000000n && n < 0xffff000000000040n;
      } catch {
        return false;
      }
    })();
    const send = () => {
      const rawDpr = window.devicePixelRatio || 1;
      // 单窗口模式（如资源管理器）不把 Retina 2x 物理倍数发给 Windows 导致窗口被拉大到超屏，按 1x 逻辑尺寸适配
      const targetDpr = isDesktopWin ? rawDpr / snapshot.zoom : 1 / snapshot.zoom;
      setViewport(
        deviceId,
        windowId,
        Math.max(1, Math.round(el.clientWidth)),
        Math.max(1, Math.round(el.clientHeight)),
        targetDpr,
      ).catch(() => undefined);
    };
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(send, VIEWPORT_DEBOUNCE_MS);
    };
    send();
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
    };
  }, [active, deviceId, windowId, snapshot.fit, snapshot.zoom, phase]);

  /** 导出当前根窗口 video+tile 合成画面（原始像素 PNG → 下载目录）。 */
  const exportPng = useCallback(async (): Promise<string> => {
    const root = surfacesRef.current.get(windowId);
    const video = root?.videoCanvas;
    if (video === undefined || video === null || video.width === 0 || video.height === 0) {
      throw new Error("尚无视频帧，无法导出");
    }
    const out = document.createElement("canvas");
    out.width = video.width;
    out.height = video.height;
    const ctx = out.getContext("2d");
    if (ctx === null) {
      throw new Error("无法创建导出画布");
    }
    ctx.drawImage(video, 0, 0);
    const tile = root?.tileCanvas;
    if (tile !== undefined && tile !== null) {
      ctx.drawImage(tile, 0, 0);
    }
    const blob = await new Promise<Blob | null>((resolve) => {
      out.toBlob(resolve, "image/png");
    });
    if (blob === null) {
      throw new Error("PNG 编码失败");
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return saveFileToDownloads(`rd-${windowId}-${stamp}.png`, bytes);
  }, [windowId]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    exportFnRef.current = exportPng;
    return () => {
      if (exportFnRef.current === exportPng) {
        exportFnRef.current = null;
      }
    };
  }, [active, exportFnRef, exportPng]);

  // ---- 录屏（T-028 F10）：video+tile 逐帧合成 → MediaRecorder(webm) → 下载目录 ----

  /** 录制器（null = 未在录）；rAF 合成循环句柄与收流 Promise 随行。 */
  const recorderRef = useRef<MediaRecorder | null>(null);
  const rafRef = useRef(0);
  const blobDoneRef = useRef<Promise<Blob> | null>(null);

  const startRecording = useCallback(async (): Promise<void> => {
    if (recorderRef.current !== null) {
      throw new Error("已在录制中");
    }
    const root = surfacesRef.current.get(windowId);
    const video = root?.videoCanvas;
    if (video === undefined || video === null || video.width === 0 || video.height === 0) {
      throw new Error("尚无视频帧，无法录制");
    }
    // 常驻合成画布：rAF 把 video+tile 画进去（tile 是文字精修层，合成才是完整画面）
    const canvas = document.createElement("canvas");
    canvas.width = video.width;
    canvas.height = video.height;
    const ctx = canvas.getContext("2d");
    if (ctx === null) {
      throw new Error("无法创建录制画布");
    }
    const stream = canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) {
        chunks.push(e.data);
      }
    };
    blobDoneRef.current = new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
    });
    rec.start(1000);
    recorderRef.current = rec;
    const loop = () => {
      ctx.drawImage(video, 0, 0);
      const tile = root?.tileCanvas;
      if (tile !== undefined && tile !== null) {
        ctx.drawImage(tile, 0, 0);
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [windowId]);

  const stopRecording = useCallback(async (): Promise<string> => {
    const rec = recorderRef.current;
    const done = blobDoneRef.current;
    if (rec === null || done === null) {
      throw new Error("未在录制中");
    }
    cancelAnimationFrame(rafRef.current);
    recorderRef.current = null;
    blobDoneRef.current = null;
    if (rec.state !== "inactive") {
      rec.stop();
    }
    const blob = await done;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return saveFileToDownloads(`rd-rec-${windowId}-${stamp}.webm`, bytes);
  }, [windowId]);

  // 注册到页面层（工具栏 ⏺ 经此启停）。卸载时录制中：停止并**落盘保存**
  // （R11 D01——曾直接丢弃 blob，与 REC 徽标「切走会保存」的承诺矛盾），
  // 保存结果经 onRecordingAutoStop 回调页面层复位徽标并 toast 告知路径。
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    if (recordCtlRef) {
      recordCtlRef.current = { start: startRecording, stop: stopRecording };
    }
    return () => {
      if (recordCtlRef && recordCtlRef.current !== null) {
        recordCtlRef.current = null;
      }
      const rec = recorderRef.current;
      if (rec !== null) {
        cancelAnimationFrame(rafRef.current);
        recorderRef.current = null;
        const done = blobDoneRef.current;
        blobDoneRef.current = null;
        if (rec.state !== "inactive") {
          rec.stop();
        }
        if (done !== null) {
          void done
            .then(async (blob) => {
              const bytes = new Uint8Array(await blob.arrayBuffer());
              const stamp = new Date().toISOString().replace(/[:.]/g, "-");
              return saveFileToDownloads(`rd-rec-${windowId}-${stamp}.webm`, bytes);
            })
            .then((path) => onRecordingAutoStopRef.current(path))
            .catch((e: unknown) => onRecordingAutoStopRef.current(null, errText(e)));
        }
      }
    };
    // windowId 决定保存文件名；startRecording/stopRecording 随之变化时仅
    // 重新注册控制器，不重跑本清理逻辑
  }, [active, recordCtlRef, startRecording, stopRecording, windowId]);

  // 会话操作（只看切换/剪贴板互传）注册到页面层悬浮工具栏（T-028 工具栏迁移）
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    if (sessionCtlRef) {
      sessionCtlRef.current = {
        toggleViewOnly: onToggleViewOnly,
        copyToRemote: onCopyToRemote,
        copyFromRemote: onCopyFromRemote,
        viewOnly,
      };
    }
    return () => {
      if (sessionCtlRef && sessionCtlRef.current !== null) {
        sessionCtlRef.current = null;
      }
    };
  }, [active, sessionCtlRef, onToggleViewOnly, onCopyToRemote, onCopyFromRemote, viewOnly]);

  // 实时跟踪屏幕 DPI 缩放变化（跨高分屏/普通屏拖动窗口时自动重算物理像素 1:1 映射）
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    let mql: MediaQueryList | null = null;
    const onChange = () => {
      setDpr(window.devicePixelRatio || 1);
      bind();
    };
    const bind = () => {
      mql?.removeEventListener("change", onChange);
      mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      mql.addEventListener("change", onChange);
    };
    bind();
    return () => {
      mql?.removeEventListener("change", onChange);
    };
  }, []);

  // 实时画面增强与色彩设置（跨标签即时同步）
  const [picture, setPicture] = useState<PictureSettings>(() => loadPictureSettings());
  useEffect(() => subscribePictureSettings(setPicture), []);

  // ---- 渲染 ----

  const isDesktopWin = (() => {
    try {
      const n = BigInt(windowId);
      return n >= 0xffff000000000000n && n < 0xffff000000000040n;
    } catch {
      return false;
    }
  })();
  // 单窗口按 1x 逻辑像素渲染，完整桌面按设备 DPR 渲染，避免 Retina Mac 控 Windows 单窗口时画面尺寸异常过大或过小
  const effDpr = isDesktopWin ? effectiveDpr(dpr, snapshot.zoom) : 1 / (snapshot.zoom > 0 ? snapshot.zoom : 1);
  const cssW = rootStats !== null && rootStats.width > 0 ? rootStats.width / effDpr : 0;
  const cssH = rootStats !== null && rootStats.height > 0 ? rootStats.height / effDpr : 0;
  // 无论完整桌面还是单窗口模式，「适应(FIT)」与「等比(SCALE)」均按容器可视宽高做等比缩放；
  // 单窗口在 FIT 模式下上限锁定为 1.0，防止小窗口（如资源管理器）被强行拉伸放大导致字体发虚。
  const scaled = snapshot.fit === "SCALE" || snapshot.fit === "FIT";
  const rawFitScale =
    scaled && cssW > 0 && cssH > 0 && containerSize.w > 0 && containerSize.h > 0
      ? Math.max(0.05, Math.min(containerSize.w / cssW, containerSize.h / cssH))
      : 1;
  const fitScale = !isDesktopWin && snapshot.fit === "FIT" ? Math.min(1, rawFitScale) : rawFitScale;
  const scale = scaled ? fitScale * (snapshot.fit === "SCALE" ? snapshot.zoom : 1) : 1;
  // 仅当最终物理像素缩放比为整数倍（≥1）时开启 pixelated；
  // Windows 125%/150% 分数 DPI 下保持平滑滤波，避免文字笔画破碎锯齿。
  const physScale = (scaled ? scale : 1) * (dpr / effDpr);
  const pixelated =
    physScale >= 1 && Math.abs(physScale - Math.round(physScale)) < 1e-3;
  const sharpenFilterId = `rd-sharpen-${windowId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const canvasFilter = buildCanvasFilter(picture, sharpenFilterId);
  // 物理像素对齐：消除 125%/150% DPI 与非整数 SCALE 缩放导致的 0.5px 亚像素整体发虚
  const snapPx = (v: number) => Math.round(v * dpr) / dpr;
  // 外层 .group 布局盒精确等于缩放后可视尺寸（杜绝 CSS transform 不收缩布局盒导致的居中偏置、多余滚动条与坐标偏差）
  const wrapStyle: CSSProperties = {
    width: cssW > 0 ? `${snapPx(scaled ? cssW * scale : cssW)}px` : undefined,
    height: cssH > 0 ? `${snapPx(scaled ? cssH * scale : cssH)}px` : undefined,
    overflow: scaled && cssW > 0 ? "hidden" : undefined,
  };
  const scaleInnerStyle: CSSProperties | undefined = scaled
    ? {
        width: cssW > 0 ? `${cssW}px` : undefined,
        height: cssH > 0 ? `${cssH}px` : undefined,
        transform: `scale(${scale})`,
        transformOrigin: "top left",
        position: "relative",
      }
    : undefined;

  // Phase 1 黑屏自愈看门狗：会话已 open 但超过 900ms 仍未解出首帧时，主动请求 Agent 立即补发 IDR
  const onNeedKeyframe = useCallback(() => {
    void requestKeyframe(deviceIdRef.current, windowId).catch(() => undefined);
  }, [windowId]);

  // FreeRDP 风格帧级反压与 QoE 上报：驱动 Agent 真实未确认帧门控
  const onFrameAck = useCallback(
    (ack: { lastRenderedSeq: number; decodeQueue: number; decodeMs: number; renderMs: number }) => {
      void reportFrameAck(
        deviceIdRef.current,
        windowId,
        ack.lastRenderedSeq,
        ack.decodeQueue,
        ack.decodeMs,
        ack.renderMs,
      ).catch(() => undefined);
    },
    [windowId],
  );

  useEffect(() => {
    if (phase !== "open" || rootStats !== null) {
      return undefined;
    }
    let attempts = 0;
    const kick = () => {
      attempts += 1;
      void requestKeyframe(deviceIdRef.current, windowId).catch(() => undefined);
    };
    const first = window.setTimeout(kick, 900);
    const iv = window.setInterval(() => {
      if (attempts >= 6) {
        window.clearInterval(iv);
        return;
      }
      kick();
    }, 1400);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(iv);
    };
  }, [phase, rootStats, windowId, epoch]);

  // 按 ack.codec 选定解码 codec string（ack 前为 420 默认；444 协商命中时
  // ack 到达后变化，触发 WindowSurface 按正确 profile 重建解码器）
  const decoderCodec = codecStringFor(snapshot.ack?.codec);

  const rootSurface = (
    <WindowSurface
      winId={windowId}
      register={register}
      onStats={onSurfaceStats}
      effDpr={effDpr}
      pixelated={pixelated}
      style={{ left: 0, top: 0 }}
      codec={decoderCodec}
      videoFilter={canvasFilter}
      onNeedKeyframe={onNeedKeyframe}
      onFrameAck={onFrameAck}
      sessionEpoch={epoch}
    />
  );

  const overlay =
    phase === "open" ? null : (
      <div className={styles.overlay}>
        <p className={styles.overlayText}>
          {phase === "connecting"
            ? "正在打开会话…"
            : phase === "reconnecting"
              ? reconnectAttempt > 0
                ? `已断开 · 第 ${reconnectAttempt} 次重试未成功，${Math.max(
                    1,
                    Math.round(
                      Math.min(RECONNECT_BACKOFF_MS * (reconnectAttempt + 1), RECONNECT_BACKOFF_MAX_MS) / 1000,
                    ),
                  )} 秒后再试。请确认对方电脑已开机、rd-agent 正在运行`
                : "已断开，正在重连…"
              : (error ?? "会话失败")}
        </p>
        <div className={styles.overlayActions}>
          {(phase === "reconnecting" || phase === "failed") && (
            <button
              type="button"
              className={styles.retryBtn}
              onClick={() => {
                setError(null);
                setPhase("reconnecting");
              }}
            >
              立即重试
            </button>
          )}
          {phase === "failed" && (
            <button
              type="button"
              className={styles.retryGhostBtn}
              onClick={goWindowsList}
            >
              去设备页检查
            </button>
          )}
        </div>
        {phase === "failed" && error !== null && (
          <p className={styles.overlayError}>{error}</p>
        )}
      </div>
    );

  // 操控日志（HUD 同源数据的一行文本,供「复制」按钮与排障回填）
  const hostVer = hostVersion || getHostVersion(deviceId);
  /** 码率人话化：≥1000kbps 转 Mbps 显示。 */
  const bitrateText =
    snapshot.stats === null
      ? "-"
      : snapshot.stats.kbps >= 1000
        ? `${(snapshot.stats.kbps / 1000).toFixed(1)} Mbps`
        : `${snapshot.stats.kbps} kbps`;
  const resText =
    rootStats !== null && rootStats.width > 0
      ? `${rootStats.width}×${rootStats.height}`
      : "-";
  const fitLabel =
    snapshot.fit === "FIT" ? "适应" : snapshot.fit === "SCALE" ? "等比" : "原始";
  const actualCodec = rootStats?.codec ?? snapshot.ack?.codec;
  const codecLabel =
    actualCodec === "H264_444"
      ? "H.264 4:4:4"
      : actualCodec === "HEVC_444"
        ? "HEVC"
        : actualCodec === "AV1"
          ? "AV1"
          : "H.264";
  const colorLabel = rootStats?.colorSpace ?? "BT.709";
  const hudText = [
    `帧率 ${rootStats !== null ? rootStats.fps : "-"}`,
    `解码 ${rootStats !== null ? `${rootStats.decodeMs.toFixed(1)} ms` : "-"}`,
    `分辨率 ${resText}`,
    `编码 ${codecLabel}`,
    `色彩 ${colorLabel}`,
    `延迟 ${snapshot.stats !== null ? `${snapshot.stats.rttMs} ms` : "-"}`,
    `码率 ${bitrateText}`,
    `显示 ${fitLabel}×${Math.round(snapshot.zoom * 100)}%`,
    `被控端 v${hostVer ?? "?"}`,
  ].join(" · ");

  const hudEntries: Record<HudFieldKey, { label: string; value: string; title: string }> = {
    fps: {
      label: "帧率",
      value: rootStats !== null ? `${rootStats.fps} fps` : "-",
      title: "远程画面帧率",
    },
    decode: {
      label: "解码",
      value: rootStats !== null ? `${rootStats.decodeMs.toFixed(1)} ms` : "-",
      title: "本地解码耗时",
    },
    resolution: {
      label: "分辨率",
      value: resText,
      title: "远程画面原始分辨率",
    },
    codec: {
      label: "编码",
      value: `${codecLabel} · ${colorLabel}`,
      title: "当前视频编解码与色度采样",
    },
    rtt: {
      label: "延迟",
      value: snapshot.stats !== null ? `${snapshot.stats.rttMs} ms` : "-",
      title: "网络往返延迟",
    },
    bitrate: {
      label: "码率",
      value: bitrateText,
      title: "视频码率",
    },
    display: {
      label: "显示",
      value: `${fitLabel} ×${Math.round(snapshot.zoom * 100)}%`,
      title: "显示模式与缩放",
    },
    version: {
      label: "被控端",
      value: `v${hostVer ?? "?"}`,
      title: "被控端 rd-agent 版本",
    },
  };

  const hud =
    showHud === false ? null : (
      <div className={styles.hud}>
        {hudConfig.fields.map((key) => {
          const item = hudEntries[key];
          if (!item) return null;
          return (
            <span key={key} className={styles.hudItem} title={item.title}>
              {hudConfig.showKeys ? `${item.label} ${item.value}` : item.value}
            </span>
          );
        })}
        <div className={styles.hudActions}>
          <label className={styles.hudItem} title="macOS：Cmd 组合键映射为远端 Ctrl">
            <input
              type="checkbox"
              checked={cmdToCtrl}
              onChange={(e) => {
                const v = e.currentTarget.checked;
                saveCmdToCtrl(v);
                setCmdToCtrl(v);
              }}
            />{" "}
            Cmd→Ctrl
          </label>
          <button
            type="button"
            className={styles.hudCopyBtn}
            title={`复制操控日志：${hudText}`}
            onClick={() => {
              void navigator.clipboard
                .writeText(hudText)
                .then(() => setCopiedFlash(true))
                .then(() => {
                  window.setTimeout(() => setCopiedFlash(false), 1500);
                })
                .catch(() => undefined);
            }}
          >
            {copiedFlash ? "已复制" : "复制"}
          </button>
        </div>
      </div>
    );

  const children = snapshot.children.map((child) => {
    const off = childOffset(child);
    return (
      <WindowSurface
        key={child.id}
        winId={child.id}
        register={register}
        onStats={onSurfaceStats}
        effDpr={effDpr}
        pixelated={pixelated}
        style={{
          left: `${off.x / effDpr}px`,
          top: `${off.y / effDpr}px`,
        }}
        codec={decoderCodec}
        videoFilter={canvasFilter}
        sessionEpoch={epoch}
      />
    );
  });

  return (
    <div
      className={`${styles.stage} ${viewOnly ? styles.stageViewOnly : ""}`}
      ref={containerRef}
      style={hostBusy ? { cursor: "not-allowed" } : undefined}
    >
      {brandFlash && (
        <div className={styles.brandFlash} aria-hidden="true">
          {deviceName}
        </div>
      )}
      {banner !== null && (
        <div className={styles.banner} aria-live="polite">{banner}</div>
      )}
      {reconnectedFlash && (
        <div className={styles.reconnectedFlash} aria-live="polite">已重新连接，画面恢复中</div>
      )}
      {viewOnly && (
        <div className={styles.viewOnlyBar} aria-live="polite">
          只看模式：键鼠不会发送到远端（含锁屏/安全键/常用语），画面可正常观看。点工具栏「只看」恢复控制。
        </div>
      )}
      {hostBusyHint && (
        <div className={styles.hostBusyBar} aria-live="polite">对方正在使用电脑，你的输入已暂停（对方停手后自动恢复）</div>
      )}
      <div className={scaled ? styles.stageCenter : styles.stageTopLeft}>
        {picture.sharpness > 0 && (
          <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
            <defs>
              <filter id={sharpenFilterId} colorInterpolationFilters="sRGB">
                <feConvolveMatrix
                  order="3"
                  kernelMatrix={buildSharpenKernel(picture.sharpness)}
                  preserveAlpha="true"
                />
              </filter>
            </defs>
          </svg>
        )}
        <div
          className={styles.group}
          style={wrapStyle}
          ref={groupRef}
          role="application"
          aria-label="远程画面（键盘鼠标将发送到远端窗口）"
          onPointerMove={onPointerMove}
          onPointerDown={onPointerDown}
          onPointerUp={releaseButton}
          onPointerCancel={releaseButton}
          onLostPointerCapture={onLostPointerCapture}
          onContextMenu={(e) => {
            e.preventDefault();
          }}
        >
          {scaleInnerStyle !== undefined ? (
            <div style={scaleInnerStyle}>
              {rootSurface}
              {children}
            </div>
          ) : (
            <>
              {rootSurface}
              {children}
            </>
          )}
          <textarea
            ref={textareaRef}
            style={CAPTURE_STYLE}
            tabIndex={-1}
            aria-label="远程画面键盘输入区"
            spellCheck={false}
            autoComplete="off"
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
            onCompositionStart={onCompositionStart}
            onCompositionEnd={onCompositionEnd}
            onBlur={onCaptureBlur}
          />
        </div>
      </div>
      {overlay}
      {rootStats === null && <WaitingPlaceholder phase={phase} />}
      {hud}
    </div>
  );
}
