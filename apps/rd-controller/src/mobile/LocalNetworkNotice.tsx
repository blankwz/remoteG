import { useCallback, useEffect, useState } from "react";
import { call } from "../api/bridge";
import styles from "./LocalNetworkNotice.module.css";

interface Access { required: boolean; granted: boolean; requested: boolean }
export function LocalNetworkNotice() {
  const [access, setAccess] = useState<Access | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const check = useCallback(async () => {
    try { setAccess(await call<Access>("network_access", { action: "check" })); setError(false); }
    catch { setError(true); }
  }, []);
  useEffect(() => {
    void check();
    const focus = () => { void check(); };
    window.addEventListener("focus", focus);
    // First auto-discovery may have the OS permission dialog open. Refresh
    // while unresolved; returning from system settings is also checked.
    const timer = access?.required && !access.granted ? window.setInterval(focus, 2000) : null;
    return () => { window.removeEventListener("focus", focus); if (timer !== null) window.clearInterval(timer); };
  }, [check, access?.required, access?.granted]);
  if (!error && (!access?.required || access.granted)) return null;
  const perform = async (action: "request" | "settings") => {
    setBusy(true);
    try { setAccess(await call<Access>("network_access", { action })); setError(false); }
    catch { setError(true); }
    finally { setBusy(false); }
  };
  return <aside className={styles.notice} aria-label="局域网访问权限">
    <span>{error ? "暂时无法读取网络权限，请重试。" : "允许局域网访问后，可发现并连接同一网络的电脑。互联网连接仍可使用。"}</span>
    {error ? <button type="button" onClick={() => void check()} disabled={busy}>重试</button> : <>
      <button type="button" onClick={() => void perform("request")} disabled={busy}>允许局域网访问</button>
      {access?.requested && <button type="button" onClick={() => void perform("settings")} disabled={busy}>打开应用设置</button>}
    </>}
  </aside>;
}
