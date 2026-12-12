import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { connectDevice, getLastDeviceId, listDevices, type DeviceDto } from "../api/devices";
import { isTauriRuntime } from "../api/bridge";
import { tunnelDelete, tunnelList, tunnelSave, tunnelStart, tunnelStop, type TunnelRule, type TunnelView } from "../api/tunnels";
import styles from "./Tunnels.module.css";

const emptyRule = (deviceId = ""): TunnelRule => ({ id: "", name: "", deviceId, protocol: "tcp", listenAddr: "127.0.0.1:8080", target: "127.0.0.1:3000", sshUser: "" });
const errorText = (e: unknown): string => e instanceof Error ? e.message : String(e);
function bytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function Tunnels({ deviceId }: { deviceId?: string } = {}) {
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [rules, setRules] = useState<TunnelView[]>([]);
  const [form, setForm] = useState<TunnelRule>(() => emptyRule(deviceId ?? getLastDeviceId() ?? ""));
  const [preset, setPreset] = useState("tcp");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const busyRef = useRef(false);
  const refreshRef = useRef(false);
  const revision = useRef(0);
  const alive = useRef(true);
  const native = isTauriRuntime();

  useEffect(() => {
    if (deviceId) {
      setForm((old) => (old.id ? old : { ...old, deviceId }));
    }
  }, [deviceId]);

  useEffect(() => {
    alive.current = true;
    const refresh = async (initial: boolean) => {
      if (busyRef.current || refreshRef.current || !native) { if (!native && alive.current) setLoading(false); return; }
      refreshRef.current = true;
      const requestRevision = revision.current;
      try {
        const [nextRules, nextDevices] = await Promise.all([tunnelList(), listDevices()]);
        if (alive.current && requestRevision === revision.current && !busyRef.current) {
          setRules(nextRules); setDevices(nextDevices);
          if (initial) setForm((current) => current.deviceId ? current : { ...current, deviceId: nextDevices[0]?.id ?? "" });
        }
      } catch (e) { if (alive.current && requestRevision === revision.current) setError(errorText(e)); }
      finally { refreshRef.current = false; if (alive.current) setLoading(false); }
    };
    void refresh(true);
    const timer = window.setInterval(() => void refresh(false), 2000);
    return () => { alive.current = false; window.clearInterval(timer); };
  }, [native]);

  const run = useCallback(async (action: () => Promise<TunnelView[]>, message: string) => {
    if (busyRef.current) return;
    revision.current += 1;
    busyRef.current = true; setBusy(true); setError(null); setNotice(null);
    try {
      const result = await action();
      if (alive.current) { setRules(result); setNotice(message); }
    } catch (e) { if (alive.current) setError(errorText(e)); }
    finally { busyRef.current = false; if (alive.current) setBusy(false); }
  }, []);

  const field = <K extends keyof TunnelRule>(key: K, value: TunnelRule[K]) => setForm((old) => ({ ...old, [key]: value }));
  function selectPreset(value: string) {
    setPreset(value);
    setForm((old) => ({ ...old, protocol: value === "udp" ? "udp" : "tcp", sshUser: "",
      ...(value === "ssh" ? { name: old.name || "SSH 远程开发", listenAddr: "127.0.0.1:2222", target: "127.0.0.1:22" } : {}) }));
  }
  function save(event: FormEvent) {
    event.preventDefault();
    void run(() => tunnelSave({ ...form, name: form.name.trim() || `${preset.toUpperCase()} ${form.listenAddr}` }), "规则已保存；点击「启动」后生效。");
  }
  function edit(rule: TunnelView) {
    setPreset(rule.sshUser ? "ssh" : rule.protocol);
    setForm({ id: rule.id, name: rule.name, deviceId: rule.deviceId, protocol: rule.protocol, listenAddr: rule.listenAddr, target: rule.target, sshUser: rule.sshUser });
    setNotice("已载入规则，修改后点击保存。");
  }

  return <main className={styles.page}>
    <div className={styles.container}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>高级工具</p><h1>端口映射与 SSH</h1>
          <p className={styles.subtitle}>把远端服务带到本机：访问开发站点、数据库，或通过系统 SSH 登录。</p>
        </div>
        <a href="#/devices">返回设备</a>
      </header>
      {!native && <p role="status" className={styles.notice}>请在桌面版使用端口映射；浏览器预览不会创建真实网络监听。</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      <section className={styles.card} aria-label="配置端口映射">
        <div className={styles.sectionHead}><h2>{form.id ? "编辑规则" : "新建规则"}</h2>
          {form.id && <button type="button" disabled={busy} onClick={() => { setForm(emptyRule(form.deviceId)); setPreset("tcp"); }}>新建另一条</button>}
        </div>
        <form onSubmit={save} className={styles.form}>
          <label>远端设备<select required value={form.deviceId} onChange={(e) => field("deviceId", e.currentTarget.value)}>
            <option value="">选择已配对设备</option>
            {devices.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.addr}</option>)}
          </select></label>
          <label>用途<select value={preset} onChange={(e) => selectPreset(e.currentTarget.value)}>
            <option value="tcp">TCP · Web / 数据库</option><option value="udp">UDP · 数据报服务</option><option value="ssh">SSH · 远程开发</option>
          </select></label>
          <label>规则名称<input maxLength={80} value={form.name} placeholder="例如：开发站点" onChange={(e) => field("name", e.currentTarget.value)} /></label>
          <label>本机监听地址<input required value={form.listenAddr} placeholder="127.0.0.1:8080" spellCheck={false} onChange={(e) => field("listenAddr", e.currentTarget.value)} /></label>
          <label>远端目标地址<input required value={form.target} placeholder="127.0.0.1:3000" spellCheck={false} onChange={(e) => field("target", e.currentTarget.value)} /></label>
          {preset === "ssh" && <label>远端 SSH 用户名<input required maxLength={64} value={form.sshUser} placeholder="远端系统用户名" autoComplete="username" onChange={(e) => field("sshUser", e.currentTarget.value)} /></label>}
          <div className={styles.formFooter}><p>“远端目标”里的 127.0.0.1 指被控机自身。支持数字 IPv4 / IPv6（如 [::1]:3000）。</p>
            <button className={styles.primary} type="submit" disabled={busy || loading || !native || !form.deviceId}>保存规则</button>
          </div>
        </form>
      </section>
      <section aria-label="已保存的规则">
        <div className={styles.sectionHead}><h2>已保存的规则 <span className={styles.count}>{rules.length}</span></h2><span className={styles.muted}>保存不会自动启动</span></div>
        {loading ? <p>正在读取规则…</p> : rules.length === 0 ? <div className={styles.empty}>先选择一台已配对设备，保存第一条规则。</div> : <div className={styles.rules}>
          {rules.map((rule) => <article className={styles.card} key={rule.id}>
            <div className={styles.ruleHead}><div><h3>{rule.name}</h3><p className={styles.muted}>{devices.find((d) => d.id === rule.deviceId)?.name ?? rule.deviceId}</p></div>
              <span className={rule.runtime?.running ? styles.running : styles.stopped}>{rule.runtime?.running ? "监听中" : "已停止"}</span>
            </div>
            <p className={styles.address}>{rule.protocol.toUpperCase()} · {rule.listenAddr} <span aria-label="转发到">→</span> {rule.target}</p>
            {rule.runtime && <p className={styles.metrics}>当前连接 {rule.runtime.activeConnections} · 累计 {rule.runtime.totalConnections} · 发往远端 {bytes(rule.runtime.sentBytes)} · 收到 {bytes(rule.runtime.receivedBytes)} · 异常 {rule.runtime.failures}</p>}
            {rule.runtime?.lastError && <p className={styles.error}>最近异常：{rule.runtime.lastError}</p>}
            {rule.sshCommand && <div className={styles.ssh}><code>{rule.sshCommand}</code><button type="button" onClick={() => {
              void navigator.clipboard.writeText(rule.sshCommand!).then(() => setNotice("SSH 命令已复制，在本机终端运行；由系统 SSH 处理主机密钥与登录。"), (e: unknown) => setError(`复制失败，请手动选择命令：${errorText(e)}`));
            }}>复制 SSH 命令</button></div>}
            <div className={styles.actions}>
              {rule.runtime?.running ? <button disabled={busy} onClick={() => void run(() => tunnelStop(rule.id), "规则已停止，监听端口和活动连接已关闭。")}>停止</button>
                : <button className={styles.primary} disabled={busy || !native} onClick={() => void run(async () => { await connectDevice(rule.deviceId); return tunnelStart(rule.id); }, "映射已启动。监听中表示本地入口就绪；请实际访问目标服务以验证连通。")}>连接并启动</button>}
              <button disabled={busy || rule.runtime?.running} onClick={() => edit(rule)}>编辑</button>
              <button disabled={busy} onClick={() => void run(() => tunnelDelete(rule.id), "规则已删除，相关监听和连接已关闭。")}>删除</button>
            </div>
          </article>)}
        </div>}
      </section>
      <details className={styles.help}><summary>使用说明与访问范围</summary>
        <p>访问 Web：例如本机 127.0.0.1:8080 → 远端 127.0.0.1:3000，启动后在本机浏览器打开 http://127.0.0.1:8080。</p>
        <p>SSH：远端需先开启 SSH 服务，选择 SSH 预设并填写用户名。启动后复制命令到系统终端；首次登录核对远端主机密钥。无需向 rd 保存 SSH 密码或私钥。</p>
        <p>本地入口仅供本机访问；被控端默认只允许访问自身回环 IP。其他内网 IP 需在被控端 agent.toml 的 [tunnel] 节配置 allowed_ips 并重启。enabled = false 可禁用全部隧道。</p>
        <p>UDP 保留报文边界，经可靠 QUIC 流承载；空闲 60 秒释放会话，适合服务访问。每条规则最多 64 个并发连接或 UDP 会话。</p>
        <p>两端都需使用支持隧道的新版本。设备断开会关闭本地监听，重连后需手动启动；暂停共享会终止远端活动流，恢复后新的连接可再次使用。关闭此页面不停止规则，退出软件会停止。</p>
      </details>
    </div>
  </main>;
}
