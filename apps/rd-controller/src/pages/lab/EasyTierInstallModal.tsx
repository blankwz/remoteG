import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { isTauriRuntime } from "../../api/bridge";
import {
  easytierAutoInstall,
  easytierBindLocalPath,
  type EasyTierAutoInstallDto,
} from "../../api/devices";
import styles from "./EasyTierInstallModal.module.css";

interface EasyTierInstallModalProps {
  open: boolean;
  defaultInstallDir: string;
  currentBinaryPath: string;
  onClose: () => void;
  onSuccess: (res: EasyTierAutoInstallDto) => void;
  onCopyText: (text: string) => Promise<void>;
  onToast: (msg: string) => void;
}

const OFFICIAL_RELEASE_URL = "https://github.com/EasyTier/EasyTier/releases";

export function EasyTierInstallModal({
  open,
  defaultInstallDir,
  currentBinaryPath,
  onClose,
  onSuccess,
  onCopyText,
  onToast,
}: EasyTierInstallModalProps) {
  const [installDir, setInstallDir] = useState(defaultInstallDir);
  const [manualPath, setManualPath] = useState(currentBinaryPath);
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const logBoxRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (open) {
      if (!installDir && defaultInstallDir) setInstallDir(defaultInstallDir);
      if (!manualPath && currentBinaryPath) setManualPath(currentBinaryPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultInstallDir, currentBinaryPath]);

  // 实时监听后端推送的安装进度日志
  useEffect(() => {
    if (!open || !isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listen<string>("easytier-install-log", (ev) => {
      if (!active) return;
      const line = String(ev.payload ?? "");
      if (line) {
        setLogs((prev) => [...prev, line]);
      }
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [open]);

  // 日志自动滚动到底部
  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs]);

  if (!open) return null;

  const pickInstallDir = async () => {
    if (!isTauriRuntime()) return;
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: "选择 EasyTier 安装目录",
      });
      if (typeof selected === "string" && selected.trim()) {
        setInstallDir(selected);
      }
    } catch (e) {
      onToast(`打开目录选择器失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const pickManualFile = async () => {
    if (!isTauriRuntime()) return;
    try {
      const selected = await openDialog({
        directory: false,
        multiple: false,
        title: "选择 easytier-core.exe 或手动下载的 .zip 压缩包",
        filters: [
          { name: "EasyTier 程序或压缩包", extensions: ["exe", "zip"] },
          { name: "所有文件", extensions: ["*"] },
        ],
      });
      if (typeof selected === "string" && selected.trim()) {
        setManualPath(selected);
      }
    } catch (e) {
      onToast(`打开文件选择器失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const pickManualDir = async () => {
    if (!isTauriRuntime()) return;
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: "选择已解压的 EasyTier 文件夹（内含 easytier-core.exe）",
      });
      if (typeof selected === "string" && selected.trim()) {
        setManualPath(selected);
      }
    } catch (e) {
      onToast(`打开目录选择器失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleAutoInstall = async () => {
    setBusy(true);
    setBanner(null);
    setLogs([`[${new Date().toLocaleTimeString()}] 开始自动下载并安装 EasyTier…`]);
    try {
      const res = await easytierAutoInstall(installDir.trim() || null);
      if (res.logs && res.logs.length > 0 && logs.length <= 1) {
        setLogs(res.logs);
      }
      if (res.ok) {
        setManualPath(res.binaryPath);
        setBanner({ ok: true, text: res.detail });
        onSuccess(res);
      } else {
        setBanner({ ok: false, text: res.detail });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLogs((prev) => [...prev, `✗ 错误：${msg}`]);
      setBanner({ ok: false, text: `自动安装失败：${msg}` });
    } finally {
      setBusy(false);
    }
  };

  const handleBindManual = async () => {
    if (!manualPath.trim()) {
      onToast("请先选择或粘贴 easytier-core.exe、解压目录或 .zip 压缩包路径");
      return;
    }
    setBusy(true);
    setBanner(null);
    setLogs((prev) => [
      ...prev,
      `[${new Date().toLocaleTimeString()}] 开始绑定本地 EasyTier：${manualPath.trim()}`,
    ]);
    try {
      const res = await easytierBindLocalPath(manualPath.trim(), installDir.trim() || null);
      if (res.ok) {
        setManualPath(res.binaryPath);
        setBanner({ ok: true, text: res.detail });
        onSuccess(res);
      } else {
        setBanner({ ok: false, text: res.detail });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLogs((prev) => [...prev, `✗ 绑定失败：${msg}`]);
      setBanner({ ok: false, text: `绑定失败：${msg}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label="EasyTier 下载、安装与路径绑定"
    >
      <div className={styles.modal}>
        <div className={styles.header}>
          <div>
            <h3 className={styles.title}>📦 EasyTier 内核安装与绑定向导</h3>
            <p className={styles.sub}>
              自动安装内置国内加速镜像容错，并全程展示实时日志；也支持手动指定已下载的 zip 或 easytier-core.exe。
            </p>
          </div>
          <button type="button" className={styles.btn} disabled={busy} onClick={onClose}>
            ✕ 关闭
          </button>
        </div>

        <div className={styles.body}>
          {/* 方式一：自动下载并安装 */}
          <div className={styles.section}>
            <h4 className={styles.sectionTitle}>方式 1：自动下载并安装（推荐 · 内置国内加速镜像）</h4>
            <p className={styles.hint}>
              程序会依次尝试国内加速镜像（ghfast.top / gh-proxy.com）与 GitHub 官方源，解压后自动写入
              <code> agent.toml </code>
              完成绑定。你可以修改下方安装目录：
            </p>
            <div className={styles.row}>
              <input
                type="text"
                className={styles.input}
                value={installDir}
                onChange={(e) => setInstallDir(e.currentTarget.value)}
                placeholder="默认：%APPDATA%\rd\tools"
                aria-label="EasyTier 安装目录"
                disabled={busy}
              />
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void pickInstallDir()}>
                📁 选目录
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={busy}
                onClick={() => void handleAutoInstall()}
              >
                {busy ? "⏳ 正在执行…" : "🚀 开始自动下载安装"}
              </button>
            </div>
          </div>

          {/* 方式二：手动指定已有程序或手动下载的 zip */}
          <div className={styles.section}>
            <h4 className={styles.sectionTitle}>方式 2：手动下载 / 绑定已有 EasyTier（断网或镜像失败兜底）</h4>
            <p className={styles.hint}>
              如果你已手动下载官方压缩包（<code>easytier-windows-x86_64-*.zip</code>）或已解压出
              <code> easytier-core.exe</code>，直接选中文件/目录即可自动解压并永久绑定：
            </p>
            <div className={styles.row}>
              <input
                type="text"
                className={styles.input}
                value={manualPath}
                onChange={(e) => setManualPath(e.currentTarget.value)}
                placeholder="输入或选择 easytier-core.exe、解压文件夹或 .zip 压缩包路径"
                aria-label="本地 EasyTier 路径"
                disabled={busy}
              />
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void pickManualFile()}>
                📄 选文件/ZIP
              </button>
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void pickManualDir()}>
                📁 选文件夹
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={busy}
                onClick={() => void handleBindManual()}
              >
                🔗 绑定并生效
              </button>
            </div>
            <div className={styles.row}>
              <span className={styles.hint}>官方发布页：{OFFICIAL_RELEASE_URL}</span>
              <button
                type="button"
                className={styles.btn}
                onClick={() => {
                  void onCopyText(OFFICIAL_RELEASE_URL);
                  onToast("已复制 EasyTier 官方下载地址，可在浏览器打开下载 zip 后回来绑定");
                }}
              >
                📋 复制官方下载链接
              </button>
            </div>
          </div>

          {banner && (
            <div className={banner.ok ? styles.statusOk : styles.statusErr}>{banner.text}</div>
          )}

          {/* 实时步骤日志 */}
          <div className={styles.section}>
            <div className={styles.logHead}>
              <h4 className={styles.sectionTitle}>📜 实时执行日志（每一步在做什么）</h4>
              <button
                type="button"
                className={styles.btn}
                disabled={logs.length === 0}
                onClick={() => {
                  void onCopyText(logs.join("\n"));
                  onToast("已复制 EasyTier 安装日志到剪贴板");
                }}
              >
                📋 复制日志
              </button>
            </div>
            <pre ref={logBoxRef} className={styles.logBox}>
              {logs.length > 0
                ? logs.join("\n")
                : `准备就绪。\n- 默认安装目录：${installDir || "(由系统配置目录决定)"}\n- 当前已绑定路径：${currentBinaryPath || "（尚未绑定）"}\n点击上方「开始自动下载安装」或「绑定并生效」即可查看实时过程日志。`}
            </pre>
          </div>
        </div>

        <div className={styles.footer}>
          <button type="button" className={styles.btn} disabled={busy} onClick={onClose}>
            完成并关闭
          </button>
        </div>
      </div>
    </div>
  );
}
