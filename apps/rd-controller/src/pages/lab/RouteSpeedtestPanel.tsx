import { useEffect, useState } from "react";
import {
  labRunRouteSpeedtest,
  type RouteSpeedtestItemDto,
  type RouteSpeedtestReportDto,
} from "../../api/lab";
import type { DeviceDto } from "../../api/devices";
import { getWaystationRuntime } from "../../api/waystation";
import styles from "./RouteSpeedtestPanel.module.css";

function isLoopbackTarget(addr: string): boolean {
  const s = addr.trim().toLowerCase();
  return s.startsWith("127.") || s.startsWith("[::1]") || s.startsWith("localhost");
}

interface RouteSpeedtestPanelProps {
  devices: DeviceDto[];
  selectedDeviceId: string;
  customIp?: string;
  defaultRelayAddr: string;
  onSelectDevice: (id: string) => void;
  onCopyText: (text: string) => Promise<void>;
  onToast: (msg: string) => void;
}

const ALL_SCHEMES: Array<{ id: string; label: string }> = [
  { id: "direct", label: "局域网 / IP 直连" },
  { id: "punch", label: "UDP 打洞 (P2P 穿透)" },
  { id: "relay", label: "自建中转 (纯 rd-relay)" },
  { id: "easytier", label: "EasyTier 虚拟组网" },
];

function fmtMs(v: number | null): string {
  return v == null ? "-" : `${v.toFixed(1)} ms`;
}

function fmtMbps(v: number | null): string {
  return v == null ? "-" : `${v.toFixed(1)} Mbps`;
}

export function RouteSpeedtestPanel({
  devices,
  selectedDeviceId,
  customIp = "",
  defaultRelayAddr,
  onSelectDevice,
  onCopyText,
  onToast,
}: RouteSpeedtestPanelProps) {
  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? null;

  const [targetAddr, setTargetAddr] = useState("");
  const [relayAddr, setRelayAddr] = useState("");
  const [easytierAddr, setEasytierAddr] = useState("");
  const [checkedSchemes, setCheckedSchemes] = useState<string[]>([
    "direct",
    "punch",
    "relay",
    "easytier",
  ]);
  const [pingCount, setPingCount] = useState(20);
  const [burstMb, setBurstMb] = useState(8);
  const [includeVideoProbe, setIncludeVideoProbe] = useState(true);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<RouteSpeedtestReportDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 智能填充测速目标：避开无意义的 127.0.0.1 回环，优先选「自定义 IP → 选中的非本机设备 → 在线非本机设备 → 空间站在线成员 LAN IP」
  useEffect(() => {
    const custom = customIp.trim();
    if (custom && !isLoopbackTarget(custom)) {
      setTargetAddr(custom);
    } else if (selectedDevice && !isLoopbackTarget(selectedDevice.addr)) {
      setTargetAddr(selectedDevice.addr);
      setRelayAddr(selectedDevice.relay || defaultRelayAddr || "");
    } else {
      const smartDev =
        devices.find((d) => d.online && !isLoopbackTarget(d.addr)) ??
        devices.find((d) => !isLoopbackTarget(d.addr)) ??
        null;
      if (smartDev) {
        setTargetAddr(smartDev.addr);
        setRelayAddr(smartDev.relay || defaultRelayAddr || "");
        if (smartDev.id !== selectedDeviceId) {
          onSelectDevice(smartDev.id);
        }
      } else {
        const ws = getWaystationRuntime();
        const peerLan = ws.snapshot?.members
          .filter((m) => m.peerId !== ws.snapshot?.selfPeerId && m.online)
          .flatMap((m) => m.endpoints)
          .find((e) => e.scheme === "lan" && !isLoopbackTarget(e.target))?.target;
        if (peerLan) {
          setTargetAddr(peerLan);
        }
      }
    }
    if (!relayAddr && defaultRelayAddr) {
      setRelayAddr(defaultRelayAddr);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDeviceId, customIp, defaultRelayAddr, devices.length]);

  const toggleScheme = (id: string) => {
    setCheckedSchemes((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleRun = async () => {
    if (checkedSchemes.length === 0) {
      onToast("请至少勾选 1 种连接方案");
      return;
    }
    if (!selectedDeviceId && !targetAddr.trim() && !easytierAddr.trim()) {
      onToast("请先选择一台已配对设备，或输入目标 IP / EasyTier 虚拟 IP");
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await labRunRouteSpeedtest({
        deviceId: selectedDeviceId || null,
        targetAddr: targetAddr.trim() || null,
        relayAddr: relayAddr.trim() || null,
        easytierAddr: easytierAddr.trim() || null,
        schemes: checkedSchemes,
        pingCount,
        burstMb,
        includeVideoProbe,
      });
      setReport(res);
      onToast("多方案真实测速完成，可直接一键复制日志发给 AI 分析");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrorMsg(msg);
      onToast(`测速执行失败：${msg}`);
    } finally {
      setRunning(false);
    }
  };

  const handleCopyLog = async () => {
    if (!report) return;
    await onCopyText(report.logText);
    onToast("已复制完整纯测速诊断日志到剪贴板，直接粘贴发送即可");
  };

  const renderStatus = (it: RouteSpeedtestItemDto) => {
    if (it.ok) return <span className={styles.badgeOk}>连通</span>;
    if (it.skipped) return <span className={styles.badgeSkip}>跳过</span>;
    return <span className={styles.badgeFail}>失败</span>;
  };

  return (
    <div className={styles.wrap} aria-label="多方案真实连机纯测速台">
      <div className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>多线路真实连机测速</h2>
            <p className={styles.cardSub}>
              按方案逐一建立真实 QUIC 连接，实测建连握手、RTT/抖动、下行吞吐与视频首帧，生成完整对比表与排障日志。
            </p>
          </div>
          <div className={styles.actions}>
            {report && (
              <button type="button" className={styles.btn} onClick={() => void handleCopyLog()}>
                复制测速日志
              </button>
            )}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={running}
              onClick={() => void handleRun()}
            >
              {running ? "正在逐线路真实测速…" : "开始全线路测速"}
            </button>
          </div>
        </div>

        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>已配对目标设备（推荐先配对一次）</span>
            <select
              className={styles.select}
              value={selectedDeviceId}
              onChange={(e) => onSelectDevice(e.currentTarget.value)}
            >
              <option value="">不选设备（仅用手动地址）</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.addr.replace(/:21118$/, "")})
                  {d.online ? " · 在线" : ""}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>直连目标 IP[:端口]</span>
            <input
              type="text"
              className={styles.input}
              value={targetAddr}
              onChange={(e) => setTargetAddr(e.currentTarget.value)}
              placeholder="如 192.168.1.100 或 100.x.x.x"
            />
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>自建中转地址（rd-relay，供打洞与纯中转）</span>
            <input
              type="text"
              className={styles.input}
              value={relayAddr}
              onChange={(e) => setRelayAddr(e.currentTarget.value)}
              placeholder="如 1.2.3.4:21118（留空跳过打洞/中转）"
            />
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>EasyTier 虚拟 IP（可选）</span>
            <input
              type="text"
              className={styles.input}
              value={easytierAddr}
              onChange={(e) => setEasytierAddr(e.currentTarget.value)}
              placeholder="如 10.126.126.2（留空跳过）"
            />
          </label>
        </div>

        <div className={styles.optionRow}>
          <div className={styles.checks}>
            {ALL_SCHEMES.map((s) => (
              <label key={s.id} className={styles.checkItem}>
                <input
                  type="checkbox"
                  checked={checkedSchemes.includes(s.id)}
                  onChange={() => toggleScheme(s.id)}
                />
                <span>{s.label}</span>
              </label>
            ))}
          </div>

          <div className={styles.checks}>
            <label className={styles.checkItem}>
              <span>RTT 轮次</span>
              <select
                className={styles.select}
                value={pingCount}
                onChange={(e) => setPingCount(Number(e.currentTarget.value))}
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={30}>30</option>
              </select>
            </label>

            <label className={styles.checkItem}>
              <span>吞吐压测块</span>
              <select
                className={styles.select}
                value={burstMb}
                onChange={(e) => setBurstMb(Number(e.currentTarget.value))}
              >
                <option value={4}>4 MiB</option>
                <option value={8}>8 MiB</option>
                <option value={16}>16 MiB</option>
              </select>
            </label>

            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={includeVideoProbe}
                onChange={(e) => setIncludeVideoProbe(e.currentTarget.checked)}
              />
              <span>含视频首帧与 1.5s 真流对照</span>
            </label>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className={`${styles.verdictBanner} ${styles.verdictWarn}`}>
          <span>⚠ 测速调用异常：{errorMsg}</span>
        </div>
      )}

      {report && (
        <>
          <div
            className={
              report.bestScheme
                ? styles.verdictBanner
                : `${styles.verdictBanner} ${styles.verdictWarn}`
            }
          >
            <strong>{report.summaryVerdict}</strong>
            <button type="button" className={styles.btn} onClick={() => void handleCopyLog()}>
              📋 复制全部测速日志
            </button>
          </div>

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h3 className={styles.cardTitle}>各方案真实连机数据对比</h3>
              <span className={styles.cardSub}>{report.targetSummary}</span>
            </div>

            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>方案</th>
                    <th>状态</th>
                    <th>实际路径</th>
                    <th>建连 + 握手</th>
                    <th>RTT P50 / P95</th>
                    <th>抖动</th>
                    <th>丢包</th>
                    <th>纯下行吞吐</th>
                    <th>CWND / MTU</th>
                    <th>视频首帧</th>
                    <th>1.5s 真流</th>
                  </tr>
                </thead>
                <tbody>
                  {report.items.map((it) => {
                    const isBest = report.bestScheme === it.scheme && it.ok;
                    return (
                      <tr key={it.scheme} className={isBest ? styles.rowBest : undefined}>
                        <td>
                          <strong>{it.label}</strong>
                          {isBest && <span className={styles.bestTag}>最优</span>}
                        </td>
                        <td>{renderStatus(it)}</td>
                        <td>
                          <div>{it.actualPath || "-"}</div>
                          {it.error && <div className={styles.errNote}>{it.error}</div>}
                        </td>
                        <td>
                          {it.quicConnectMs != null
                            ? `${it.quicConnectMs.toFixed(0)} + ${it.helloMs?.toFixed(0) ?? "-"} ms`
                            : "-"}
                        </td>
                        <td>
                          {it.rttP50Ms != null
                            ? `${it.rttP50Ms.toFixed(1)} / ${it.rttP95Ms?.toFixed(1) ?? "-"} ms`
                            : "-"}
                        </td>
                        <td>{fmtMs(it.jitterMs)}</td>
                        <td>{it.ok ? `${it.lossPct.toFixed(2)}%` : "-"}</td>
                        <td>
                          <strong>{fmtMbps(it.throughputMbps)}</strong>
                        </td>
                        <td>
                          {it.cwndKb != null ? `${it.cwndKb} KiB / ${it.currentMtu}` : "-"}
                        </td>
                        <td>{fmtMs(it.firstIdrMs)}</td>
                        <td>
                          {it.videoFps != null
                            ? `${it.videoFps.toFixed(1)} fps (${((it.videoKbps ?? 0) / 1000).toFixed(1)}M)`
                            : "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <h3 className={styles.cardTitle}>完整纯文本测速诊断日志（直接发给我分析优化）</h3>
                <p className={styles.cardSub}>
                  包含每条方案的 QUIC 握手、RTT 分位数、纯吞吐、CWND/丢包、视频首帧对照及瓶颈初判。
                </p>
              </div>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={() => void handleCopyLog()}
              >
                📋 一键复制日志
              </button>
            </div>
            <pre className={styles.logPre}>{report.logText}</pre>
          </div>
        </>
      )}
    </div>
  );
}
