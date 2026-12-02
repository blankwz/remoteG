/**
 * 后台隔离沙箱页（#/sandbox）：独立会话 / 轻量级 VM 管理。
 *
 * 解决“B 电脑控制 A 电脑软件时抢占物理鼠标与焦点”的根本问题：
 * 支持 Docker 隔离桌面、Windows 独立多会话、macOS Parallels Desktop 与 UTM VM。
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  sandboxAction,
  sandboxCreate,
  sandboxList,
  sandboxPresets,
  sandboxProbe,
  type BackendProbe,
  type DockerPreset,
  type SandboxActionKind,
  type SandboxBackendKind,
  type SandboxInstance,
  type SandboxStatus,
} from "../api/sandbox";
import styles from "./Sandbox.module.css";

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function backendLabel(kind: SandboxBackendKind): string {
  switch (kind) {
    case "docker":
      return "Docker";
    case "win_session":
      return "Win 独立会话";
    case "parallels":
      return "Parallels VM";
    case "utm":
      return "UTM VM";
  }
}

function statusLabel(s: SandboxStatus): string {
  switch (s) {
    case "running":
      return "运行中";
    case "stopped":
      return "已停止";
    case "paused":
      return "已暂停 / 断开";
    case "unknown":
      return "未知";
  }
}

function statusBadgeClass(s: SandboxStatus): string {
  if (s === "running") return `${styles.badge} ${styles.badgeReady}`;
  if (s === "paused") return `${styles.badge} ${styles.badgeWarn}`;
  return `${styles.badge} ${styles.badgeMuted}`;
}

export function Sandbox() {
  const [probes, setProbes] = useState<BackendProbe[]>([]);
  const [instances, setInstances] = useState<SandboxInstance[]>([]);
  const [presets, setPresets] = useState<DockerPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cmdPreview, setCmdPreview] = useState<string | null>(null);

  // 新建表单状态
  const [createMode, setCreateMode] = useState<"docker" | "win_session">("docker");
  const [name, setName] = useState("work-01");
  const [presetId, setPresetId] = useState("ubuntu-xfce");
  const [customImage, setCustomImage] = useState("");
  const [webPort, setWebPort] = useState("3000");
  const [agentPort, setAgentPort] = useState("21119");
  const [memoryMb, setMemoryMb] = useState("2048");
  const [winUsername, setWinUsername] = useState("rd_sandbox");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, list, pre] = await Promise.all([
        sandboxProbe(),
        sandboxList(),
        sandboxPresets(),
      ]);
      setProbes(p);
      setInstances(list);
      setPresets(pre);
    } catch (e) {
      setError(`探测后台沙箱环境失败：${errText(e)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handlePresetChange = (nextId: string) => {
    setPresetId(nextId);
    const found = presets.find((p) => p.id === nextId);
    if (found) {
      setWebPort(String(found.defaultWebPort));
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    setCmdPreview(null);

    try {
      if (createMode === "docker") {
        const selectedPreset = presets.find((p) => p.id === presetId);
        const image =
          presetId === "custom"
            ? customImage.trim()
            : (selectedPreset?.image ?? "lscr.io/linuxserver/webtop:ubuntu-xfce");
        const parsedWebPort = Number(webPort) || 3000;
        const parsedAgentPort = agentPort.trim() ? Number(agentPort) : undefined;
        const parsedMem = Number(memoryMb) || 2048;

        const res = await sandboxCreate({
          backend: "docker",
          name: name.trim(),
          image,
          webPort: parsedWebPort,
          agentPort: parsedAgentPort,
          memoryMb: parsedMem,
          shmMb: 1024,
        });
        if (res.commandPreview) setCmdPreview(res.commandPreview);
        if (res.ok) {
          setNotice(res.message);
          await refresh();
        } else {
          setError(res.message);
        }
      } else {
        const parsedAgentPort = Number(agentPort) || 21119;
        const res = await sandboxCreate({
          backend: "win_session",
          name: name.trim(),
          agentPort: parsedAgentPort,
          winUsername: winUsername.trim() || undefined,
        });
        if (res.commandPreview) setCmdPreview(res.commandPreview);
        if (res.ok) {
          setNotice(res.message);
        } else {
          setError(res.message);
        }
      }
    } catch (err) {
      setError(`创建失败：${errText(err)}`);
    } finally {
      setCreating(false);
    }
  };

  const handleAction = async (inst: SandboxInstance, act: SandboxActionKind) => {
    setBusyId(inst.id);
    setError(null);
    setNotice(null);
    try {
      const res = await sandboxAction(inst.backend, inst.id, act);
      if (res.ok) {
        setNotice(res.message);
        await refresh();
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(`操作失败：${errText(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`已复制${label}：${text}`);
    } catch {
      setNotice(`${label}：${text}`);
    }
  };

  const handleOpenWeb = async (url: string) => {
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>后台隔离沙箱（独立会话 / 轻量级 VM）</h1>
            <p className={styles.subtitle}>
              为被控软件提供独立的桌面、光标与键盘焦点——另一台电脑在后台操控时，本机主桌面零干扰、不抢鼠标。
            </p>
          </div>
          <button
            type="button"
            className={styles.btn}
            onClick={() => void refresh()}
            disabled={loading}
          >
            {loading ? "探测中..." : "刷新状态"}
          </button>
        </header>

        {notice && <div className={styles.notice}>{notice}</div>}
        {error && <div className={styles.errorBox}>{error}</div>}

        {/* 1. 四大隔离引擎状态 */}
        <section>
          <h2 className={styles.sectionTitle}>1. 本机隔离引擎探测</h2>
          <div className={styles.probeGrid}>
            {probes.map((p) => (
              <div
                key={p.backend}
                className={
                  p.supportedOnOs
                    ? styles.probeCard
                    : `${styles.probeCard} ${styles.probeCardDim}`
                }
              >
                <div className={styles.probeHead}>
                  <span className={styles.probeName}>{p.displayName}</span>
                  <span
                    className={
                      p.ready
                        ? `${styles.badge} ${styles.badgeReady}`
                        : p.installed
                          ? `${styles.badge} ${styles.badgeWarn}`
                          : `${styles.badge} ${styles.badgeMuted}`
                    }
                  >
                    {p.ready ? "已就绪" : p.installed ? "未启动" : p.supportedOnOs ? "未安装" : "其他系统"}
                  </span>
                </div>
                <p className={styles.probeDetail}>{p.detail}</p>
                {p.version && <div className={styles.probeVer}>{p.version}</div>}
              </div>
            ))}
          </div>
        </section>

        {/* 2. 已发现的隔离会话与轻量级 VM 列表 */}
        <section>
          <h2 className={styles.sectionTitle}>
            <span>2. 独立会话与沙箱实例（{instances.length}）</span>
          </h2>
          {instances.length === 0 ? (
            <div className={styles.empty}>
              {loading
                ? "正在扫描本机 Docker 沙箱、Windows 会话与 macOS 虚拟机..."
                : "暂未发现后台沙箱实例。可在下方一键创建 Docker 隔离桌面，或启动 Parallels / UTM 虚拟机后点击刷新。"}
            </div>
          ) : (
            <div className={styles.instanceList}>
              {instances.map((inst) => {
                const isBusy = busyId === inst.id;
                const canLifecycle = inst.backend !== "win_session";
                return (
                  <div key={`${inst.backend}:${inst.id}`} className={styles.instanceRow}>
                    <div className={styles.instanceMeta}>
                      <div className={styles.instanceTitleLine}>
                        <span className={styles.instanceName}>{inst.name}</span>
                        <span className={`${styles.badge} ${styles.badgeMuted}`}>
                          {backendLabel(inst.backend)}
                        </span>
                        <span className={statusBadgeClass(inst.status)}>
                          {statusLabel(inst.status)}
                        </span>
                      </div>
                      <div className={styles.instanceSub}>{inst.osHint}</div>
                      <div className={styles.instanceSub}>{inst.notes}</div>
                    </div>

                    <div className={styles.instanceActions}>
                      {inst.webUrl && inst.status === "running" && (
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSmall}`}
                          onClick={() => void handleOpenWeb(inst.webUrl!)}
                        >
                          打开隔离桌面
                        </button>
                      )}
                      {inst.connectAddr && (
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSmall}`}
                          onClick={() => void handleCopy(inst.connectAddr!, "直连地址")}
                          title="复制地址后可在设备页直接配对高速串流"
                        >
                          复制 {inst.connectAddr}
                        </button>
                      )}
                      {canLifecycle && inst.status !== "running" && (
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSmall}`}
                          disabled={isBusy}
                          onClick={() => void handleAction(inst, "start")}
                        >
                          启动
                        </button>
                      )}
                      {canLifecycle && inst.status === "running" && (
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSmall}`}
                          disabled={isBusy}
                          onClick={() => void handleAction(inst, "stop")}
                        >
                          停止
                        </button>
                      )}
                      {inst.backend === "docker" && (
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnDanger} ${styles.btnSmall}`}
                          disabled={isBusy}
                          onClick={() => void handleAction(inst, "remove")}
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. 一键新建后台隔离沙箱 */}
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>3. 新建后台隔离桌面 / 独立会话</h2>
          <div className={styles.tabs}>
            <button
              type="button"
              className={
                createMode === "docker"
                  ? `${styles.tabBtn} ${styles.tabBtnActive}`
                  : styles.tabBtn
              }
              onClick={() => setCreateMode("docker")}
            >
              Docker 隔离桌面（Win / Mac 通用）
            </button>
            <button
              type="button"
              className={
                createMode === "win_session"
                  ? `${styles.tabBtn} ${styles.tabBtnActive}`
                  : styles.tabBtn
              }
              onClick={() => setCreateMode("win_session")}
            >
              Windows 独立用户会话
            </button>
          </div>

          <form onSubmit={handleCreate}>
            {createMode === "docker" ? (
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label htmlFor="sb-name">沙箱名称</label>
                  <input
                    id="sb-name"
                    className={styles.input}
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                    placeholder="work-01"
                    required
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="sb-preset">桌面镜像预设</label>
                  <select
                    id="sb-preset"
                    className={styles.select}
                    value={presetId}
                    onChange={(e) => handlePresetChange(e.currentTarget.value)}
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                    <option value="custom">自定义镜像...</option>
                  </select>
                </div>
                {presetId === "custom" && (
                  <div className={styles.field}>
                    <label htmlFor="sb-image">自定义 Docker 镜像</label>
                    <input
                      id="sb-image"
                      className={styles.input}
                      value={customImage}
                      onChange={(e) => setCustomImage(e.currentTarget.value)}
                      placeholder="lscr.io/linuxserver/webtop:ubuntu-xfce"
                      required
                    />
                  </div>
                )}
                <div className={styles.field}>
                  <label htmlFor="sb-web-port">Web 桌面端口</label>
                  <input
                    id="sb-web-port"
                    className={styles.input}
                    type="number"
                    min={1024}
                    max={65535}
                    value={webPort}
                    onChange={(e) => setWebPort(e.currentTarget.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="sb-agent-port">rd-agent 映射端口（可选）</label>
                  <input
                    id="sb-agent-port"
                    className={styles.input}
                    type="number"
                    min={1024}
                    max={65535}
                    value={agentPort}
                    onChange={(e) => setAgentPort(e.currentTarget.value)}
                    placeholder="21119"
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="sb-mem">内存上限（MB）</label>
                  <input
                    id="sb-mem"
                    className={styles.input}
                    type="number"
                    min={512}
                    max={32768}
                    step={256}
                    value={memoryMb}
                    onChange={(e) => setMemoryMb(e.currentTarget.value)}
                  />
                </div>
              </div>
            ) : (
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label htmlFor="ws-name">隔离配置名</label>
                  <input
                    id="ws-name"
                    className={styles.input}
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                    placeholder="work-01"
                    required
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="ws-user">独立 Windows 用户名</label>
                  <input
                    id="ws-user"
                    className={styles.input}
                    value={winUsername}
                    onChange={(e) => setWinUsername(e.currentTarget.value)}
                    placeholder="rd_sandbox"
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="ws-port">专属 rd-agent 监听端口</label>
                  <input
                    id="ws-port"
                    className={styles.input}
                    type="number"
                    min={1024}
                    max={65535}
                    value={agentPort}
                    onChange={(e) => setAgentPort(e.currentTarget.value)}
                  />
                </div>
              </div>
            )}

            <div className={styles.actionsRow}>
              <button
                type="submit"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={creating || name.trim().length === 0}
              >
                {creating
                  ? "处理中..."
                  : createMode === "docker"
                    ? "一键启动 Docker 隔离桌面"
                    : "生成独立会话启动方案"}
              </button>
              <span className={styles.instanceSub}>
                macOS 用户可直接使用 Parallels Desktop / UTM 创建 VM，本页将自动发现并解析 VM IP。
              </span>
            </div>
          </form>

          {cmdPreview && (
            <div className={styles.codeBox}>
              {cmdPreview}
              <div style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSmall}`}
                  onClick={() => void handleCopy(cmdPreview, "启动命令")}
                >
                  复制命令
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
