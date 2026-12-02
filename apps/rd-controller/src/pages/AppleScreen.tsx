/**
 * Apple 原生屏幕共享（RFB 3.889 / VNC）直连视图（借鉴 OpenScreens）。
 *
 * 与自研 QUIC 4K@144Hz 方案并存：被控 Mac 无需安装 rd-agent，
 * 只需开启「系统设置 → 通用 → 共享 → 屏幕共享」即可探测与直连控制。
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import {
  appleScreenConnect,
  appleScreenDisconnect,
  appleScreenKey,
  appleScreenPointer,
  appleScreenPollFrame,
  domKeyToX11Keysym,
  probeAppleScreen,
  type AppleScreenProbeDto,
  type AppleScreenSessionDto,
} from "../api/appleScreen";
import styles from "./AppleScreen.module.css";

function readInitialHost(): string {
  try {
    const hash = window.location.hash;
    const qIdx = hash.indexOf("?");
    if (qIdx >= 0) {
      const params = new URLSearchParams(hash.slice(qIdx + 1));
      return params.get("host")?.trim() ?? "";
    }
  } catch {
    // ignore
  }
  return "";
}

export function AppleScreen() {
  const [host, setHost] = useState<string>(readInitialHost);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<AppleScreenProbeDto | null>(null);
  const [session, setSession] = useState<AppleScreenSessionDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frameCount, setFrameCount] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeSessionRef = useRef<string | null>(null);
  const buttonMaskRef = useRef<number>(0);

  const stopSession = useCallback(async () => {
    const sid = activeSessionRef.current;
    activeSessionRef.current = null;
    setSession(null);
    if (sid) {
      await appleScreenDisconnect(sid).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    return () => {
      const sid = activeSessionRef.current;
      activeSessionRef.current = null;
      if (sid) {
        void appleScreenDisconnect(sid).catch(() => undefined);
      }
    };
  }, []);

  // 会话活跃时持续拉取 RFB 增量帧并绘制到 Canvas
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    let incremental = false;
    const loop = async () => {
      while (!cancelled && activeSessionRef.current === session.sessionId) {
        try {
          const frame = await appleScreenPollFrame(session.sessionId, incremental);
          incremental = true;
          if (cancelled) break;
          const canvas = canvasRef.current;
          if (canvas && frame.width > 0 && frame.height > 0) {
            if (canvas.width !== frame.width || canvas.height !== frame.height) {
              canvas.width = frame.width;
              canvas.height = frame.height;
            }
            const ctx = canvas.getContext("2d");
            if (ctx && frame.rgba.length >= frame.width * frame.height * 4) {
              const img = new ImageData(
                new Uint8ClampedArray(frame.rgba),
                frame.width,
                frame.height,
              );
              ctx.putImageData(img, 0, 0);
            }
          }
          setFrameCount((c) => c + 1);
        } catch (e) {
          if (!cancelled) {
            setError(e instanceof Error ? e.message : String(e));
            await stopSession();
          }
          break;
        }
      }
    };
    void loop();
    return () => {
      cancelled = true;
    };
  }, [session, stopSession]);

  const onProbe = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await probeAppleScreen(host);
      setProbe(res);
    } catch (e) {
      setProbe(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onConnect = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await stopSession();
      const s = await appleScreenConnect({
        addr: host,
        password: password || undefined,
      });
      activeSessionRef.current = s.sessionId;
      setFrameCount(0);
      setSession(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const mapCoords = (e: MouseEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas || !session) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(session.width - 1, Math.round(((e.clientX - rect.left) / rect.width) * session.width)));
    const y = Math.max(0, Math.min(session.height - 1, Math.round(((e.clientY - rect.top) / rect.height) * session.height)));
    return { x, y };
  };

  const onCanvasMouse = (e: MouseEvent<HTMLCanvasElement>, kind: "move" | "down" | "up") => {
    if (!session) return;
    const pt = mapCoords(e);
    if (!pt) return;
    const bit = e.button === 0 ? 1 : e.button === 1 ? 2 : e.button === 2 ? 4 : 0;
    if (kind === "down") {
      buttonMaskRef.current |= bit;
      canvasRef.current?.focus();
    } else if (kind === "up") {
      buttonMaskRef.current &= ~bit;
    }
    void appleScreenPointer(session.sessionId, buttonMaskRef.current, pt.x, pt.y).catch(
      () => undefined,
    );
  };

  const onCanvasKey = (e: KeyboardEvent<HTMLCanvasElement>, down: boolean) => {
    if (!session) return;
    const keysym = domKeyToX11Keysym(e.key);
    if (keysym === null) return;
    e.preventDefault();
    void appleScreenKey(session.sessionId, down, keysym).catch(() => undefined);
  };

  return (
    <main className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Apple 原生屏幕共享（RFB 3.889）</h1>
          <p className={styles.subtitle}>
            免装 rd-agent 直连开启「屏幕共享」的 Mac 或兼容 VNC 主机（默认端口 5900），与自研 QUIC 4K@144Hz 方案并存
          </p>
        </div>
        {session && (
          <button type="button" className={styles.btnDanger} onClick={() => void stopSession()}>
            断开连接（{session.desktopName} · {frameCount} 帧）
          </button>
        )}
      </div>

      <form className={styles.formBar} onSubmit={(e) => void onConnect(e)}>
        <input
          type="text"
          className={styles.input}
          value={host}
          onChange={(e) => setHost(e.currentTarget.value)}
          placeholder="目标 Mac 地址（如 192.168.1.20，免填默认 5900）"
          aria-label="目标 Mac 地址"
          spellCheck={false}
        />
        <input
          type="password"
          className={styles.input}
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          placeholder="VNC / 屏幕共享密码（如已设置）"
          aria-label="屏幕共享密码"
        />
        <button
          type="button"
          className={styles.btn}
          disabled={busy || host.trim().length === 0}
          onClick={() => void onProbe()}
        >
          探测能力
        </button>
        <button
          type="submit"
          className={styles.btnPrimary}
          disabled={busy || host.trim().length === 0}
        >
          {session ? "重新连接" : "连接远程桌面"}
        </button>
      </form>

      {probe && (
        <div className={styles.statusBar} role="status">
          {probe.summary} · 安全方式：{probe.offeredSecurityTypes.join(", ") || "无"}
        </div>
      )}

      {error && (
        <div className={styles.errorBar} role="alert">
          {error}
        </div>
      )}

      <div className={styles.stage}>
        {session ? (
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            tabIndex={0}
            aria-label={`Apple 原生远程画面：${session.desktopName}`}
            onMouseMove={(e) => onCanvasMouse(e, "move")}
            onMouseDown={(e) => onCanvasMouse(e, "down")}
            onMouseUp={(e) => onCanvasMouse(e, "up")}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => onCanvasKey(e, true)}
            onKeyUp={(e) => onCanvasKey(e, false)}
          />
        ) : (
          <p className={styles.emptyHint}>
            在被控 Mac 打开「系统设置 → 通用 → 共享 → 屏幕共享」，勾选「VNC 显示程序可以使用密码控制屏幕」并设置密码；
            输入该 Mac 的局域网 IP 后即可一键探测与直连控制。
          </p>
        )}
      </div>
    </main>
  );
}
