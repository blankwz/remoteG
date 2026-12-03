/**
 * RustDesk 风格光标分离双通道前端引擎：
 * 1) 内容寻址 LRU 缓存：上限 4096 条 / 32MB，防 Chrome 等应用自定义光标句柄泄漏；
 * 2) 300ms 本地移动回声抑制器：本地发过移动后的 300ms 内静默抑制远端 CursorPosition 回弹，
 *    既保持 0ms 本地原生光标手感，又支持只看模式/远端主动 warp 显示真实远端光标。
 */

const MAX_CURSOR_ENTRIES = 4096;
const MAX_CURSOR_BYTES = 32 * 1024 * 1024;
/** 本地鼠标移动后抑制远端 CursorPosition 回声的窗口（ms，对标 RustDesk）。 */
export const CURSOR_ECHO_SUPPRESS_MS = 300;

export interface CachedCursor {
  id: string;
  cssValue: string;
  byteSize: number;
  hotx: number;
  hoty: number;
  width: number;
  height: number;
}

export class CursorCache {
  private readonly map = new Map<string, CachedCursor>();
  private totalBytes = 0;

  /** 将 RGBA 像素数组转换为 CSS `url(data:image/png;base64,...) hotx hoty, default` 并写入 LRU 缓存。 */
  putFromRgba(
    id: string,
    hotx: number,
    hoty: number,
    width: number,
    height: number,
    rgba: number[] | Uint8Array,
  ): CachedCursor | null {
    if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
      return null;
    }
    let dataUrl = "";
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const clamped = new Uint8ClampedArray(width * height * 4);
        clamped.set(rgba.slice(0, clamped.length));
        ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
        dataUrl = canvas.toDataURL("image/png");
      }
    }
    const cssValue = dataUrl
      ? `url("${dataUrl}") ${hotx} ${hoty}, default`
      : "default";
    const entry: CachedCursor = {
      id,
      cssValue,
      byteSize: Math.max(width * height * 4, cssValue.length * 2),
      hotx,
      hoty,
      width,
      height,
    };
    this.put(entry);
    return entry;
  }

  put(entry: CachedCursor): void {
    const existing = this.map.get(entry.id);
    if (existing) {
      this.totalBytes -= existing.byteSize;
      this.map.delete(entry.id);
    }
    this.map.set(entry.id, entry);
    this.totalBytes += entry.byteSize;
    this.evictIfNeeded();
  }

  get(id: string): CachedCursor | undefined {
    const entry = this.map.get(id);
    if (!entry) {
      return undefined;
    }
    // 刷新 LRU 热度
    this.map.delete(id);
    this.map.set(id, entry);
    return entry;
  }

  size(): number {
    return this.map.size;
  }

  bytes(): number {
    return this.totalBytes;
  }

  clear(): void {
    this.map.clear();
    this.totalBytes = 0;
  }

  private evictIfNeeded(): void {
    while (
      this.map.size > MAX_CURSOR_ENTRIES ||
      this.totalBytes > MAX_CURSOR_BYTES
    ) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const oldest = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (oldest) {
        this.totalBytes -= oldest.byteSize;
      }
    }
  }
}

/** 300ms 回声抑制器：本地发过移动后的 300ms 内忽略远端光标位置更新，防止光标回弹拉扯。 */
export class CursorEchoSuppressor {
  private lastLocalMoveMs = 0;

  constructor(private readonly windowMs = CURSOR_ECHO_SUPPRESS_MS) {}

  noteLocalMove(nowMs = performance.now()): void {
    this.lastLocalMoveMs = nowMs;
  }

  shouldApplyRemotePosition(nowMs = performance.now()): boolean {
    return nowMs - this.lastLocalMoveMs >= this.windowMs;
  }
}
