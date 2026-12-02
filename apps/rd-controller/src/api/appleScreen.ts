/**
 * Apple 原生屏幕共享（RFB 3.889 / VNC）新方案前端 API 封装。
 *
 * 所有调用统一经 `bridge.call` 收口，与自研 QUIC 4K@144Hz 方案并存。
 */
import { call } from "./bridge";
import type { AppleScreenProbeDto } from "./lab";

export type { AppleScreenProbeDto };

export interface AppleScreenSessionDto {
  sessionId: string;
  resolvedAddr: string;
  desktopName: string;
  width: number;
  height: number;
  negotiatedVersion: string;
  securityUsed: string;
  isApple3889: boolean;
}

export interface AppleScreenFrameDto {
  width: number;
  height: number;
  rectsApplied: number;
  remoteClipboard: string | null;
  rgba: number[];
}

export function probeAppleScreen(
  addr: string,
  timeoutMs = 3000,
): Promise<AppleScreenProbeDto> {
  return call("probe_apple_screen", { addr, timeoutMs });
}

export function appleScreenConnect(params: {
  addr: string;
  username?: string;
  password?: string;
  timeoutMs?: number;
}): Promise<AppleScreenSessionDto> {
  return call("apple_screen_connect", {
    addr: params.addr,
    username: params.username?.trim() || null,
    password: params.password ?? null,
    timeoutMs: params.timeoutMs ?? 5000,
  });
}

export function appleScreenPollFrame(
  sessionId: string,
  incremental: boolean,
): Promise<AppleScreenFrameDto> {
  return call("apple_screen_poll_frame", { sessionId, incremental });
}

export function appleScreenPointer(
  sessionId: string,
  buttonMask: number,
  x: number,
  y: number,
): Promise<void> {
  return call("apple_screen_pointer", { sessionId, buttonMask, x, y });
}

export function appleScreenKey(
  sessionId: string,
  down: boolean,
  keysym: number,
): Promise<void> {
  return call("apple_screen_key", { sessionId, down, keysym });
}

export function appleScreenClipboard(
  sessionId: string,
  text: string,
): Promise<void> {
  return call("apple_screen_clipboard", { sessionId, text });
}

export function appleScreenDisconnect(sessionId: string): Promise<void> {
  return call("apple_screen_disconnect", { sessionId });
}

/** 将 DOM KeyboardEvent.key 映射为常用 X11 keysym（RFB KeyEvent 约定）。 */
export function domKeyToX11Keysym(key: string): number | null {
  const special: Record<string, number> = {
    Backspace: 0xff08,
    Tab: 0xff09,
    Enter: 0xff0d,
    Escape: 0xff1b,
    Delete: 0xffff,
    Home: 0xff50,
    ArrowLeft: 0xff51,
    ArrowUp: 0xff52,
    ArrowRight: 0xff53,
    ArrowDown: 0xff54,
    PageUp: 0xff55,
    PageDown: 0xff56,
    End: 0xff57,
    Shift: 0xffe1,
    Control: 0xffe3,
    Meta: 0xffe7,
    Alt: 0xffe9,
  };
  if (special[key] !== undefined) {
    return special[key];
  }
  if (key.length === 1) {
    const code = key.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      return code;
    }
    // Unicode keysym: 0x01000000 | codepoint
    return 0x0100_0000 | code;
  }
  return null;
}
