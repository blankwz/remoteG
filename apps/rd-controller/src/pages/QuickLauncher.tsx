import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { connectDevice, listDevices, type DeviceDto } from "../api/devices";
import { isTauriRuntime } from "../api/bridge";
import { fileList, localFileList, type FileListResult } from "../api/files";
import { joinPath, parentPath } from "../api/paths";
import { launcherAction, type LauncherAction, type LauncherCatalog } from "../api/launcher";
import { IconFolder, IconMonitor, IconPlus, IconRefresh } from "../ui/Icon";
import styles from "./QuickLauncher.module.css";

const text = (error: unknown) => error instanceof Error ? error.message : String(error);
const PAGE_SIZE = 50;

export function QuickLauncher({ deviceId }: { deviceId?: string } = {}) {
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [target, setTarget] = useState(deviceId ?? "");
  const [connected, setConnected] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = devices.find(device => device.id === target);
  const ready = !target || chosen?.online || connected === target;
  useEffect(() => {
    if (deviceId !== undefined) setTarget(deviceId);
  }, [deviceId]);
  useEffect(() => {
    let alive = true;
    const refresh = () => listDevices().then(next => {
      if (!alive) return;
      setDevices(next);
      setConnected(old => next.some(device => device.id === old && device.online) ? old : null);
    }).catch(error => { if (alive) setError(text(error)); });
    void refresh(); const timer = window.setInterval(() => void refresh(), 3000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  async function connect() {
    const id = target;
    setConnecting(true); setError(null);
    try { await connectDevice(id); setConnected(id); }
    catch (error) { setError(text(error)); }
    finally { setConnecting(false); }
  }
  return <main className={styles.page}>
    <header className={styles.header}><div><h1>快速启动</h1><p>扫描电脑上的应用，或添加快捷方式与程序，点击即可打开。</p></div><a href="#/devices">返回设备</a></header>
    <div className={styles.target}>
      <label>在哪台电脑打开<select aria-label="启动位置" value={target} onChange={event => { setTarget(event.currentTarget.value); setError(null); }}>
        <option value="">本机</option>{devices.map(device => <option key={device.id} value={device.id}>{device.name} · 远端{device.online ? "（已连接）" : ""}</option>)}
      </select></label>
      <p>{target ? `应用会在「${chosen?.name ?? "远端电脑"}」打开。目录与常用应用保存在该电脑。` : "应用会在本机打开。"}</p>
      {!ready && <button type="button" disabled={connecting} onClick={() => void connect()}>{connecting ? "连接中…" : "连接并加载应用"}</button>}
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {ready ? <LauncherWorkspace key={target} deviceId={target || null} /> : <p className={styles.empty}>连接设备后即可管理应用，无需进入远程桌面。</p>}
  </main>;
}

function LauncherWorkspace({ deviceId }: { deviceId: string | null }) {
  const [catalog, setCatalog] = useState<LauncherCatalog | null>(null);
  const [busy, setBusy] = useState<LauncherAction | null>("list");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [name, setName] = useState(""); const [path, setPath] = useState("");
  const sequence = useRef(0);
  const execute = useCallback(async (action: LauncherAction, fields: { id?: string; name?: string; path?: string } = {}) => {
    const request = ++sequence.current;
    setBusy(action); setError(null); setNotice(null);
    try {
      const outcome = await launcherAction(deviceId, action, fields);
      if (request !== sequence.current) return false;
      setCatalog(outcome.catalog); setNotice(outcome.message || null);
      return true;
    } catch (error) { if (request === sequence.current) setError(text(error)); return false; }
    finally { if (request === sequence.current) setBusy(null); }
  }, [deviceId]);
  useEffect(() => { void execute("list"); return () => { sequence.current += 1; }; }, [execute]);
  const query = search.trim().toLocaleLowerCase();
  const filtered = (catalog?.applications ?? []).filter(app => (!favorites || app.custom) && (!query || `${app.name} ${app.path}`.toLocaleLowerCase().includes(query)));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  async function add(event: FormEvent) {
    event.preventDefault();
    if (await execute("add", { name: name.trim(), path: path.trim() })) { setAdding(false); setBrowsing(false); setName(""); setPath(""); }
  }
  async function browse() {
    if (deviceId || !isTauriRuntime()) { setBrowsing(value => !value); return; }
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({ title: "选择应用或快捷方式", multiple: false, directory: false, ...(catalog?.platform === "windows" ? { filters: [{ name: "应用与快捷方式", extensions: ["exe", "lnk"] }] } : {}) });
      if (selected) setPath(selected);
    } catch (error) { setError(text(error)); }
  }
  return <section className={styles.workspace} aria-label="应用目录" aria-busy={Boolean(busy)}>
    <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={Boolean(busy) || !catalog?.canScan} onClick={() => void execute("scan")}><IconRefresh />{busy === "scan" ? "扫描中…" : "扫描应用"}</button>
      <button type="button" disabled={Boolean(busy) || !catalog?.canScan} onClick={() => { setAdding(value => !value); setBrowsing(false); }}><IconPlus />添加应用</button>
      <button type="button" disabled={Boolean(busy)} onClick={() => void execute("list")}>刷新目录</button>
      <span className={styles.scanTime}>{catalog?.lastScanUnix ? `上次扫描 ${new Date(catalog.lastScanUnix * 1000).toLocaleString()}` : "尚未扫描"}</span>
    </div>
    {adding && <form className={styles.addForm} onSubmit={event => void add(event)}>
      <h2>添加到{deviceId ? "远端电脑" : "本机"}的常用应用</h2>
      <label>应用名称（选填）<input aria-label="应用名称" value={name} maxLength={120} onChange={event => setName(event.currentTarget.value)} /></label>
      <label className={styles.pathField}>应用路径<input aria-label="应用路径" value={path} maxLength={8192} placeholder={catalog?.platform === "windows" ? "C:\\Apps\\程序.exe 或快捷方式.lnk" : "/Applications/应用.app 或可执行文件路径"} spellCheck={false} onChange={event => setPath(event.currentTarget.value)} /></label>
      <button type="button" disabled={Boolean(busy)} onClick={() => void browse()}><IconFolder />浏览{deviceId ? "远端" : "本机"}</button>
      <p>选择该电脑上的完整应用路径；快捷方式保留系统设置的启动参数。直接填写路径时不接受命令参数。</p>
      {browsing && <AppPathPicker deviceId={deviceId} platform={catalog?.platform ?? ""} onChoose={selected => { setPath(selected); setBrowsing(false); }} />}
      <div className={styles.formActions}><button type="button" disabled={Boolean(busy)} onClick={() => { setAdding(false); setBrowsing(false); }}>取消</button><button className={styles.primary} type="submit" disabled={Boolean(busy) || !path.trim()}>保存应用</button></div>
    </form>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {catalog?.warnings.map((warning, index) => <p className={styles.warning} key={index}>{warning}</p>)}
    <div className={styles.filters}>
      <div role="group" aria-label="应用范围"><button aria-pressed={!favorites} onClick={() => { setFavorites(false); setPage(0); }}>全部应用</button><button aria-pressed={favorites} onClick={() => { setFavorites(true); setPage(0); }}>常用应用</button></div>
      <input type="search" aria-label="搜索应用" placeholder="搜索名称或路径" value={search} onChange={event => { setSearch(event.currentTarget.value); setPage(0); }} />
      <span>{filtered.length} 个应用</span>
    </div>
    <div className={styles.apps}>{visible.map(app => <article className={styles.app} key={app.id}>
      <div className={styles.appIcon}><IconMonitor size={24} /></div><div className={styles.appInfo}><h2 title={app.name}>{app.name}{app.custom && <small>常用</small>}</h2><p title={app.path}>{app.path}</p><span>{app.source}{!app.available && " · 路径已失效"}</span></div>
      <div className={styles.appActions}><button type="button" className={styles.primary} disabled={Boolean(busy) || !catalog?.canLaunch || !app.available} onClick={() => void execute("launch", { id: app.id })} aria-label={`打开 ${app.name}`}>打开</button>
        <button type="button" disabled={Boolean(busy)} onClick={() => void execute(app.custom ? "remove" : "pin", { id: app.id })} aria-label={`${app.custom ? "移出常用" : "设为常用"} ${app.name}`}>{app.custom ? "移出常用" : "设为常用"}</button></div>
    </article>)}</div>
    {!visible.length && <p className={styles.empty}>{busy ? "正在读取应用目录…" : query ? "没有匹配的应用。" : favorites ? "尚无常用应用。可以从全部应用中收藏，或添加应用路径。" : "还没有应用。点击「扫描应用」发现已安装程序，或手动添加。"}</p>}
    {pageCount > 1 && <div className={styles.pagination}><button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</button><span>{currentPage + 1} / {pageCount}</span><button disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>下一页</button></div>}
    {!isTauriRuntime() && <p className={styles.demo}>浏览器演示模式：目录和操作为模拟数据，不会打开电脑上的应用。</p>}
  </section>;
}

function AppPathPicker({ deviceId, platform, onChoose }: { deviceId: string | null; platform: string; onChoose: (path: string) => void }) {
  const [data, setData] = useState<FileListResult>({ path: "", entries: [] });
  const [address, setAddress] = useState(""); const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null); const sequence = useRef(0);
  const navigate = useCallback(async (path: string) => {
    const request = ++sequence.current; setLoading(true); setError(null);
    try { const result = await (deviceId ? fileList(deviceId, path) : localFileList(path)); if (request === sequence.current) { setData(result); setAddress(result.path === "__DRIVES__" ? "" : result.path); } }
    catch (error) { if (request === sequence.current) setError(text(error)); }
    finally { if (request === sequence.current) setLoading(false); }
  }, [deviceId]);
  useEffect(() => { void navigate(""); return () => { sequence.current += 1; }; }, [navigate]);
  return <section className={styles.picker} aria-label="选择应用文件" aria-busy={loading}>
    <div className={styles.pickerBar}><button type="button" disabled={loading} onClick={() => void navigate("__DRIVES__")}>此电脑</button><button type="button" disabled={loading || !data.path || data.path === "__DRIVES__"} onClick={() => void navigate(parentPath(data.path))}>上级</button><input aria-label="浏览目录" value={address} onChange={event => setAddress(event.currentTarget.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void navigate(address); } }} /><button type="button" disabled={loading} onClick={() => void navigate(address)}>前往</button></div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <div className={styles.pickerList}>{data.entries.filter(entry => entry.dir || platform !== "windows" || /\.(exe|lnk)$/i.test(entry.name)).map(entry => {
      const path = data.path === "__DRIVES__" ? entry.name : joinPath(data.path, entry.name);
      const application = !entry.dir || (platform === "macos" && entry.name.endsWith(".app"));
      return <button type="button" key={entry.name} disabled={loading} onClick={() => application ? onChoose(path) : void navigate(path)}>{entry.dir ? <IconFolder /> : <IconMonitor />}<span>{entry.name}</span><small>{application ? "选择" : "进入 ›"}</small></button>;
    })}{!loading && !data.entries.length && <p>当前目录为空，可输入其他目录。</p>}</div>
  </section>;
}
