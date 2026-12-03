/**
 * iOS / iPadOS 平台探测与原生体感适配工具集（对标 Moonlight-iOS / OpenScreens）。
 *
 * 解决 Tauri 2 Mobile 在 iPhone / iPad 上的四类高频差异：
 * 1. iPadOS 13+ Safari/WKWebView 默认上报桌面级 UA（Macintosh + MacIntel），
 *    需结合 `navigator.maxTouchPoints > 1` 才能准确识别，避免错误触发桌面多窗口或隐藏触控工具；
 * 2. iOS 切后台或锁屏会回收 VideoToolbox 硬件 `VideoDecoder` 会话，回到前台必须自动重建解码器并请求 IDR 关键帧；
 * 3. 会话期间尽量持有 Screen Wake Lock，防止长时间看远程桌面时自动息屏；
 * 4. 轻量触觉反馈与剪贴板/方向状态查询封装，降级静默不抛错。
 */

/** 检测当前是否运行在 iPadOS（含桌面 UA 伪装的 iPad）。 */
export function isIPad(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPad/i.test(ua)) return true;
  // iPadOS 13+ 默认发送 "Macintosh; Intel Mac OS X" + maxTouchPoints >= 2
  if (
    /Macintosh/i.test(ua) &&
    typeof navigator.maxTouchPoints === "number" &&
    navigator.maxTouchPoints > 1
  ) {
    return true;
  }
  return false;
}

/** 检测当前是否运行在 iOS / iPadOS（iPhone / iPad / iPod）。 */
export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return isIPad();
}

/** 检测当前是否运行在移动操作系统（iOS / iPadOS / Android）。 */
export function isMobileOS(): boolean {
  if (typeof navigator === "undefined") return false;
  if (isIOS()) return true;
  return /Android/i.test(navigator.userAgent || "");
}

/** 当前是否处于横屏形态（用于调整灵动岛安全区与悬浮栏排布）。 */
export function isLandscapeViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth > window.innerHeight;
}

/**
 * 轻量触觉反馈：优先调用 Web Vibration API（Android / 支持的 WebView），
 * iOS WKWebView 不支持时静默跳过，绝不抛错。
 */
export function triggerHaptic(kind: "light" | "medium" = "light"): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(kind === "medium" ? 18 : 8);
    }
  } catch {
    // 忽略不支持或权限受限环境
  }
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

/**
 * 尝试在远程会话期间请求屏幕常亮（iOS 16.4+ / Safari / WKWebView 支持 Screen Wake Lock API）。
 * 返回释放函数；切换回前台时自动重新申请，避免息屏断流。
 */
export function acquireScreenWakeLock(): () => void {
  let released = false;
  let sentinel: WakeLockSentinelLike | null = null;

  const requestLock = async () => {
    if (released || typeof navigator === "undefined") return;
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
    }).wakeLock;
    if (!wl || typeof wl.request !== "function") return;
    try {
      sentinel = await wl.request("screen");
    } catch {
      // 低电量模式或后台不可申请时静默忽略
    }
  };

  const onVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      void requestLock();
    }
  };

  void requestLock();
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }

  return () => {
    released = true;
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
    if (sentinel) {
      void sentinel.release().catch(() => undefined);
      sentinel = null;
    }
  };
}

/**
 * 监听应用从后台恢复到前台（iOS 锁屏/切微信返回）。
 * 回调触发时应重建 VideoToolbox WebCodecs 解码器并向远端请求关键帧，防止黑屏卡死。
 */
export function subscribeAppResume(onResume: () => void): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return () => undefined;
  }
  let wasHidden = document.visibilityState === "hidden";
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      wasHidden = true;
    } else if (document.visibilityState === "visible" && wasHidden) {
      wasHidden = false;
      onResume();
    }
  };
  const onPageShow = (ev: PageTransitionEvent) => {
    if (ev.persisted) {
      onResume();
    }
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pageshow", onPageShow);
  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pageshow", onPageShow);
  };
}
