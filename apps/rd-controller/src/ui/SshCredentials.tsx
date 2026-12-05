import { useRef, useState } from "react";
import { inspectSshHost, type SshHostInspection, type SshHostKey } from "../api/relayDeploy";
import styles from "./SshCredentials.module.css";

export function useSshIdentity(host: string, port: string) {
  const target = `${host.trim()}|${port.trim()}`;
  const current = useRef(target); current.current = target;
  const [inspection, setInspection] = useState<{ target: string; value: SshHostInspection } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const identity = inspection?.target === target ? inspection.value : null;
  async function authorize(normalizedHost: string, normalizedPort: number): Promise<SshHostKey | null> {
    if (identity) {
      if (identity.status === "known" || confirmed) return identity.selected;
      return null;
    }
    const value = await inspectSshHost(normalizedHost, normalizedPort);
    if (current.current !== target) throw new Error("服务器地址已更改，请重新检查后部署");
    setInspection({ target, value }); setConfirmed(false);
    return value.status === "known" ? value.selected : null;
  }
  return { authorize, view: identity && (
    <div className={styles.identity} role="group" aria-label="SSH 主机身份">
      <strong>{identity.status === "known" ? "服务器身份已匹配" : identity.status === "changed" ? "服务器身份已变化" : "首次连接此服务器"}</strong>
      <span>{identity.host}:{identity.port} · {identity.selected.algorithm}</span>
      <code>{identity.selected.fingerprint}</code>
      {identity.status === "changed" && <span>之前的指纹：{identity.previousFingerprints.join("、")}</span>}
      {identity.status !== "known" && <label>
        <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        已通过服务器控制台或管理员核对上述指纹，继续部署
      </label>}
    </div>
  ) };
}

interface Props {
  mode: "key" | "password"; onMode: (mode: "key" | "password") => void;
  password: string; onPassword: (password: string) => void; busy: boolean;
}
export function SshCredentials({ mode, onMode, password, onPassword, busy }: Props) {
  return <div className={styles.credentials}>
    <label>登录方式 <select aria-label="SSH 登录方式" value={mode} disabled={busy} onChange={event => { onPassword(""); onMode(event.target.value as Props["mode"]); }}>
      <option value="key">密钥 / ssh-agent</option><option value="password">密码</option>
    </select></label>
    {mode === "password" && <label>SSH 密码 <input type="password" aria-label="SSH 密码" value={password} disabled={busy}
      autoComplete="off" spellCheck={false} onChange={event => onPassword(event.target.value)} /></label>}
    {mode === "password" && <span>密码仅用于本次部署，结束后清空，不保存。</span>}
  </div>;
}
