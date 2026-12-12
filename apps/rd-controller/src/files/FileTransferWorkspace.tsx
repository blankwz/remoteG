import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { fileList, localFileList, makeDirectory, type FileListResult } from "../api/files";
import { isTauriRuntime } from "../api/bridge";
import { t, useLocale } from "../i18n";
import { IconArrowLeft, IconFolder, IconPlus, IconRefresh } from "../ui/Icon";
import { cancelTransfer, clearCompleted, enqueueTransfers, joinPath, parentPath, pauseQueue, retryTransfer, useTransferQueue, type Phase } from "./transferQueue";
import styles from "./FileTransferWorkspace.module.css";

const DRAG_MIME = "application/x-rd-file-items";
type DragTransferPayload = { side: "local" | "remote"; items: Array<{ name: string; path: string; size: number }> };

const ROOTS = "__DRIVES__";
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
const sizeText = (size: number): string => size >= 1073741824 ? `${(size / 1073741824).toFixed(1)} GB` : size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : size >= 1024 ? `${(size / 1024).toFixed(1)} KB` : `${size} B`;
const phaseText: Record<Phase, string> = { queued: "等待中", sending: "发送中", receiving: "接收中", done: "已完成", error: "失败", cancelled: "已取消" };

function useBrowser(side: "local" | "remote", deviceId: string) {
  const [data, setData] = useState<FileListResult>({ path: "", entries: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const history = useRef<string[]>([]);
  const current = useRef("");
  const sequence = useRef(0);
  const alive = useRef(true);
  const navigate = useCallback(async (path: string, remember = true) => {
    const request = ++sequence.current;
    setLoading(true); setError(null);
    try {
      const result = await (side === "local" ? localFileList(path) : fileList(deviceId, path));
      if (!alive.current || request !== sequence.current) return;
      if (remember && current.current && current.current !== result.path) history.current.push(current.current);
      current.current = result.path;
      setData(result); setSelected(new Set());
    } catch (e) { if (alive.current && request === sequence.current) setError(errorText(e)); }
    finally { if (alive.current && request === sequence.current) setLoading(false); }
  }, [side, deviceId]);
  useEffect(() => {
    alive.current = true; history.current = []; current.current = "";
    void navigate("");
    return () => { alive.current = false; sequence.current += 1; };
  }, [navigate]);
  const toggle = (name: string) => setSelected(old => { const next = new Set(old); if (next.has(name)) next.delete(name); else next.add(name); return next; });
  const refresh = useCallback(() => navigate(current.current, false), [navigate]);
  return { data, loading, error, selected, toggle, setSelected, navigate, refresh, back: () => { const path = history.current.pop(); if (path !== undefined) void navigate(path, false); }, hasBack: history.current.length > 0 };
}

type Browser = ReturnType<typeof useBrowser>;
function FileBrowser({
  browser,
  side,
  deviceId,
  onDropFromOtherSide,
}: {
  browser: Browser;
  side: "local" | "remote";
  deviceId: string;
  onDropFromOtherSide?: (payload: DragTransferPayload) => void;
}) {
  const label = side === "local" ? "本机" : "远端";
  const [address, setAddress] = useState("");
  const [creating, setCreating] = useState(false);
  const [folder, setFolder] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const folderRef = useRef<HTMLInputElement>(null);
  useEffect(() => setAddress(browser.data.path === ROOTS ? "" : browser.data.path), [browser.data.path]);
  useEffect(() => { if (creating) folderRef.current?.focus(); }, [creating]);
  const files = browser.data.entries.filter(e => !e.dir);
  const allSelected = files.length > 0 && files.every(e => browser.selected.has(e.name));
  async function mkdir(event: FormEvent) {
    event.preventDefault();
    const name = folder.trim();
    if (!name || name === "." || name === ".." || /[\\/:*?"<>|\x00-\x1f]/.test(name)) { setError("请输入合法文件夹名称，不能包含路径分隔符。"); return; }
    setSaving(true); setError(null);
    try { await makeDirectory(side, deviceId, joinPath(browser.data.path, name)); setCreating(false); setFolder(""); await browser.refresh(); }
    catch (e) { setError(errorText(e)); }
    finally { setSaving(false); }
  }
  return <section
    className={styles.browser}
    aria-label={`${label}文件浏览器`}
    style={dropActive ? { outline: "2px dashed rgba(255, 255, 255, 0.72)", outlineOffset: "-4px", background: "rgba(9, 9, 11, 0.35)" } : undefined}
    onDragOver={(ev) => {
      if (ev.dataTransfer.types.includes(DRAG_MIME)) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "copy";
        setDropActive(true);
      }
    }}
    onDragLeave={(ev) => {
      if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
        setDropActive(false);
      }
    }}
    onDrop={(ev) => {
      setDropActive(false);
      const raw = ev.dataTransfer.getData(DRAG_MIME);
      if (!raw) return;
      try {
        const payload = JSON.parse(raw) as DragTransferPayload;
        if (payload.side !== side && Array.isArray(payload.items) && payload.items.length > 0) {
          ev.preventDefault();
          onDropFromOtherSide?.(payload);
        }
      } catch {
        // 忽略格式错误的拖拽荷载
      }
    }}
  >
    <div className={styles.navigation}>
      <button type="button" aria-label={`${label}后退`} title="后退" disabled={!browser.hasBack || browser.loading} onClick={browser.back}><IconArrowLeft size={16} /></button>
      <button type="button" aria-label={`${label}上级目录`} title="上级目录" disabled={!browser.data.path || browser.data.path === ROOTS || browser.loading} onClick={() => void browser.navigate(parentPath(browser.data.path))}><span aria-hidden="true">↑</span></button>
      <button type="button" aria-label={`刷新${label}目录`} title="刷新" disabled={browser.loading} onClick={() => void browser.refresh()}><IconRefresh size={16} /></button>
      <span className={styles.divider} />
      <button type="button" aria-label={`${label}新建文件夹`} title="新建文件夹" disabled={!browser.data.path || browser.data.path === ROOTS || browser.loading} onClick={() => { setCreating(v => !v); setError(null); }}><IconPlus size={16} /></button>
      <form className={styles.addressForm} onSubmit={e => { e.preventDefault(); void browser.navigate(address); }}>
        <input aria-label={`${label}路径`} value={address} placeholder={browser.data.path === ROOTS ? "此电脑" : "输入路径，回车打开"} spellCheck={false} onChange={e => setAddress(e.currentTarget.value)} />
      </form>
      <button type="button" onClick={() => void browser.navigate(ROOTS)} title="磁盘与根目录">此电脑</button>
      <button type="button" onClick={() => void browser.navigate("")} title="用户主目录">主目录</button>
    </div>
    {creating && <form className={styles.newFolder} onSubmit={e => void mkdir(e)}>
      <input ref={folderRef} aria-label={`${label}新文件夹名称`} value={folder} maxLength={120} placeholder="文件夹名称" onChange={e => setFolder(e.currentTarget.value)} />
      <button disabled={saving || !folder.trim()} type="submit">创建</button><button type="button" onClick={() => setCreating(false)}>取消</button>
    </form>}
    {(browser.error || error) && <p className={styles.error} role="alert">{error ?? browser.error}</p>}
    <div className={styles.fileScroll} aria-busy={browser.loading}>
      <table className={styles.fileTable}>
        <thead><tr><th className={styles.checkColumn}><input type="checkbox" aria-label={`全选${label}文件`} disabled={files.length === 0 || browser.loading} checked={allSelected} onChange={e => browser.setSelected(e.currentTarget.checked ? new Set(files.map(f => f.name)) : new Set())} /></th><th>名称</th><th className={styles.modified}>修改时间</th><th className={styles.type}>类型</th><th className={styles.size}>大小</th></tr></thead>
        <tbody>{browser.data.entries.map(entry => <tr
          key={entry.name}
          draggable={!entry.dir}
          onDragStart={(ev) => {
            if (entry.dir) return;
            const chosen = browser.selected.has(entry.name)
              ? browser.data.entries.filter(e => !e.dir && browser.selected.has(e.name))
              : [entry];
            const payload: DragTransferPayload = {
              side,
              items: chosen.map(e => ({ name: e.name, path: joinPath(browser.data.path, e.name), size: e.size })),
            };
            ev.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
            ev.dataTransfer.effectAllowed = "copy";
          }}
          className={browser.selected.has(entry.name) ? styles.selected : undefined}
        >
          <td>{!entry.dir && <input type="checkbox" aria-label={`选择${label}文件 ${entry.name}`} checked={browser.selected.has(entry.name)} onChange={() => browser.toggle(entry.name)} />}</td>
          <td><button className={styles.fileName} title={entry.name} type="button" onClick={() => { if (!entry.dir) browser.toggle(entry.name); }} onKeyDown={e => { if (entry.dir && e.key === "Enter") { e.preventDefault(); void browser.navigate(browser.data.path === ROOTS ? entry.name : joinPath(browser.data.path, entry.name)); } }} onDoubleClick={() => { if (entry.dir) void browser.navigate(browser.data.path === ROOTS ? entry.name : joinPath(browser.data.path, entry.name)); }}>
            {entry.dir ? <IconFolder size={18} /> : <span className={styles.fileGlyph} aria-hidden="true" />}<span>{entry.name}</span>
          </button></td>
          <td className={styles.modified}>{entry.modifiedAt ? new Date(entry.modifiedAt * 1000).toLocaleString("zh-CN", { hour12: false }) : "—"}</td>
          <td className={styles.type}>{entry.dir ? (browser.data.path === ROOTS ? "磁盘" : "文件夹") : "文件"}</td><td className={styles.size}>{entry.dir ? "—" : sizeText(entry.size)}</td>
        </tr>)}</tbody>
      </table>
      {browser.data.entries.length === 0 && <p className={styles.empty}>{browser.loading ? "正在读取目录…" : browser.error ? "目录不可用，请检查路径或刷新" : "此文件夹为空"}</p>}
    </div>
    <footer className={styles.browserFooter}><span>{browser.data.entries.length} 项 · 已选 {browser.selected.size} 个文件</span><span>双击文件夹进入</span></footer>
  </section>;
}

export function FileTransferWorkspace({ deviceId, remoteName = "远端设备" }: { deviceId: string; remoteName?: string }) {
  const [locale] = useLocale();
  const local = useBrowser("local", deviceId);
  const remote = useBrowser("remote", deviceId);
  const { jobs, paused } = useTransferQueue(deviceId);
  const [error, setError] = useState<string | null>(null);
  const [legacyHistory] = useState<Array<{ id: string; time: string; name: string; detail: string }>>(() => {
    try { const data: unknown = JSON.parse(localStorage.getItem(`rd.fileXferHistory.${deviceId}`) ?? "[]"); return Array.isArray(data) ? data.filter(item => item && typeof item.name === "string").slice(0, 50) : []; } catch { return []; }
  });
  const completed = jobs.filter(j => j.phase === "done").length;
  const previousCompleted = useRef(completed);
  useEffect(() => {
    if (completed > previousCompleted.current) { void local.refresh(); void remote.refresh(); }
    previousCompleted.current = completed;
  }, [completed, local.refresh, remote.refresh]);
  function transfer(direction: "send" | "pull") {
    const source = direction === "send" ? local : remote;
    const destination = direction === "send" ? remote : local;
    setError(null);
    try {
      enqueueTransfers(deviceId, direction, source.data.entries.filter(e => !e.dir && source.selected.has(e.name)).map(e => ({ name: e.name, path: joinPath(source.data.path, e.name), size: e.size })), destination.data.path);
      source.setSelected(new Set());
    } catch (e) { setError(errorText(e)); }
  }
  const pending = jobs.filter(j => j.phase === "queued" || j.phase === "sending" || j.phase === "receiving");
  const destinationReady = (b: Browser) => Boolean(b.data.path && b.data.path !== ROOTS && !b.loading && !b.error);
  function handlePaneDrop(targetSide: "local" | "remote", payload: DragTransferPayload) {
    const target = targetSide === "remote" ? remote : local;
    const source = targetSide === "remote" ? local : remote;
    if (!destinationReady(target)) {
      setError(`${targetSide === "remote" ? "远端" : "本机"}当前目录未就绪，请先进入有效文件夹后再拖放。`);
      return;
    }
    setError(null);
    try {
      enqueueTransfers(deviceId, targetSide === "remote" ? "send" : "pull", payload.items, target.data.path);
      source.setSelected(new Set());
    } catch (e) { setError(errorText(e)); }
  }
  return <div className={styles.workspace}>
    {!isTauriRuntime() && <p className={styles.demo} role="status">演示预览 · 目录与传输数据为模拟，真实文件操作请使用桌面客户端。</p>}
    <div className={styles.deviceBar}>
      <h2>本机 <span className={styles.localBadge}>{t("files.local_badge", locale)}</span></h2>
      <div className={styles.sendButtons}>
        <button className={styles.sendButton} disabled={!local.selected.size || !destinationReady(local) || !destinationReady(remote)} onClick={() => transfer("send")} title={`发送到远端当前目录：${remote.data.path}`} aria-label="发送选中文件到远端">{t("files.send_btn", locale)} <span aria-hidden="true">→</span></button>
        <button className={styles.sendButton} disabled={!remote.selected.size || !destinationReady(remote) || !destinationReady(local)} onClick={() => transfer("pull")} title={`取回到本机当前目录：${local.data.path}`} aria-label="取回选中文件到本机"><span aria-hidden="true">←</span> {t("files.send_btn", locale)}</button>
      </div>
      <h2 className={styles.remoteTitle}><span className={styles.remoteBadge}>{t("files.remote_badge", locale)}</span> {remoteName}</h2>
    </div>
    <div className={styles.panes}>
      <FileBrowser browser={local} side="local" deviceId={deviceId} onDropFromOtherSide={(payload) => handlePaneDrop("local", payload)} />
      <FileBrowser browser={remote} side="remote" deviceId={deviceId} onDropFromOtherSide={(payload) => handlePaneDrop("remote", payload)} />
    </div>
    <p className={styles.destinationHint}>发送 → 远端当前文件夹；← 发送 → 本机当前文件夹；也可直接将文件跨栏拖拽互传。同名文件自动另存，不覆盖已有文件。</p>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <section className={styles.queue} aria-label="传输列表">
      <header className={styles.queueHeader}><h2>{t("files.queue_title", locale)} <span>{pending.length ? `${pending.length} 项未完成` : `${jobs.length} 条记录`}</span></h2>
        <div><button disabled={pending.length === 0} onClick={() => pauseQueue(deviceId, !paused)}>{paused ? t("files.resume_queue", locale) : t("files.pause_queue", locale)}</button>
          <button disabled={pending.length === 0} onClick={() => { void Promise.all(pending.map(j => cancelTransfer(deviceId, j.id))); }}>{t("files.cancel_all", locale)}</button>
          <button disabled={completed === 0} onClick={() => clearCompleted(deviceId)}>{t("files.clear_done", locale)}</button>
        </div>
      </header>
      {paused && <p className={styles.queueHint}>队列已暂停：正在传输的文件会继续完成，后续文件等待点击「继续队列」。</p>}
      <div className={styles.queueScroll}><table className={styles.transferTable}>
        <thead><tr><th>名称</th><th>状态</th><th>大小 / 进度</th><th>发送路径</th><th>接收路径</th><th>操作</th></tr></thead>
        <tbody>{jobs.map(job => <tr key={job.id}>
          <td title={job.name}><span className={styles.direction}>{job.direction === "send" ? "→" : "←"}</span>{job.name}</td>
          <td><span data-phase={job.phase}>{phaseText[job.phase]}</span>{job.message && <small title={job.message}>{job.message}</small>}</td>
          <td>{job.total ? `${sizeText(job.bytes)} / ${sizeText(job.total)}` : sizeText(job.bytes)}{(job.phase === "sending" || job.phase === "receiving") && <progress aria-label={`${job.name} 传输进度`} max={job.total || undefined} value={job.total ? job.bytes : undefined} />}</td>
          <td title={job.source}>{job.source}</td><td title={job.destination}>{job.destination}</td>
          <td>{job.phase === "done" && job.direction === "pull" ? <button disabled={!isTauriRuntime()} title={!isTauriRuntime() ? "演示环境不操作真实文件" : "在文件管理器定位"} onClick={() => void revealItemInDir(job.destination).catch(e => setError(errorText(e)))}>打开文件夹</button>
            : job.phase === "error" || job.phase === "cancelled" ? <button onClick={() => retryTransfer(deviceId, job.id)}>重试</button>
              : job.phase !== "done" ? <button disabled={job.cancelRequested} onClick={() => void cancelTransfer(deviceId, job.id)}>取消</button> : "—"}</td>
        </tr>)}</tbody>
      </table>{jobs.length === 0 && <div className={styles.queueEmpty}><IconFolder size={26} /><span>选中文件后，点击上方发送按钮</span><small>可多选；切换页面后队列继续运行</small></div>}</div>
    </section>
    {legacyHistory.length > 0 && <details className={styles.legacy}><summary>旧版传输日志（{legacyHistory.length}）</summary>{legacyHistory.map((item, i) => <p key={item.id ?? i}>{item.time} · {item.name} · {item.detail}</p>)}</details>}
  </div>;
}
