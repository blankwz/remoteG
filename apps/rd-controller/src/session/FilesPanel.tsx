/**
 * 文件传输面板（T-031）：会话内浮层。
 *
 * 两个动作：发送（本机文件 → 被控端 Downloads\rd接收）与取回（远端路径
 * → 本机下载目录，重名自动 " (n)" 去重）。远端浏览从主目录起步，点目录
 * 进入；点文件先弹「确认取回到 <目录>」（P0-1：曾直接落盘无确认），可改
 * 目录（Tauri 目录选择对话框），选择记忆到 localStorage；进度条目随传输
 * 完成保留（done/error 定格），取回完成条目提供「打开文件夹」（Tauri
 * opener reveal 定位落盘文件；浏览器 demo 环境为禁用态）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { open as tauriOpen } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { downloadDir } from "@tauri-apps/api/path";
import {
  fileCancel,
  fileList,
  filePull,
  fileSend,
  listRemoteDrives,
  type FileEntryDto,
  type XferProgress,
} from "../api/files";
import { useDismiss } from "../ui/useDismiss";
import { IconArrowLeft, IconClose, IconRefresh } from "../ui/Icon";
import styles from "./FilesPanel.module.css";
import { isTauriRuntime } from "../api/bridge";

/** 字节数 → 人话大小。 */
function fmtSize(n: number): string {
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

interface Props {
  deviceId: string;
  onClose: () => void;
}

/** 取回落盘目录的记忆键（localStorage）。 */
const PULL_DIR_KEY = "rd.pullDir";

/** 「确认取回」待确认条目（点文件后先确认落盘位置，不再直接传输）。 */
interface PendingPull {
  /** 文件名（展示用）。 */
  name: string;
  /** 远端完整路径（取回用）。 */
  full: string;
}

/** 单条传输进度行。 */
interface TransferRow {
  xferId: number;
  name: string;
  bytes: number;
  total: number;
  phase: string;
  message: string | null;
  /** 方向（首条进度时定格）：send=发送到远端，pull=取回到本机。 */
  direction: "send" | "pull";
  /** 本机落盘完整路径（仅 pull 行有；「打开文件夹」定位用）。 */
  localPath: string | null;
}

interface StagedFile {
  path: string;
  name: string;
}

interface HistoryLogItem {
  id: string;
  time: string;
  direction: "send" | "pull";
  name: string;
  bytes: number;
  ok: boolean;
  detail: string;
}

const HISTORY_KEY_PREFIX = "rd.fileXferHistory.";

function loadHistory(deviceId: string): HistoryLogItem[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY_PREFIX + deviceId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 50) : [];
  } catch {
    return [];
  }
}

function saveHistory(deviceId: string, items: HistoryLogItem[]): void {
  try {
    window.localStorage.setItem(HISTORY_KEY_PREFIX + deviceId, JSON.stringify(items.slice(0, 50)));
  } catch {
    // ignore
  }
}

export function FilesPanel(props: Props) {
  const deviceId = props.deviceId;
  const onClose = props.onClose;
  const [entries, setEntries] = useState<FileEntryDto[] | null>(null);
  const [path, setPath] = useState("");
  const [inputValue, setInputValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [sendingStaged, setSendingStaged] = useState(false);
  const [history, setHistory] = useState<HistoryLogItem[]>(() => loadHistory(deviceId));
  const [showHistory, setShowHistory] = useState(false);
  const [drives, setDrives] = useState<string[]>([]);
  const loggedXferIdsRef = useRef<Set<number>>(new Set());
  const rootRef = useRef<HTMLDivElement | null>(null);
  // 拉取的落盘目录：本机下载目录（Tauri 运行时才有；demo 模式为演示占位）。
  // P0-1：取回前先确认落盘位置，选择记忆到 localStorage
  const [destDir, setDestDir] = useState("demo-downloads");
  /** 待确认取回的文件（null = 无待确认）。 */
  const [pendingPull, setPendingPull] = useState<PendingPull | null>(null);
  /** destDir 的同步镜像：进度回调（useCallback 恒定身份）读最新落盘目录。 */
  const destDirRef = useRef(destDir);
  destDirRef.current = destDir;

  useDismiss(true, rootRef, onClose, { trap: true });

  // 落盘目录回显：优先记忆的选择，无记忆才取本机下载目录（demo 模式占位）
  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(PULL_DIR_KEY);
    } catch {
      // localStorage 不可用仅失去记忆
    }
    if (saved !== null && saved.length > 0) {
      setDestDir(saved);
      return;
    }
    downloadDir()
      .then(setDestDir)
      .catch(() => undefined);
  }, []);

  // 拉取被控端可用盘符列表（Windows: C:\, D:\…）
  useEffect(() => {
    void listRemoteDrives(deviceId).then((list) => {
      if (list.length > 0) setDrives(list);
    });
  }, [deviceId]);

  const browse = useCallback(async (p: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      // path 必须以被控端回传的规范化绝对路径为准（H1）：空请求返回主目录
      // 的绝对路径，用它拼接子路径；用相对名请求会被 Agent 拒绝
      const result = await fileList(deviceId, p);
      setEntries(result.entries);
      setPath(result.path);
      setInputValue(result.path);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [deviceId]);

  // 首次打开列主目录
  useEffect(() => {
    void browse("");
  }, [browse]);

  const applyProgress = useCallback((p: XferProgress): void => {
    setTransfers((prev) => {
      const idx = prev.findIndex((r) => r.xferId === p.xferId);
      const known = idx === -1 ? undefined : prev[idx];
      // 方向与落盘路径只在首条进度时定格（phase=done 无法判方向，沿用首条）
      const direction: TransferRow["direction"] =
        known?.direction ?? (p.phase === "sending" ? "send" : "pull");
      const localPath =
        known?.localPath ??
        (direction === "pull" ? joinPath(destDirRef.current, p.name) : null);
      const row: TransferRow = {
        xferId: p.xferId,
        name: p.name,
        bytes: p.bytes,
        total: p.total,
        phase: p.phase,
        message: p.message,
        direction,
        localPath,
      };
      let next: TransferRow[];
      if (idx === -1) {
        next = prev.concat([row]);
      } else {
        next = prev.slice();
        next[idx] = row;
      }
      // 传输终态（done/error）写入持久化日志（每个 xferId 只记一次）
      if ((p.phase === "done" || p.phase === "error") && !loggedXferIdsRef.current.has(p.xferId)) {
        loggedXferIdsRef.current.add(p.xferId);
        const nowStr = new Date().toLocaleTimeString("zh-CN", { hour12: false });
        const item: HistoryLogItem = {
          id: `${Date.now()}-${p.xferId}`,
          time: nowStr,
          direction,
          name: p.name,
          bytes: p.total || p.bytes,
          ok: p.phase === "done",
          detail:
            p.phase === "done"
              ? direction === "send"
                ? "已发送至远端「下载/rd接收」"
                : `已保存到 ${localPath ?? "本机下载目录"}`
              : p.message || "传输失败",
        };
        setHistory((old) => {
          const updated = [item, ...old].slice(0, 50);
          saveHistory(deviceId, updated);
          return updated;
        });
      }
      // 条目上限（L5）：done/error 定格不自动清理，长会话防无限增长
      return next.length > 30 ? next.slice(next.length - 30) : next;
    });
  }, [deviceId]);

  /** 选择本地文件加入「待传列表」（可视化确认后再点击确定开始传输）。 */
  const onSend = useCallback(async (): Promise<void> => {
    setError(null);
    if (!isTauriRuntime()) {
      setError("演示环境无法打开本地文件选择器，请在桌面客户端内使用。");
      return;
    }
    let picked: string | string[] | null = null;
    try {
      picked = await tauriOpen({ multiple: true, title: "选择要加入待传列表的本地文件" });
    } catch (e) {
      setError(`无法打开本地文件选择器：${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (picked === null) {
      return;
    }
    const paths = Array.isArray(picked) ? picked : [picked];
    if (paths.length === 0) {
      return;
    }
    setStagedFiles((prev) => {
      const seen = new Set(prev.map((x) => x.path));
      const added: StagedFile[] = [];
      for (const p of paths) {
        if (!seen.has(p)) {
          seen.add(p);
          const name = p.replace(/^.*[\\/]/, "") || p;
          added.push({ path: p, name });
        }
      }
      return [...prev, ...added];
    });
  }, []);

  /** 确认传输待传列表中的全部文件。 */
  const onConfirmSendStaged = useCallback(async (): Promise<void> => {
    if (stagedFiles.length === 0 || sendingStaged) return;
    const toSend = stagedFiles.map((f) => f.path);
    setSendingStaged(true);
    setError(null);
    setStagedFiles([]);
    try {
      await fileSend(deviceId, toSend, applyProgress);
    } catch (e) {
      setError(`发送文件失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSendingStaged(false);
    }
  }, [deviceId, stagedFiles, sendingStaged, applyProgress]);

  /** 取回确认：点文件先挂待确认条目（P0-1——曾点击即落盘无确认）。 */
  const onRequestPull = useCallback(
    (entry: FileEntryDto): void => {
      setPendingPull({
        name: entry.name,
        full: path === "" ? entry.name : joinPath(path, entry.name),
      });
    },
    [path],
  );

  /** 更改落盘目录（Tauri 目录选择对话框；demo 模式无对话框，保持现状）。 */
  const onChangeDest = useCallback(async (): Promise<void> => {
    if (!isTauriRuntime()) {
      return;
    }
    try {
      const picked = await tauriOpen({
        directory: true,
        multiple: false,
        title: "选择保存位置",
        defaultPath: destDir,
      });
      if (typeof picked === "string" && picked.length > 0) {
        setDestDir(picked);
      }
    } catch (e) {
      setError(
        `选择目录没有成功：${e instanceof Error ? e.message : String(e)}。可直接确认取回当前显示的目录`,
      );
    }
  }, [destDir]);

  /** 确认取回：记忆本次目录 → 发起传输（进度条与取消钮沿用）。 */
  const onConfirmPull = useCallback(async (): Promise<void> => {
    if (pendingPull === null) {
      return;
    }
    const target = pendingPull;
    setPendingPull(null);
    try {
      window.localStorage.setItem(PULL_DIR_KEY, destDir);
    } catch {
      // localStorage 不可用仅失去记忆，不影响本次传输
    }
    try {
      await filePull(deviceId, target.full, destDir, applyProgress);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [pendingPull, destDir, deviceId, applyProgress]);

  /** 点目录 → 进入；点文件 → 弹取回确认。 */
  const onEntry = useCallback(
    (entry: FileEntryDto): void => {
      if (entry.dir) {
        void browse(joinPath(path, entry.name));
      } else {
        onRequestPull(entry);
      }
    },
    [path, browse, onRequestPull],
  );

  /** 上级目录（盘根特判：`C:\x` 的上级是 `C:\`，不是 `C:`——后者不是绝对路径）。 */
  const goUp = useCallback((): void => {
    if (path === "") {
      return;
    }
    const parts = path.split(/[\\/]/).filter((s) => s.length > 0);
    parts.pop();
    if (parts.length === 0) {
      void browse("");
      return;
    }
    const last = parts[parts.length - 1] ?? "";
    const parent =
      last.length === 2 && last.endsWith(":") ? `${last}\\` : parts.join("\\");
    void browse(parent);
  }, [path, browse]);

  const rowClass = useCallback((t: TransferRow): string => {
    if (t.phase === "done") {
      return `${styles.transferRow} ${styles.transferDone}`;
    }
    if (t.phase === "error") {
      return `${styles.transferRow} ${styles.transferError}`;
    }
    return styles.transferRow;
  }, []);

  /** 取回完成的条目：在文件管理器中定位落盘文件（Tauri opener reveal；
   * 失败如实报错，不打断面板）。 */
  const onOpenFolder = useCallback((t: TransferRow): void => {
    if (t.localPath === null) {
      return;
    }
    revealItemInDir(t.localPath).catch((e: unknown) => {
      setError(
        `打开文件夹没有成功：${e instanceof Error ? e.message : String(e)}`,
      );
    });
  }, []);

  return (
    <div className={styles.overlay} role="presentation">
      <div className={styles.panel} ref={rootRef} role="dialog" aria-label="文件传输">
        <div className={styles.header}>
          <b className={styles.title}>文件传输</b>
          <button
            type="button"
            className={styles.closeBtn}
            title="关闭"
            aria-label="关闭文件传输面板"
            onClick={onClose}
          >
            <IconClose size={14} />
          </button>
        </div>
        <div className={styles.actions} style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            className={styles.actionBtn}
            aria-label="发送文件到远端…"
            onClick={() => void onSend()}
          >
            + 添加待传文件…
          </button>
          <button
            type="button"
            className={styles.miniBtn}
            onClick={() => setShowHistory((v) => !v)}
            title="查看本机持久化的文件传输历史日志"
          >
            {showHistory ? "隐藏日志" : `传输日志 (${history.length})`}
          </button>
        </div>
        {stagedFiles.length > 0 && (
          <div
            style={{
              margin: "6px 12px",
              padding: "8px 10px",
              borderRadius: 8,
              background: "rgba(37, 99, 235, 0.14)",
              border: "1px solid rgba(96, 165, 250, 0.35)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
              <b>待传列表（{stagedFiles.length} 个文件）</b>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className={styles.miniBtn}
                  onClick={() => setStagedFiles([])}
                >
                  清空
                </button>
                <button
                  type="button"
                  className={styles.actionBtn}
                  disabled={sendingStaged}
                  onClick={() => void onConfirmSendStaged()}
                >
                  {sendingStaged ? "传输中…" : `确定开始传输 (${stagedFiles.length})`}
                </button>
              </div>
            </div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: 110, overflowY: "auto", fontSize: 12 }}>
              {stagedFiles.map((f) => (
                <li
                  key={f.path}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "2px 0",
                    gap: 8,
                  }}
                >
                  <span title={f.path} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    📄 {f.name}
                  </span>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    title="移出待传列表"
                    onClick={() => setStagedFiles((prev) => prev.filter((x) => x.path !== f.path))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {showHistory && (
          <div
            style={{
              margin: "6px 12px",
              padding: "10px 12px",
              borderRadius: 8,
              background: "rgba(15, 23, 42, 0.78)",
              border: "1px solid rgba(148, 163, 184, 0.3)",
              flexShrink: 0,
              minHeight: 160,
              maxHeight: 260,
              overflowY: "auto",
              fontSize: 12,
              lineHeight: 1.6,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <b>持久化传输日志（被控端同步记录于 下载\rd接收\transfer_history.log）</b>
              {history.length > 0 && (
                <button
                  type="button"
                  className={styles.miniBtn}
                  onClick={() => {
                    setHistory([]);
                    saveHistory(deviceId, []);
                  }}
                >
                  清空
                </button>
              )}
            </div>
            {history.length === 0 ? (
              <div style={{ color: "#94a3b8" }}>暂无传输记录</div>
            ) : (
              history.map((h) => (
                <div key={h.id} style={{ padding: "2px 0", color: h.ok ? "#cbd5e1" : "#fca5a5" }}>
                  [{h.time}] {h.direction === "send" ? "↑发送" : "↓取回"} <b>{h.name}</b> ({fmtSize(h.bytes)}) — {h.detail}
                </div>
              ))
            )}
          </div>
        )}
        <div
          style={{
            padding: "6px 12px",
            fontSize: 12,
            color: "var(--text-muted, #94a3b8)",
            borderBottom: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
          }}
        >
          说明：发送的文件会自动落盘到远端「下载 / rd接收」文件夹；也可直接将本地文件拖进远程画面秒传。点击下方远端文件即可取回到本机。
        </div>
        <div
          style={{
            padding: "6px 12px",
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            borderBottom: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
          }}
          role="group"
          aria-label="切换磁盘盘符"
        >
          <span style={{ fontSize: 11, color: "#94a3b8" }}>快速切换：</span>
          <button
            type="button"
            className={styles.miniBtn}
            disabled={busy}
            onClick={() => void browse("")}
          >
            主目录
          </button>
          {(drives.length > 0 ? drives : ["C:\\", "D:\\"]).map((drv) => {
            const active = path.toUpperCase().startsWith(drv.toUpperCase());
            return (
              <button
                key={drv}
                type="button"
                className={styles.miniBtn}
                disabled={busy}
                style={
                  active
                    ? {
                        background: "rgba(56, 189, 248, 0.2)",
                        borderColor: "rgba(56, 189, 248, 0.6)",
                        color: "#7dd3fc",
                        fontWeight: 600,
                      }
                    : undefined
                }
                onClick={() => void browse(drv)}
              >
                💾 {drv.replace(/\\$/, "")}
              </button>
            );
          })}
        </div>
        <div className={styles.browserRow}>
          <button
            type="button"
            className={styles.miniBtn}
            title="上级目录"
            aria-label="上级目录"
            disabled={path === "" || busy}
            onClick={goUp}
          >
            <IconArrowLeft size={13} />
          </button>
          <input
            className={styles.pathInput}
            value={inputValue}
            placeholder="远端绝对路径（空 = 主目录），回车打开"
            aria-label="远端路径"
            spellCheck={false}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                void browse(inputValue);
              }
            }}
          />
          <button
            type="button"
            className={styles.miniBtn}
            title="刷新"
            aria-label="刷新目录"
            disabled={busy}
            onClick={() => void browse(path)}
          >
            <IconRefresh size={13} />
          </button>
        </div>
        {error !== null && <div className={styles.error}>{error}</div>}
        {pendingPull !== null && (
          <div className={styles.pullConfirm} role="region" aria-label="确认取回位置">
            <div className={styles.pullConfirmText}>
              取回「{pendingPull.name}」保存到：
              <code className={styles.pullConfirmPath}>{destDir}</code>
            </div>
            <div className={styles.pullConfirmActions}>
              {isTauriRuntime() && (
                <button
                  type="button"
                  className={styles.miniBtn}
                  onClick={() => void onChangeDest()}
                >
                  更改…
                </button>
              )}
              <button
                type="button"
                className={styles.confirmBtn}
                onClick={() => void onConfirmPull()}
              >
                确认取回
              </button>
              <button
                type="button"
                className={styles.miniBtn}
                onClick={() => setPendingPull(null)}
              >
                取消
              </button>
            </div>
          </div>
        )}
        <div className={styles.list} role="list">
          {entries === null ? (
            <div className={styles.empty}>{busy ? "读取中…" : ""}</div>
          ) : entries.length === 0 ? (
            <div className={styles.empty}>（空目录）</div>
          ) : (
            entries.map((entry) => (
              <button
                key={entry.name}
                type="button"
                className={styles.row}
                onClick={() => onEntry(entry)}
              >
                <span className={styles.rowName}>{entry.name}</span>
                <span className={styles.rowSize}>
                  {entry.dir ? "目录" : fmtSize(entry.size)}
                </span>
              </button>
            ))
          )}
        </div>
        {transfers.length > 0 && (
          <div className={styles.transfers}>
            {transfers.map((t) => (
              <div key={t.xferId} className={rowClass(t)}>
                <div className={styles.transferTop}>
                  <span>
                    {t.phase === "sending" ? "发送" : "取回"} {t.name}
                  </span>
                  <span>
                    {fmtSize(t.bytes)}
                    {t.total > 0 ? ` / ${fmtSize(t.total)}` : ""}
                  </span>
                  {t.phase === "done" && t.direction === "pull" && (
                    <button
                      type="button"
                      className={styles.miniBtn}
                      title={
                        isTauriRuntime()
                          ? "在文件管理器中显示该文件"
                          : "浏览器演示环境不可用"
                      }
                      disabled={!isTauriRuntime()}
                      onClick={() => onOpenFolder(t)}
                    >
                      打开文件夹
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.miniBtn}
                    title="取消传输"
                    aria-label={`取消 ${t.name} 的传输`}
                    disabled={t.phase === "done" || t.phase === "error"}
                    onClick={() => void fileCancel(deviceId, t.xferId)}
                  >
                    <IconClose size={11} />
                  </button>
                </div>
                <div className={styles.transferBar}>
                  <div
                    className={styles.transferFill}
                    style={{
                      width:
                        t.total > 0
                          ? `${Math.min(100, (t.bytes / t.total) * 100)}%`
                          : t.phase === "done"
                            ? "100%"
                            : "30%",
                    }}
                  />
                </div>
                {t.message !== null && <div className={styles.transferMsg}>{t.message}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** 远端路径拼接（Windows 反斜杠；主目录相对名直接接）。 */
function joinPath(base: string, name: string): string {
  if (base === "") {
    return name;
  }
  if (base.endsWith("\\") || base.endsWith("/")) {
    return base + name;
  }
  return `${base}\\${name}`;
}
