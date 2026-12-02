/**
 * 《中间站》（Waystation）页面：
 *
 * 与「方案实验室」完全分离的日常极简房间化远控入口：
 * 1. 输入服务器地址（Cloudflare Workers 免费域名或自建 IP）、端口、房间号即可入房；
 * 2. 默认取本机计算机名，可随时自定义昵称，入房后自动呈「上线」状态；
 * 3. 自动采集本机所有连接方式（LAN / rd-iroh / rd-p2p / 自建中转 9 位 ID / EasyTier），
 *    统一转换为易复制的 9 位数字短码展示在个人名片下；
 * 4. 双击房间内任意在线成员 → 零输入自动测速、最快通道优先、失败自动无缝切换直达完整桌面；
 * 5. 支持输入任意 9 位数字短码手动切换指定通道；
 * 6. 搭建者/用户可随时关闭《中间站》功能，零后台开销、不影响原有设备页与实验室。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { recordConnect } from "../api/devices";
import {
  formatCode9,
  loadWaystationConfig,
  loadWaystationEnabled,
  parsePortOrNull,
  saveWaystationConfig,
  saveWaystationEnabled,
  subscribeWaystationEnabled,
  waystationAutoConnect,
  waystationLeave,
  waystationLocalProfile,
  waystationResolveCode,
  waystationSync,
  type WaystationAttemptDto,
  type WaystationMemberDto,
  type WaystationPublishedEndpoint,
  type WaystationRoomSnapshotDto,
  type WaystationSavedConfig,
} from "../api/waystation";
import styles from "./Waystation.module.css";

const HEARTBEAT_MS = 15_000;

export function Waystation() {
  const [enabled, setEnabled] = useState<boolean>(loadWaystationEnabled);
  const [cfg, setCfg] = useState<WaystationSavedConfig>(loadWaystationConfig);
  const [defaultHostName, setDefaultHostName] = useState<string>("");
  const [joined, setJoined] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [connectingPeer, setConnectingPeer] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<WaystationRoomSnapshotDto | null>(null);
  const [manualCode, setManualCode] = useState<string>("");
  const [notice, setNotice] = useState<{ kind: "info" | "ok" | "err"; text: string } | null>(null);
  const [lastAttempts, setLastAttempts] = useState<WaystationAttemptDto[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;

  useEffect(() => subscribeWaystationEnabled(setEnabled), []);

  // 读取本机默认计算机名（仅作默认昵称占位，不触发网络请求）
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    waystationLocalProfile(false)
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
      const res = await waystationSync({
        serverHost: c.serverHost,
        serverPort: parsePortOrNull(c.serverPort),
        roomId: c.roomId,
        nickname: c.nickname || defaultHostName,
        token: c.token,
        roomSecret: c.roomSecret,
        forceRefreshLocal,
      });
      setSnapshot(res);
      return res;
    },
    [defaultHostName],
  );

  // 入房后每 15 秒自动心跳同步，维持「上线」状态并刷新成员列表
  useEffect(() => {
    if (!enabled || !joined) return;
    const timer = window.setInterval(() => {
      syncNow(false).catch(() => undefined);
    }, HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [enabled, joined, syncNow]);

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
        setJoined(true);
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
    setJoined(false);
    try {
      if (cfg.serverHost.trim() && cfg.roomId.trim()) {
        await waystationLeave({
          serverHost: cfg.serverHost,
          serverPort: parsePortOrNull(cfg.serverPort),
          roomId: cfg.roomId,
          token: cfg.token,
        });
      }
    } catch {
      // 离房失败不阻塞 UI
    }
    setSnapshot(null);
    setNotice({ kind: "info", text: "已离开房间并标记为离线" });
  }, [cfg.roomId, cfg.serverHost, cfg.serverPort, cfg.token]);

  const handleToggleEnabled = useCallback(async () => {
    if (enabled && joined) {
      await handleLeave();
    }
    saveWaystationEnabled(!enabled);
  }, [enabled, handleLeave, joined]);

  const handleCopyCode = useCallback((code9: string, label: string) => {
    const formatted = formatCode9(code9);
    navigator.clipboard?.writeText(code9).catch(() => undefined);
    setCopiedCode(code9);
    setNotice({ kind: "ok", text: `已复制「${label}」9 位短码：${formatted}` });
    window.setTimeout(() => setCopiedCode((cur) => (cur === code9 ? null : cur)), 1800);
  }, []);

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
          : `正在自动测速并连接「${member.nickname}」（最快优先，失败自动切换）…`,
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
        setNotice({ kind: "err", text: "请先填写中间站服务器地址" });
        return;
      }
      setConnectingPeer("manual-code");
      setLastAttempts([]);
      setNotice({ kind: "info", text: `正在向中间站查询短码 ${formatCode9(digits)}…` });
      try {
        const entry = await waystationResolveCode({
          serverHost: cfg.serverHost,
          serverPort: parsePortOrNull(cfg.serverPort),
          code9: digits,
          token: cfg.token,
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
    [cfg.serverHost, cfg.serverPort, cfg.token, manualCode],
  );

  const selfMember = snapshot?.members.find((m) => m.peerId === snapshot.selfPeerId) ?? null;
  const otherMembers = (snapshot?.members ?? [])
    .filter((m) => m.peerId !== snapshot?.selfPeerId)
    .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeenMs - a.lastSeenMs);

  if (!enabled) {
    return (
      <main className={styles.page}>
        <div className={styles.disabledBox}>
          <h1 className={styles.title}>中间站已关闭</h1>
          <p className={styles.subtitle}>
            当前软件未启用《中间站》房间功能，不产生任何后台心跳或网络请求；原有设备连接与实验室功能不受影响。
          </p>
          <button type="button" className={styles.primaryBtn} onClick={handleToggleEnabled}>
            开启中间站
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
            <h1 className={styles.title}>中间站</h1>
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
            你的专属远程房间 · 自动聚合多通道 9 位短码 · 双击好友零输入极速直连（支持 Cloudflare 免费零 VPS 部署）
          </p>
        </div>
        <div className={styles.headerActions}>
          {joined && (
            <>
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
            title="可随时关闭中间站功能，不影响原有远控功能"
          >
            停用中间站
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
        <section className={styles.card} aria-label="进入中间站房间">
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>进入我的房间</h2>
            <span className={styles.hint}>
              支持 Cloudflare Workers 免费域名（端口 443）或自建 IP:端口
            </span>
          </div>
          <form onSubmit={handleJoin}>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span className={styles.label}>服务器地址（域名或 IP）</span>
                <input
                  className={`${styles.input} ${styles.inputMono}`}
                  value={cfg.serverHost}
                  onChange={(e) => updateCfg({ serverHost: e.currentTarget.value })}
                  placeholder="rd-waystation.xxx.workers.dev 或 192.168.1.10"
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

            <div className={styles.rowActions} style={{ marginTop: 12 }}>
              <button type="submit" className={styles.primaryBtn} disabled={busy}>
                {busy ? "正在采集通道并入房…" : "进入房间并自动上线"}
              </button>
            </div>
          </form>

          <details className={styles.details}>
            <summary>可选安全项（服务端访问令牌 / 房间口令）与 Cloudflare 免费部署指南</summary>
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
            <pre className={styles.pre}>
{`# 0 元零 VPS：3 步部署到 Cloudflare Workers 免费版（SQLite Durable Objects）
cd workers/rd-waystation
npm install
npx wrangler login && npx wrangler deploy
# 部署完成后将输出的 https://rd-waystation.<你的子域>.workers.dev 填入上方即可`}
            </pre>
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
              以下 9 位短码已自动同步至房间，点击任意短码即可复制给好友手动切换通道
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

      {/* 3. 房间在线成员（双击零输入自动极速连接） */}
      {joined && (
        <section className={styles.card} aria-label="房间成员列表">
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              房间成员（{otherMembers.filter((m) => m.online).length} 在线 / {otherMembers.length} 总计）
            </h2>
            <span className={styles.hint}>
              双击任意在线成员卡片，无需输入任何信息，自动测速并连接最快通道（失败自动切换）
            </span>
          </div>

          {otherMembers.length === 0 ? (
            <p className={styles.subtitle}>
              房间「{snapshot?.roomId}」目前只有你一台设备在线。在另一台电脑或手机输入相同服务器与房间号即可出现。
            </p>
          ) : (
            <div className={styles.membersGrid}>
              {otherMembers.map((member) => {
                const isConnecting = connectingPeer === member.peerId;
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

                    <div className={styles.codeList}>
                      {member.endpoints.map((ep) => (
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
                          <span className={styles.codeDigits}>{formatCode9(ep.shortCode9)}</span>
                        </button>
                      ))}
                    </div>

                    <div className={styles.memberFooter}>
                      <span className={styles.hint}>
                        {member.online ? "双击卡片自动选最快通道" : "等待对方上线"}
                      </span>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        disabled={!member.online || Boolean(connectingPeer)}
                        onClick={() => void connectMember(member)}
                      >
                        {isConnecting ? "正在自动连接…" : "极速连接"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 4. 9 位数字短码手动切换通道 */}
      <section className={styles.card} aria-label="9 位短码手动切换通道">
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>9 位短码手动切换通道</h2>
          <span className={styles.hint}>
            粘贴对方分享的任意 9 位数字短码，绕过自动选路、精准走指定通道连接
          </span>
        </div>
        <form className={styles.manualBar} onSubmit={handleManualCodeConnect}>
          <input
            aria-label="输入 9 位数字短码"
            className={`${styles.input} ${styles.inputMono} ${styles.manualInput}`}
            value={manualCode}
            onChange={(e) => setManualCode(e.currentTarget.value)}
            placeholder="输入 9 位短码，如 829 301 456"
            spellCheck={false}
          />
          <button
            type="submit"
            className={styles.primaryBtn}
            disabled={Boolean(connectingPeer) || manualCode.replace(/\D/g, "").length !== 9}
          >
            {connectingPeer === "manual-code" ? "正在连接…" : "按短码直连"}
          </button>
        </form>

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
    </main>
  );
}
