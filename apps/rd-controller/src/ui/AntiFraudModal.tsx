import { useEffect, useState } from "react";
import styles from "./AntiFraudModal.module.css";

const ANTI_FRAUD_ACK_KEY = "rd.antiFraudAck";

export function isAntiFraudAcked(): boolean {
  try {
    return window.localStorage.getItem(ANTI_FRAUD_ACK_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveAntiFraudAck(acked: boolean): void {
  try {
    window.localStorage.setItem(ANTI_FRAUD_ACK_KEY, acked ? "1" : "0");
  } catch {
    // 忽略受限存储环境
  }
}

interface Props {
  open: boolean;
  countdownSecs?: number;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * 首次开启被控或生成配对码前的反诈安全提示弹窗（借鉴 OpenUU AntiFraudWarningDialog）。
 */
export function AntiFraudModal({
  open,
  countdownSecs = 3,
  onCancel,
  onConfirm,
}: Props) {
  const [remain, setRemain] = useState(countdownSecs);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    setRemain(countdownSecs);
    setDontShowAgain(false);
    if (countdownSecs <= 0) return undefined;
    const iv = window.setInterval(() => {
      setRemain((prev) => {
        if (prev <= 1) {
          window.clearInterval(iv);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(iv);
  }, [open, countdownSecs]);

  if (!open) return null;

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-labelledby="anti-fraud-title">
      <div className={styles.dialog}>
        <header className={styles.header}>
          <span className={styles.badge} aria-hidden="true">!</span>
          <div>
            <h2 id="anti-fraud-title" className={styles.title}>防范远程控制诈骗安全提醒</h2>
            <p className={styles.subtitle}>请核实控制方身份，切勿向陌生人提供设备码与配对码</p>
          </div>
        </header>
        <div className={styles.body}>
          <ul className={styles.list}>
            <li>任何自称客服、公检法、贷款注销或兼职刷单要求「开启屏幕共享/远程控制」均为高危诈骗。</li>
            <li>连接建立后对方将拥有本机键鼠与文件访问权限；如遇可疑操作请立即点击「切断」或按断开快捷键。</li>
          </ul>
          <label className={styles.ackRow}>
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.currentTarget.checked)}
            />
            我已确认对方身份并知晓风险，下次不再提示
          </label>
        </div>
        <footer className={styles.footer}>
          <button type="button" className={styles.cancelBtn} onClick={onCancel}>
            暂不开启
          </button>
          <button
            type="button"
            className={styles.confirmBtn}
            disabled={remain > 0}
            onClick={() => {
              if (dontShowAgain) {
                saveAntiFraudAck(true);
              }
              onConfirm();
            }}
          >
            {remain > 0 ? `请阅读风险提示（${remain}s）` : "确认生成配对码"}
          </button>
        </footer>
      </div>
    </div>
  );
}
