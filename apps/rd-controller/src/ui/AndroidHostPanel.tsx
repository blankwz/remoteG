import { useCallback, useEffect, useState } from "react";
import {
  isAndroidClient,
  runAndroidHostAction,
  type AndroidHostMode,
  type AndroidHostStatusDto,
} from "../api/androidHost";

interface Props {
  forceVisible?: boolean;
  sectionClassName?: string;
  rowClassName?: string;
  labelClassName?: string;
  hintClassName?: string;
  btnClassName?: string;
  inputClassName?: string;
  selectClassName?: string;
}

/**
 * Android 被控端无线 ADB / 增强引擎设置区块（仅在 Android 客户端显示，桌面与 iOS 完全隐藏）。
 */
export function AndroidHostPanel({
  forceVisible = false,
  sectionClassName,
  rowClassName,
  labelClassName,
  hintClassName,
  btnClassName,
  inputClassName,
  selectClassName,
}: Props) {
  const visible = forceVisible || isAndroidClient();
  const [status, setStatus] = useState<AndroidHostStatusDto | null>(null);
  const [pairingCode, setPairingCode] = useState("");
  const [busy, setBusy] = useState(false);

  const invokeAction = useCallback(
    async (
      action:
        | "getStatus"
        | "setHostMode"
        | "startWirelessDiscovery"
        | "stopWirelessDiscovery"
        | "submitPairingCode"
        | "tryRootActivate"
        | "stopHostService",
      value?: string,
    ) => {
      setBusy(true);
      try {
        const next = await runAndroidHostAction(action, value);
        setStatus(next);
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!visible) return;
    void invokeAction("getStatus");
  }, [visible, invokeAction]);

  if (!visible) return null;

  const badgeText = status?.isActive
    ? status.privilegeBadge === "root"
      ? "Root 特权激活"
      : "无线 ADB 已激活"
    : status?.isListeningMdns
      ? "正在扫描无线调试端口…"
      : "未激活（基础屏幕共享可用）";

  return (
    <>
      <li className={sectionClassName}>📱 Android 被控端引擎</li>
      <li className={rowClassName}>
        <span className={labelClassName}>
          <b>被控工作模式</b>
          <span className={hintClassName}>
            基础模式免权限通过系统屏幕录制共享；增强模式经无线 ADB / Root 解锁虚拟屏与熄屏控制。状态：{badgeText}
          </span>
        </span>
        <select
          className={selectClassName}
          aria-label="Android 被控工作模式"
          value={status?.hostMode ?? "basic"}
          disabled={busy}
          onChange={(e) =>
            void invokeAction("setHostMode", e.currentTarget.value as AndroidHostMode)
          }
        >
          <option value="basic">基础模式（MediaProjection）</option>
          <option value="enhanced">增强模式（无线 ADB / Root）</option>
        </select>
      </li>
      <li className={rowClassName}>
        <span className={labelClassName}>
          <b>免电脑无线 ADB 自激活</b>
          <span className={hintClassName}>
            {status?.lastError
              ? `错误：${status.lastError}`
              : status?.statusMessage || "在开发者选项打开「无线调试 → 使用配对码配对」后输入 6 位配对码"}
          </span>
        </span>
        <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className={btnClassName}
            disabled={busy}
            onClick={() =>
              void invokeAction(
                status?.isListeningMdns ? "stopWirelessDiscovery" : "startWirelessDiscovery",
              )
            }
          >
            {status?.isListeningMdns ? "停止 mDNS 扫描" : "扫描无线调试"}
          </button>
          <input
            type="text"
            className={inputClassName}
            style={{ width: 110 }}
            maxLength={6}
            placeholder="6 位配对码"
            aria-label="无线 ADB 6 位配对码"
            value={pairingCode}
            onChange={(e) => setPairingCode(e.currentTarget.value.replace(/\D/g, "").slice(0, 6))}
          />
          <button
            type="button"
            className={btnClassName}
            disabled={busy || pairingCode.length !== 6}
            onClick={() => void invokeAction("submitPairingCode", pairingCode)}
          >
            提交配对码
          </button>
          {status?.hasRootCandidate && (
            <button
              type="button"
              className={btnClassName}
              disabled={busy}
              onClick={() => void invokeAction("tryRootActivate")}
            >
              Root 一键激活
            </button>
          )}
          <button
            type="button"
            className={btnClassName}
            disabled={busy}
            onClick={() => void invokeAction("stopHostService")}
          >
            停止共享服务
          </button>
        </span>
      </li>
    </>
  );
}
