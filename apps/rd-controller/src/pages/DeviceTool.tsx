import { lazy, Suspense, useEffect, useState } from "react";
import { connectDevice, getLastDeviceId, listDevices, wakeDevice, type DeviceDto } from "../api/devices";
import { FileTransferWorkspace } from "../files/FileTransferWorkspace";
import styles from "./DeviceTool.module.css";

const TermView = lazy(() => import("../term/TermView").then(module => ({ default: module.TermView })));
type Kind = "files" | "terminal" | "wake";
const titles: Record<Kind, string> = { files: "文件传输", terminal: "终端", wake: "远程开机" };
const descriptions: Record<Kind, string> = { files: "连接设备后即可传输文件，无需打开远程桌面。", terminal: "通过已有设备连接打开远端命令行。", wake: "通过本地网络发送 Wake-on-LAN 唤醒包。" };

export function DeviceTool({ kind, deviceId }: { kind: Kind; deviceId?: string }) {
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [selected, setSelected] = useState(deviceId ?? getLastDeviceId() ?? "");
  const [connected, setConnected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [shell, setShell] = useState("pwsh.exe");
  const [terminalOpen, setTerminalOpen] = useState(false);
  useEffect(() => {
    if (deviceId) setSelected(deviceId);
  }, [deviceId]);
  useEffect(() => {
    let alive = true;
    const refresh = () => listDevices().then(next => {
      if (!alive) return;
      setDevices(next); setSelected(old => next.some(d => d.id === old) ? old : (deviceId && next.some(d => d.id === deviceId) ? deviceId : next[0]?.id ?? ""));
      setConnected(old => next.some(d => d.id === old && d.online) ? old : null);
    }).catch(e => { if (alive) setError(String(e)); }).finally(() => { if (alive) setLoading(false); });
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [deviceId]);
  useEffect(() => { setTerminalOpen(false); setNotice(null); setError(null); }, [selected, kind]);
  const device = devices.find(d => d.id === selected);
  const ready = connected === selected || Boolean(device?.online);
  async function connect() {
    setBusy(true); setError(null); setNotice(null);
    try { await connectDevice(selected); setConnected(selected); if (kind === "terminal") setTerminalOpen(true); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function wake() {
    setBusy(true); setError(null); setNotice(null);
    try { await wakeDevice(selected); setNotice("已发送唤醒包。是否成功开机取决于设备电源、网卡及 BIOS 设置；请稍后从设备页检查在线状态。"); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return <main className={styles.page}>
    <header className={styles.header}><div><h1>{titles[kind]}</h1><p>{descriptions[kind]}</p></div><a href="#/devices">返回设备</a></header>
    <div className={styles.devicePicker}>
      <label>远端设备<select aria-label="选择远端设备" value={selected} disabled={loading || busy} onChange={e => setSelected(e.currentTarget.value)}><option value="">选择已配对设备</option>{devices.map(d => <option key={d.id} value={d.id}>{d.name} · {d.addr}</option>)}</select></label>
      {kind === "terminal" && <label>终端类型<select value={shell} disabled={terminalOpen && ready} onChange={e => setShell(e.currentTarget.value)}><option value="pwsh.exe">PowerShell 7</option><option value="powershell.exe">Windows PowerShell</option><option value="cmd.exe">CMD</option><option value="wsl.exe">WSL</option><option value="/bin/zsh">zsh (Mac)</option><option value="/bin/bash">bash</option></select></label>}
      {kind !== "wake" && (!ready || kind === "terminal") && <button type="button" disabled={!selected || busy || (terminalOpen && ready)} onClick={() => void connect()}>{busy ? "正在连接…" : kind === "terminal" ? "打开终端" : "连接并打开文件传输"}</button>}
      {kind === "files" && ready && <span className={styles.connected}>已连接</span>}
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}{notice && <p className={styles.notice} role="status">{notice}</p>}
    {!loading && devices.length === 0 && <p className={styles.empty}>暂无已配对设备，请先在「设备」页添加设备。</p>}
    {kind === "files" && ready && selected && <FileTransferWorkspace key={selected} deviceId={selected} remoteName={device?.name} />}
    {kind === "terminal" && terminalOpen && ready && <div className={styles.terminal}><Suspense fallback={<p>正在准备终端…</p>}><TermView key={`${selected}-${shell}`} deviceId={selected} tabId={`tool-${shell}`} shell={shell} /></Suspense></div>}
    {kind === "wake" && device && <section className={styles.wake}><h2>{device.name}</h2><p>已记录网卡 MAC：{device.macAddrs?.length ? device.macAddrs.join("、") : "暂无，请先连接设备以采集"}</p><p>被控机需开启 Wake-on-LAN，且本机能向它所在的局域网广播。此操作仅发送唤醒包。</p><button type="button" disabled={busy || !device.macAddrs?.length} onClick={() => void wake()}>发送唤醒包</button></section>}
  </main>;
}
