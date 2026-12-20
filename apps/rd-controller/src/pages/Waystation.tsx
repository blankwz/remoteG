/**
 * 《空间站》（Waystation）页面：
 *
 * 与「方案实验室」完全分离的日常极简房间化远控入口：
 * 1. 专属「部署空间站」弹窗（自动部署 + 历史日志查看/删除 + 手动命令双 Tab）；
 * 2. `*.workers.dev` 域名温和提醒绑定自有二级域名，并提供「自动使用系统代理」开关；
 * 3. 入房自动聚合全部连接方式并转为 9 位短码，切页/进桌面会话不断线；
 * 4. 紧凑型「9 位短码直连」并排收纳在标题栏/操作条右侧；
 * 5. 「房间成员」默认极简展示（昵称 + 状态 + 极速连接），点击「展开」才显示全部通道短码细节。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { recordConnect } from "../api/devices";
import {
  appendWaystationDeployLog,
  clearWaystationDeployLogs,
  decodeWaystationInvite,
  deleteWaystationDeployLog,
  encodeWaystationInvite,
  formatCode9,
  getWaystationRuntime,
  leaveWaystationRoom,
  loadWaystationConfig,
  loadWaystationDeployLogs,
  loadWaystationEnabled,
  parsePortOrNull,
  saveWaystationConfig,
  saveWaystationEnabled,
  subscribeWaystationEnabled,
  subscribeWaystationRuntime,
  syncWaystationRoom,
  waystationAutoConnect,
  waystationDeployCf,
  waystationLocalProfile,
  waystationResolveCode,
  type WaystationAttemptDto,
  type WaystationDeployLogRecord,
  type WaystationMemberDto,
  type WaystationPublishedEndpoint,
  type WaystationRuntimeState,
  type WaystationSavedConfig,
} from "../api/waystation";
import { AI_SELFHOST_DEPLOY_PROMPT } from "../ui/aiDeployPrompt";
import { t, useLocale } from "../i18n";
import { Switch } from "../ui/Switch";
import { loadAdvancedMode, subscribeAdvancedMode } from "../ui/advancedMode";
import { LearningGuide } from "./lab/LearningGuide";
import styles from "./Waystation.module.css";

const MANUAL_DEPLOY_COMMANDS = `cd workers/rd-waystation
npm install
npx wrangler login
npx wrangler deploy`;

export function Waystation() {
  const [locale] = useLocale();
  const [advancedMode, setAdvancedMode] = useState<boolean>(loadAdvancedMode);
  const [enabled, setEnabled] = useState<boolean>(loadWaystationEnabled);
  const [cfg, setCfg] = useState<WaystationSavedConfig>(loadWaystationConfig);
  const [defaultHostName, setDefaultHostName] = useState<string>("");
  const [runtime, setRuntime] = useState<WaystationRuntimeState>(getWaystationRuntime);
  const [busy, setBusy] = useState<boolean>(false);
  const [connectingPeer, setConnectingPeer] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState<string>("");
  const [notice, setNotice] = useState<{ kind: "info" | "ok" | "err"; text: string } | null>(null);
  const [lastAttempts, setLastAttempts] = useState<WaystationAttemptDto[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [expandedPeers, setExpandedPeers] = useState<Record<string, boolean>>({});

  // 部署空间站弹窗（自动 / 手动 双 Tab + 持久化日志）
  const [deployOpen, setDeployOpen] = useState<boolean>(false);
  const [deployTab, setDeployTab] = useState<"auto" | "manual">("auto");
  const [deployBusy, setDeployBusy] = useState<boolean>(false);
  const [deployNeedLogin, setDeployNeedLogin] = useState<boolean>(false);
  const [deployLogs, setDeployLogs] = useState<WaystationDeployLogRecord[]>(
    loadWaystationDeployLogs,
  );

  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;

  useEffect(() => subscribeAdvancedMode(setAdvancedMode), []);
  useEffect(() => subscribeWaystationEnabled(setEnabled), []);
  useEffect(() => subscribeWaystationRuntime(setRuntime), []);

  // 仅读取本机默认计算机名（collectEndpoints = false：零网络请求、不刷新配对码）
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    waystationLocalProfile(false, false)
      .then((profile) => {
        if (!alive) return;
        setDefaultHostName(profile.defaultNickname);
        setCfg((prev) => {
          if (prev.nickname.trim()) return prev;
          const next = { ...prev, nickname: profile.defaultNickname };
          saveWaystationConfig(next);
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [enabled]);

  const updateCfg = useCallback((patch: Partial<WaystationSavedConfig>) => {
    setCfg((prev) => {
      const next = { ...prev, ...patch };
      saveWaystationConfig(next);
      return next;
    });
  }, []);

  const syncNow = useCallback(
    async (forceRefreshLocal = false, overrideCfg?: WaystationSavedConfig) => {
      const c = overrideCfg ?? cfgRef.current;
      return syncWaystationRoom(
        { ...c, nickname: c.nickname.trim() || defaultHostName },
        forceRefreshLocal,
      );
    },
    [defaultHostName],
  );

  const handleJoin = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!cfg.serverHost.trim() || !cfg.roomId.trim()) {
        setNotice({ kind: "err", text: "请先填写服务器地址（Cloudflare 域名或 IP）和房间号" });
        return;
      }
      setBusy(true);
      setNotice({ kind: "info", text: "正在自动采集本机连接方式并进入房间…" });
      try {
        const res = await syncNow(true);
        setNotice({
          kind: "ok",
          text: `已进入房间「${res.roomId}」，当前共 ${res.members.filter((m) => m.online).length} 台设备在线`,
        });
      } catch (err) {
        setNotice({ kind: "err", text: err instanceof Error ? err.message : String(err) });
      } finally {
        setBusy(false);
      }
    },
    [cfg.roomId, cfg.serverHost, syncNow],
  );

  const handleLeave = useCallback(async () => {
    await leaveWaystationRoom();
    setNotice({ kind: "info", text: "已离开房间并标记为离线" });
  }, []);

  const handleToggleEnabled = useCallback(async () => {
    if (enabled && runtime.joined) {
      await leaveWaystationRoom();
    }
    saveWaystationEnabled(!enabled);
  }, [enabled, runtime.joined]);

  const handleCopyCode = useCallback((code9: string, label: string) => {
    const formatted = formatCode9(code9);
    navigator.clipboard?.writeText(code9).catch(() => undefined);
    setCopiedCode(code9);
    setNotice({ kind: "ok", text: `已复制「${label}」9 位短码：${formatted}` });
    window.setTimeout(() => setCopiedCode((cur) => (cur === code9 ? null : cur)), 1800);
  }, []);

  const handleAutoDeploy = useCallback(
    async (action: "deploy" | "login") => {
      if (deployBusy) return;
      setDeployBusy(true);
      setNotice({
        kind: "info",
        text:
          action === "login"
            ? "正在拉起 Cloudflare 登录授权，请在浏览器中确认…"
            : "正在本地执行 Cloudflare Workers 自动部署，请稍候…",
      });
      try {
        const res = await waystationDeployCf({
          action,
          useSystemProxy: cfg.useSystemProxy,
        });
        setDeployNeedLogin(res.needLogin);
        setDeployLogs(appendWaystationDeployLog(res));
        if (res.deployedUrl) {
          const hostOnly = res.deployedUrl.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
          updateCfg({ serverHost: hostOnly, serverPort: "443" });
        }
        setNotice({
          kind: res.ok ? "ok" : "err",
          text: res.summary,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setDeployLogs(
          appendWaystationDeployLog({
            ok: false,
            deployedUrl: null,
            needLogin: false,
            workerDir: "",
            log: msg,
            summary: msg,
          }),
        );
        setNotice({ kind: "err", text: msg });
      } finally {
        setDeployBusy(false);
      }
    },
    [cfg.useSystemProxy, deployBusy, updateCfg],
  );

  const connectMember = useCallback(
    async (
      member: WaystationMemberDto,
      opts?: { forcedScheme?: string; forcedCode9?: string },
    ) => {
      if (connectingPeer) return;
      setConnectingPeer(member.peerId);
      setLastAttempts([]);
      setNotice({
        kind: "info",
        text: opts?.forcedScheme
          ? `正在按指定通道连接「${member.nickname}」…`
          : `正在极速连接「${member.nickname}」（先出画面，后台自动测速热升级）…`,
      });
      try {
        const outcome = await waystationAutoConnect({
          nickname: member.nickname,
          pairCode: member.pairCode,
          endpoints: member.endpoints,
          forcedScheme: opts?.forcedScheme ?? null,
          forcedCode9: opts?.forcedCode9 ?? null,
        });
        setLastAttempts(outcome.attempts);
        if (outcome.ok && outcome.device) {
          recordConnect(outcome.device.id);
          setNotice({
            kind: "ok",
            text: `已通过「${outcome.winningLabel ?? outcome.winningScheme ?? "最优通道"}」连接 ${member.nickname}，正在打开桌面…`,
          });
          window.location.hash = `#/session/${outcome.device.id}`;
        } else {
          setNotice({ kind: "err", text: outcome.detail });
        }
      } catch (err) {
        setNotice({ kind: "err", text: err instanceof Error ? err.message : String(err) });
      } finally {
        setConnectingPeer(null);
      }
    },
    [connectingPeer],
  );

  const handleManualCodeConnect = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const digits = manualCode.replace(/\D/g, "");
      if (digits.length !== 9) {
        setNotice({ kind: "err", text: "请输入完整的 9 位数字短码" });
        return;
      }
      if (!cfg.serverHost.trim()) {
        setNotice({ kind: "err", text: "请先填写空间站服务器地址" });
        return;
      }
      setConnectingPeer("manual-code");
      setLastAttempts([]);
      setNotice({ kind: "info", text: `正在向空间站查询短码 ${formatCode9(digits)}…` });
      try {
        const entry = await waystationResolveCode({
          serverHost: cfg.serverHost,
          serverPort: parsePortOrNull(cfg.serverPort),
          code9: digits,
          token: cfg.token,
          roomSecret: cfg.roomSecret,
          useSystemProxy: cfg.useSystemProxy,
        });
        const ep: WaystationPublishedEndpoint = {
          scheme: entry.scheme,
          label: entry.label,
          target: entry.target,
          shortCode9: entry.code9,
          meta: entry.meta,
        };
        const outcome = await waystationAutoConnect({
          nickname: entry.nickname,
          pairCode: entry.pairCode,
          endpoints: [ep],
          forcedScheme: entry.scheme,
          forcedCode9: entry.code9,
        });
        setLastAttempts(outcome.attempts);
        if (outcome.ok && outcome.device) {
          recordConnect(outcome.device.id);
          setNotice({
            kind: "ok",
            text: `已按短码 ${formatCode9(digits)}（${entry.label}）连接 ${entry.nickname}`,
          });
          window.location.hash = `#/session/${outcome.device.id}`;
        } else {
          setNotice({ kind: "err", text: outcome.detail });
        }
      } catch (err) {
        setNotice({ kind: "err", text: err instanceof Error ? err.message : String(err) });
      } finally {
        setConnectingPeer(null);
      }
    },
    [cfg.roomSecret, cfg.serverHost, cfg.serverPort, cfg.token, cfg.useSystemProxy, manualCode],
  );

  const toggleMemberExpand = useCallback((peerId: string) => {
    setExpandedPeers((prev) => ({ ...prev, [peerId]: !prev[peerId] }));
  }, []);

  const { joined, snapshot } = runtime;
  const selfMember = snapshot?.members.find((m) => m.peerId === snapshot.selfPeerId) ?? null;
  const selfLanTarget = selfMember?.endpoints.find((e) => e.scheme === "lan")?.target ?? "";
  // 前端二级去重兜底：除后端按物理 MAC 稳定 peerId 去重外，自动折叠同一物理机历史残留的重复条目
  const otherMembers = (() => {
    const sorted = (snapshot?.members ?? [])
      .filter((m) => {
        if (m.peerId === snapshot?.selfPeerId) return false;
        // 过滤掉与本机完全相同昵称 + 相同局域网 IP 的历史残留自己
        if (
          selfMember &&
          !m.online &&
          m.nickname === selfMember.nickname &&
          selfLanTarget &&
          m.endpoints.some((e) => e.scheme === "lan" && e.target === selfLanTarget)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeenMs - a.lastSeenMs);
    const seen = new Set<string>();
    const out: WaystationMemberDto[] = [];
    for (const m of sorted) {
      const lan = m.endpoints.find((e) => e.scheme === "lan")?.target ?? "";
      const dedupKey = lan
        ? `lan:${m.os}:${m.nickname.trim().toLowerCase()}:${lan}`
        : `peer:${m.peerId}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      out.push(m);
    }
    return out;
  })();

  const isWorkersDevHost = cfg.serverHost.toLowerCase().includes(".workers.dev");

  const compactCodeForm = (
    <form className={styles.manualBar} onSubmit={handleManualCodeConnect}>
      <input
        aria-label="输入 9 位数字短码"
        className={`${styles.input} ${styles.inputMono} ${styles.manualInput}`}
        value={manualCode}
        onChange={(e) => setManualCode(e.currentTarget.value)}
        placeholder="9 位短码手动切通道"
        spellCheck={false}
      />
      <button
        type="submit"
        className={`${styles.secondaryBtn} ${styles.compactBtn}`}
        disabled={Boolean(connectingPeer) || manualCode.replace(/\D/g, "").length !== 9}
      >
        {connectingPeer === "manual-code" ? "连接中…" : "按短码直连"}
      </button>
    </form>
  );

  if (!enabled) {
    return (
      <main className={styles.page}>
        <div className={styles.disabledBox}>
          <h1 className={styles.title}>空间站已关闭</h1>
          <p className={styles.subtitle}>
            当前软件未启用《空间站》房间功能，不产生任何后台心跳或网络请求；原有设备连接与实验室功能不受影响。
            也可随时在「设置 → 常规与外观」中重新开启。
          </p>
          <button type="button" className={styles.primaryBtn} onClick={handleToggleEnabled}>
            开启空间站
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titleGroup}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>空间站</h1>
            <span
              className={
                joined ? `${styles.statusPill} ${styles.statusPillOnline}` : styles.statusPill
              }
            >
              <span className={joined ? `${styles.dot} ${styles.dotOnline}` : styles.dot} />
              {joined && snapshot ? `已上线 · 房间 ${snapshot.roomId}` : "未加入房间"}
            </span>
          </div>
          <p className={styles.subtitle}>
            你的专属远程房间 · 自动聚合多通道 9 位短码 · 双击好友零输入极速直连
          </p>
        </div>
        <div className={styles.headerActions}>
          <div className={styles.proxyToggle} title="开启后自动读取 Windows 系统代理访问公网空间站（局域网地址自动免代理）">
            <span>系统代理</span>
            <Switch
              checked={cfg.useSystemProxy}
              onChange={(next) => updateCfg({ useSystemProxy: next })}
              label="自动使用系统代理"
            />
          </div>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => setDeployOpen(true)}
          >
            {t("waystation.deploy_btn", locale)}
          </button>
          {joined && (
            <>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  const active = getWaystationRuntime().activeConfig ?? cfg;
                  const invite = encodeWaystationInvite(active);
                  void navigator.clipboard
                    ?.writeText(invite)
                    .then(() =>
                      setNotice({
                        kind: "ok",
                        text: `已复制空间站加密分享口令（房间 ${active.roomId}），发给对方粘贴即可一键入房`,
                      }),
                    )
                    .catch(() =>
                      setNotice({
                        kind: "ok",
                        text: `房间分享口令：${invite}`,
                      }),
                    );
                }}
              >
                分享房间口令
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  syncNow(true)
                    .then(() => setNotice({ kind: "ok", text: "已刷新本机通道与房间成员" }))
                    .catch((e) =>
                      setNotice({ kind: "err", text: e instanceof Error ? e.message : String(e) }),
                    )
                    .finally(() => setBusy(false));
                }}
              >
                刷新通道
              </button>
              <button type="button" className={styles.dangerBtn} onClick={handleLeave}>
                离开房间
              </button>
            </>
          )}
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={handleToggleEnabled}
            title="可随时关闭空间站功能，不影响原有远控功能"
          >
            停用
          </button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className={
            notice.kind === "ok"
              ? `${styles.notice} ${styles.noticeOk}`
              : notice.kind === "err"
                ? `${styles.notice} ${styles.noticeErr}`
                : styles.notice
          }
        >
          {notice.text}
        </div>
      )}

      {/* 1. 入房配置区 */}
      {!joined && (
        <section className={styles.card} aria-label="进入空间站房间">
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>进入我的房间</h2>
              <span className={styles.hint}>
                支持 Cloudflare 免费域名（端口 443）或自建 IP:端口
              </span>
            </div>
            {compactCodeForm}
          </div>
          <div
            style={{
              display: "flex",
              gap: 8,
              alignItems: "center",
              marginBottom: 12,
              padding: "8px 10px",
              borderRadius: 8,
              background: "rgba(56, 189, 248, 0.08)",
              border: "1px solid rgba(56, 189, 248, 0.24)",
            }}
          >
            <input
              type="text"
              className={`${styles.input} ${styles.inputMono}`}
              style={{ flex: 1, margin: 0 }}
              placeholder="粘贴对方分享的空间站加密口令（RD-STATION-v1:...），自动解析无需打字"
              onChange={(e) => {
                const parsed = decodeWaystationInvite(e.currentTarget.value);
                if (parsed) {
                  const nextCfg = { ...cfg, ...parsed };
                  setCfg(nextCfg);
                  saveWaystationConfig(nextCfg);
                  e.currentTarget.value = "";
                  setNotice({
                    kind: "ok",
                    text: `已解析空间站口令（房间 ${nextCfg.roomId} @ ${nextCfg.serverHost}），正在进入…`,
                  });
                  setBusy(true);
                  void syncWaystationRoom(nextCfg, true)
                    .then(() => setNotice({ kind: "ok", text: `已一键进入空间站房间「${nextCfg.roomId}」` }))
                    .catch((err) =>
                      setNotice({ kind: "err", text: err instanceof Error ? err.message : String(err) }),
                    )
                    .finally(() => setBusy(false));
                }
              }}
            />
          </div>
          <form onSubmit={handleJoin}>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span className={styles.label}>服务器地址（域名或 IP）</span>
                <input
                  className={`${styles.input} ${styles.inputMono}`}
                  value={cfg.serverHost}
                  onChange={(e) => updateCfg({ serverHost: e.currentTarget.value })}
                  placeholder="ws.你的域名.com 或 rd-waystation.xxx.workers.dev"
                  spellCheck={false}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.label}>端口</span>
                <input
                  className={`${styles.input} ${styles.inputMono}`}
                  value={cfg.serverPort}
                  onChange={(e) => updateCfg({ serverPort: e.currentTarget.value })}
                  placeholder="443"
                  spellCheck={false}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.label}>房间号</span>
                <input
                  className={styles.input}
                  value={cfg.roomId}
                  onChange={(e) => updateCfg({ roomId: e.currentTarget.value })}
                  placeholder="例如 my-home 或 8888"
                  spellCheck={false}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.label}>我的昵称（默认计算机名）</span>
                <input
                  className={styles.input}
                  value={cfg.nickname}
                  onChange={(e) => updateCfg({ nickname: e.currentTarget.value })}
                  placeholder={defaultHostName || "本机计算机名"}
                />
              </label>
            </div>

            {isWorkersDevHost && (
              <div className={styles.warnBanner} style={{ marginTop: 10 }}>
                提示：你当前使用的是 <code>*.workers.dev</code> 域名，在国内无代理环境可能连接超时。建议开启上方「系统代理」，或在 Cloudflare Workers 绑定自己的二级域名（如 <code>ws.你的域名.com</code>）实现免代理直连。
              </div>
            )}

            <div className={styles.joinFooterBar}>
              <div className={styles.rowActions}>
                <button type="submit" className={styles.primaryBtn} disabled={busy}>
                  {busy ? t("waystation.joining_btn", locale) : t("waystation.join_btn", locale)}
                </button>
              </div>
            </div>
          </form>

          <details className={styles.details}>
            <summary>可选安全项（服务端访问令牌 / 房间口令）</summary>
            <div className={styles.formGrid} style={{ marginTop: 10 }}>
              <label className={styles.field}>
                <span className={styles.label}>服务端访问令牌（可选）</span>
                <input
                  className={`${styles.input} ${styles.inputMono}`}
                  type="password"
                  value={cfg.token}
                  onChange={(e) => updateCfg({ token: e.currentTarget.value })}
                  placeholder="若服务端设置了 WAYSTATION_TOKEN"
                />
              </label>
              <div />
              <label className={styles.field}>
                <span className={styles.label}>房间口令（可选）</span>
                <input
                  className={styles.input}
                  type="password"
                  value={cfg.roomSecret}
                  onChange={(e) => updateCfg({ roomSecret: e.currentTarget.value })}
                  placeholder="首个设口令者自动锁定该房间"
                />
              </label>
            </div>
          </details>
        </section>
      )}

      {/* 2. 本机在线名片与自动生成的 9 位短码 */}
      {joined && selfMember && (
        <section className={styles.selfBar} aria-label="本机在线名片与 9 位短码">
          <div className={styles.selfTop}>
            <div className={styles.selfIdentity}>
              <span className={`${styles.dot} ${styles.dotOnline}`} />
              <strong>我已上线</strong>
              <input
                aria-label="修改我的房间昵称"
                className={styles.nicknameInput}
                value={cfg.nickname}
                onChange={(e) => updateCfg({ nickname: e.currentTarget.value })}
                onBlur={() => {
                  syncNow(false).catch(() => undefined);
                }}
              />
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  syncNow(false)
                    .then(() => setNotice({ kind: "ok", text: "昵称已同步到房间" }))
                    .catch(() => undefined);
                }}
              >
                保存昵称
              </button>
            </div>
            <span className={styles.hint}>
              点击下方任意 9 位短码即可复制给好友手动切换通道
            </span>
          </div>

          <div className={styles.codeList}>
            {selfMember.endpoints.length === 0 ? (
              <span className={styles.hint}>当前以纯控制端在线（未检测到本机被控通道）</span>
            ) : (
              selfMember.endpoints.map((ep) => (
                <button
                  key={`${ep.scheme}-${ep.shortCode9}`}
                  type="button"
                  className={styles.codeChip}
                  onClick={() => handleCopyCode(ep.shortCode9, ep.label)}
                  title={`点击复制 ${ep.label} 9 位短码`}
                >
                  <span className={styles.codeScheme}>{ep.label}</span>
                  <span className={styles.codeDigits}>{formatCode9(ep.shortCode9)}</span>
                  <span className={styles.hint}>
                    {copiedCode === ep.shortCode9 ? "已复制" : "复制"}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>
      )}

      {/* 3. 房间在线成员（默认极简，只留「极速连接」，点击「展开」显示全部通道短码） */}
      {joined && (
        <section className={styles.card} aria-label="房间成员列表">
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>
                {t("waystation.members_title", locale)}（{otherMembers.filter((m) => m.online).length} 在线 / {otherMembers.length} 总计）
              </h2>
              <span className={styles.hint}>
                双击卡片或点「极速连接」自动走最快通道（失败自动切换）
              </span>
            </div>
            {compactCodeForm}
          </div>

          {otherMembers.length === 0 ? (
            <p className={styles.subtitle}>
              房间「{snapshot?.roomId}」目前只有你一台设备在线。在另一台电脑或手机输入相同服务器与房间号即可出现。
            </p>
          ) : (
            <div className={styles.membersGrid}>
              {otherMembers.map((member) => {
                const isConnecting = connectingPeer === member.peerId;
                const isExpanded = Boolean(expandedPeers[member.peerId]);
                return (
                  <article
                    key={member.peerId}
                    className={
                      member.online
                        ? `${styles.memberCard} ${styles.memberCardOnline}`
                        : `${styles.memberCard} ${styles.memberCardOffline}`
                    }
                    onDoubleClick={() => {
                      if (member.online) void connectMember(member);
                    }}
                    title={member.online ? "双击自动极速连接" : "对方当前离线"}
                  >
                    <div className={styles.memberHead}>
                      <div className={styles.memberName}>
                        <span
                          className={
                            member.online ? `${styles.dot} ${styles.dotOnline}` : styles.dot
                          }
                        />
                        <span>{member.nickname}</span>
                      </div>
                      <span className={styles.memberMeta}>
                        {member.online ? "上线" : "离线"} · {member.os}
                      </span>
                    </div>

                    {isExpanded && (
                      <div className={styles.codeList}>
                        {member.endpoints.length === 0 ? (
                          <span className={styles.hint}>暂无可用通道</span>
                        ) : (
                          member.endpoints.map((ep) => (
                            <button
                              key={`${member.peerId}-${ep.scheme}-${ep.shortCode9}`}
                              type="button"
                              className={styles.codeChip}
                              disabled={!member.online || Boolean(connectingPeer)}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                void connectMember(member, {
                                  forcedScheme: ep.scheme,
                                  forcedCode9: ep.shortCode9,
                                });
                              }}
                              title={`手动指定走「${ep.label}」连接（短码 ${formatCode9(ep.shortCode9)}）`}
                            >
                              <span className={styles.codeScheme}>{ep.label}</span>
                              <span className={styles.codeDigits}>
                                {formatCode9(ep.shortCode9)}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}

                    <div className={styles.memberFooter}>
                      <span className={styles.hint}>
                        {member.online
                          ? `${member.endpoints.length} 条通道就绪`
                          : "等待对方上线"}
                      </span>
                      <div className={styles.memberActions}>
                        <button
                          type="button"
                          className={styles.expandBtn}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            toggleMemberExpand(member.peerId);
                          }}
                        >
                          {isExpanded ? "收起" : "展开"}
                        </button>
                        <button
                          type="button"
                          className={styles.primaryBtn}
                          disabled={!member.online || Boolean(connectingPeer)}
                          onClick={() => void connectMember(member)}
                        >
                          {isConnecting ? "连接中…" : "极速连接"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {lastAttempts.length > 0 && (
            <div className={styles.codeList} aria-label="最近连接尝试记录">
              {lastAttempts.map((a, idx) => (
                <span
                  key={`${a.scheme}-${idx}`}
                  className={styles.statusPill}
                  style={{
                    borderColor: a.ok ? "rgb(70 209 126 / 45%)" : "rgb(239 111 111 / 40%)",
                    color: a.ok ? "var(--rd-ok)" : "var(--rd-err)",
                  }}
                >
                  {a.label}
                  {a.probeRttMs !== null ? ` (${a.probeRttMs.toFixed(1)}ms)` : ""} ·{" "}
                  {a.ok ? "成功" : "已切换"}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {advancedMode && (
        <section aria-label="空间站开发者教学说明">
          <LearningGuide kind="waystation" />
        </section>
      )}

      {/* 4. 专属「部署空间站」弹窗（自动 / 手动 双 Tab + 持久化日志查看与删除） */}
      {deployOpen && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label="部署空间站向导"
          onClick={() => setDeployOpen(false)}
        >
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h2 className={styles.cardTitle}>部署你的免费 Cloudflare 空间站</h2>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setDeployOpen(false)}
              >
                关闭
              </button>
            </div>

            <div className={styles.warnBanner}>
              提醒：部署生成的默认 <code>*.workers.dev</code> 域名在国内无代理环境容易超时，强烈建议在 Cloudflare Dashboard → Workers → Domains &amp; Routes 绑定自己的二级域名（如 <code>ws.你的域名.com</code>），即可免代理稳定直连。
            </div>

            <div className={styles.tabBar} role="tablist" aria-label="部署方式">
              <button
                type="button"
                role="tab"
                aria-selected={deployTab === "auto"}
                className={
                  deployTab === "auto"
                    ? `${styles.tabBtn} ${styles.tabBtnActive}`
                    : styles.tabBtn
                }
                onClick={() => setDeployTab("auto")}
              >
                自动部署（本地终端执行）
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deployTab === "manual"}
                className={
                  deployTab === "manual"
                    ? `${styles.tabBtn} ${styles.tabBtnActive}`
                    : styles.tabBtn
                }
                onClick={() => setDeployTab("manual")}
              >
                手动部署（自敲命令）
              </button>
            </div>

            {deployTab === "auto" ? (
              <>
                <p className={styles.subtitle}>
                  自动在本地定位 <code>workers/rd-waystation</code> 并执行依赖安装与{" "}
                  <code>wrangler deploy</code>，自动识别返回的 Workers 地址回填并保存完整日志。
                </p>
                <div className={styles.rowActions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={deployBusy}
                    onClick={() => void handleAutoDeploy("deploy")}
                  >
                    {deployBusy ? "正在执行自动部署…" : "一键自动部署"}
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={deployBusy}
                    onClick={() => void handleAutoDeploy("login")}
                  >
                    {deployNeedLogin ? "去登录 Cloudflare（需授权）" : "登录 Cloudflare"}
                  </button>
                  {deployLogs.length > 0 && (
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      onClick={() => setDeployLogs(clearWaystationDeployLogs())}
                    >
                      清空全部日志
                    </button>
                  )}
                </div>

                <div className={styles.logList}>
                  {deployLogs.length === 0 ? (
                    <span className={styles.hint}>暂无部署日志，点击「一键自动部署」开始。</span>
                  ) : (
                    deployLogs.map((item) => (
                      <div key={item.id} className={styles.logItem}>
                        <div className={styles.logItemHead}>
                          <span
                            style={{
                              color: item.ok ? "var(--rd-ok)" : "var(--rd-err)",
                              fontWeight: 600,
                              fontSize: "var(--rd-fs-dim)",
                            }}
                          >
                            {item.ok ? "部署成功" : "执行失败"} ·{" "}
                            {new Date(item.createdAt).toLocaleString()}
                          </span>
                          <div className={styles.memberActions}>
                            {item.deployedUrl && (
                              <button
                                type="button"
                                className={styles.expandBtn}
                                onClick={() => {
                                  const hostOnly = item.deployedUrl!
                                    .replace(/^https?:\/\//i, "")
                                    .replace(/\/+$/, "");
                                  updateCfg({ serverHost: hostOnly, serverPort: "443" });
                                  setNotice({
                                    kind: "ok",
                                    text: `已填入空间站地址：${hostOnly}`,
                                  });
                                }}
                              >
                                使用此地址
                              </button>
                            )}
                            <button
                              type="button"
                              className={styles.expandBtn}
                              onClick={() =>
                                setDeployLogs(deleteWaystationDeployLog(item.id))
                              }
                            >
                              删除日志
                            </button>
                          </div>
                        </div>
                        <span className={styles.hint}>{item.summary}</span>
                        <pre className={styles.pre}>{item.log}</pre>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <>
                <p className={styles.subtitle}>
                  如果你更习惯自己控制终端，请在项目根目录依次执行以下 4 条命令（免费版 Cloudflare 账号即可，0 元零 VPS）：
                </p>
                <pre className={styles.pre}>{MANUAL_DEPLOY_COMMANDS}</pre>
                <div className={styles.rowActions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => {
                      navigator.clipboard?.writeText(MANUAL_DEPLOY_COMMANDS).catch(() => undefined);
                      setNotice({ kind: "ok", text: "已复制手动部署命令" });
                    }}
                  >
                    复制全部命令
                  </button>
                  <button
                    type="button"
                    className={styles.ghostBtn}
                    onClick={() => {
                      navigator.clipboard?.writeText(AI_SELFHOST_DEPLOY_PROMPT).catch(() => undefined);
                      setNotice({
                        kind: "ok",
                        text: "已复制 AI 自动部署提示词，可粘贴给 Claude Code / Codex / Cursor",
                      });
                    }}
                  >
                    复制 AI 部署提示词
                  </button>
                </div>
                <p className={styles.hint}>
                  部署成功后，将输出的 <code>https://rd-waystation.xxx.workers.dev</code>（或你在 Cloudflare 绑定的自定义二级域名）填入服务器地址即可。
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
