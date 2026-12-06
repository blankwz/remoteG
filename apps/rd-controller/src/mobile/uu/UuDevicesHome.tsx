/**
 * 1:1 精修复刻网易 UU 远程 iOS 官方 App Store 截图界面（零 Emoji · 极简线性 SVG 图标）：
 * - 主页：顶部 `< [● 在线] 设备名 ⋮` + 16:10 蓝色流体丝带壁纸卡（「进入桌面 →」/ 离线「⏻」远程开机）
 *   + 紧贴卡片下方的白色 4 列功能栏（文件传输 / 观看模式 / 终端 / 更多）+ 4 列「快速启动」网格；
 * - 远程协助页：纯白大卡片「远控伙伴设备」+ 伙伴 ID/IP 输入 + 弹出白色「输入设备验证码」弹窗。
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  connectByRelayId,
  connectDevice,
  discoverDevices,
  getRelayAddr,
  listDevices,
  pairDevice,
  removeDevice,
  wakeDevice,
  type DeviceDto,
  type DiscoveredDeviceDto,
} from "../../api/devices";
import { openDeviceSession } from "../../ui/openSessionWindow";
import { triggerHaptic } from "../ios";
import {
  IconArrowRight,
  IconChevronLeft,
  IconDesktop,
  IconEyePlay,
  IconFolderTransfer,
  IconGridMore,
  IconLinkAssist,
  IconMoreVertical,
  IconPlus,
  IconPower,
  IconRadar,
  IconSpeed,
  IconTerminal,
  UuWallpaperArt,
} from "./UuIcons";
import styles from "./UuMobile.module.css";

interface UuDevicesHomeProps {
  mode?: "devices" | "assist";
  onGoWaystation: () => void;
  onGoLab: () => void;
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function UuDevicesHome({
  mode = "devices",
  onGoWaystation,
  onGoLab,
}: UuDevicesHomeProps) {
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [discovered, setDiscovered] = useState<DiscoveredDeviceDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; err: boolean } | null>(null);

  const [assistId, setAssistId] = useState("");
  const [codeModalOpen, setCodeModalOpen] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [devSheetOpen, setDevSheetOpen] = useState(false);

  const flash = useCallback((text: string, err = false) => {
    setNotice({ text, err });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = await listDevices();
      setDevices(list);
      setSelectedId((prev) =>
        prev && list.some((d) => d.id === prev) ? prev : (list[0]?.id ?? null),
      );
    } catch {
      // ignore
    }
  }, []);

  const runScan = useCallback(async (silent = false) => {
    try {
      const found = await discoverDevices();
      setDiscovered(Array.isArray(found) ? found : []);
      if (!silent) {
        flash(
          found.length > 0
            ? `局域网发现 ${found.length} 台在线电脑`
            : "局域网未发现新电脑，可在「远程协助」输入 IP 或 9 位码",
        );
      }
    } catch (e) {
      if (!silent) flash(`扫描失败：${errMsg(e)}`, true);
    }
  }, [flash]);

  useEffect(() => {
    void refresh();
    void runScan(true);
  }, [refresh, runScan]);

  const activeDev = devices.find((d) => d.id === selectedId) ?? devices[0] ?? null;

  const enterDevice = async (
    dev: DeviceDto,
    opts?: { term?: boolean; files?: boolean; viewOnly?: boolean },
  ) => {
    triggerHaptic("light");
    setBusy(true);
    setNotice(null);
    try {
      await connectDevice(dev.id);
      if (opts?.term) {
        window.location.hash = `#/session/${encodeURIComponent(dev.id)}?term=1`;
      } else {
        await openDeviceSession(dev.id, dev.name, true);
      }
    } catch (e) {
      flash(`连接「${dev.name}」失败：${errMsg(e)}`, true);
    } finally {
      setBusy(false);
    }
  };

  const handleWake = async (dev: DeviceDto) => {
    triggerHaptic("medium");
    setBusy(true);
    try {
      await wakeDevice(dev.id);
      flash(`已向「${dev.name}」发送远程开机唤醒信号 (WOL)`);
    } catch (e) {
      flash(`远程开机失败：${errMsg(e)}`, true);
    } finally {
      setBusy(false);
    }
  };

  const handleConnectWithCode = async (e: FormEvent) => {
    e.preventDefault();
    const raw = assistId.trim();
    const code = codeInput.trim();
    if (!raw) return;
    triggerHaptic("medium");
    setBusy(true);
    setNotice(null);
    try {
      const digitsOnly = raw.replace(/[\s-]/g, "");
      if (/^\d{9}$/.test(digitsOnly)) {
        const relayAddr = await getRelayAddr().catch(() => null);
        if (relayAddr && relayAddr.trim()) {
          const res = await connectByRelayId({
            relayAddr: relayAddr.trim(),
            numericId: digitsOnly,
            code: code || undefined,
          });
          setCodeModalOpen(false);
          await refresh();
          if (res.device) {
            await openDeviceSession(res.device.id, res.device.name || digitsOnly, true);
            return;
          }
        }
        setCodeModalOpen(false);
        onGoWaystation();
        return;
      }
      const existing = devices.find((d) => d.addr === raw || d.addr.startsWith(`${raw}:`));
      if (existing && !code) {
        await connectDevice(existing.id);
        setCodeModalOpen(false);
        await openDeviceSession(existing.id, existing.name, true);
        return;
      }
      if (!code) {
        flash("首次连接需输入 6 位设备验证码", true);
        return;
      }
      const paired = await pairDevice(raw, code, raw);
      await connectDevice(paired.id);
      setCodeModalOpen(false);
      await refresh();
      await openDeviceSession(paired.id, paired.name, true);
    } catch (err) {
      flash(`连接失败：${errMsg(err)}`, true);
    } finally {
      setBusy(false);
    }
  };

  if (mode === "assist") {
    return (
      <div className={styles.content}>
        <h2 className={styles.assistTitle}>远程协助</h2>
        {notice && (
          <div className={notice.err ? `${styles.notice} ${styles.noticeErr}` : styles.notice}>
            {notice.text}
          </div>
        )}
        <div className={styles.assistCard}>
          <h3>远控伙伴设备</h3>
          <p className={styles.assistDesc}>
            通过其他设备的【设备 ID / 局域网 IP】及【设备验证码】启动远程控制
          </p>
          <label className={styles.assistLabel} htmlFor="uu-partner-id">
            伙伴的设备 ID / IP
          </label>
          <input
            id="uu-partner-id"
            className={styles.lightInput}
            placeholder="输入 9 位设备 ID 或局域网 IP（如 192.168.1.18）"
            value={assistId}
            onChange={(e) => setAssistId(e.currentTarget.value)}
            autoCapitalize="none"
            autoCorrect="off"
          />
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={busy || assistId.trim().length === 0}
            onClick={() => {
              triggerHaptic("light");
              setCodeModalOpen(true);
            }}
          >
            开始远控
          </button>
          <div className={styles.assistLinks}>
            <button type="button" className={styles.linkBtn} onClick={onGoWaystation}>
              空间站房间
            </button>
            <button type="button" className={styles.linkBtn} onClick={() => void runScan(false)}>
              扫描局域网
            </button>
          </div>
        </div>

        {codeModalOpen && (
          <div
            className={styles.sheetMask}
            onClick={(e) => {
              if (e.target === e.currentTarget) setCodeModalOpen(false);
            }}
          >
            <form className={styles.sheet} onSubmit={(e) => void handleConnectWithCode(e)}>
              <div className={styles.sheetTitle}>
                <span>输入设备验证码</span>
                <button
                  type="button"
                  className={styles.sheetCancel}
                  onClick={() => setCodeModalOpen(false)}
                >
                  取消
                </button>
              </div>
              <input
                className={styles.lightInput}
                placeholder="输入 6 位配对验证码（已信任可留空）"
                value={codeInput}
                onChange={(e) => setCodeInput(e.currentTarget.value)}
                autoFocus
              />
              <button type="submit" className={styles.primaryBtn} disabled={busy}>
                {busy ? "正在连接…" : "开始远控"}
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={styles.content}>
      <header className={styles.topHeader}>
        <div className={styles.headerLeft}>
          <button
            type="button"
            className={styles.iconTrigger}
            aria-label="切换设备列表"
            onClick={() => setDevSheetOpen(true)}
          >
            <IconChevronLeft size={20} />
          </button>
          {activeDev ? (
            activeDev.online ? (
              <span className={styles.onlineBadge}>
                <span className={styles.onlineDot} aria-hidden="true" />
                在线
              </span>
            ) : (
              <span className={styles.offlineBadge}>待命</span>
            )
          ) : (
            <span className={styles.offlineBadge}>未添加</span>
          )}
          <button
            type="button"
            className={styles.deviceTitleBtn}
            onClick={() => setDevSheetOpen(true)}
          >
            {activeDev ? activeDev.name : "添加我的电脑"}
          </button>
        </div>
        <button
          type="button"
          className={styles.iconTrigger}
          aria-label="更多设备操作"
          onClick={() => setDevSheetOpen(true)}
        >
          <IconMoreVertical size={18} />
        </button>
      </header>

      {devices.length > 1 && (
        <div className={styles.devChips}>
          {devices.map((d) => (
            <button
              key={d.id}
              type="button"
              className={
                d.id === activeDev?.id
                  ? `${styles.devChip} ${styles.devChipActive}`
                  : styles.devChip
              }
              onClick={() => setSelectedId(d.id)}
            >
              {d.name}
            </button>
          ))}
        </div>
      )}

      {notice && (
        <div className={notice.err ? `${styles.notice} ${styles.noticeErr}` : styles.notice}>
          {notice.text}
        </div>
      )}

      <section className={styles.heroCard} aria-label="当前远程主机">
        {activeDev ? (
          <button
            type="button"
            className={
              activeDev.online || activeDev.macAddrs.length === 0
                ? styles.wallpaper
                : `${styles.wallpaper} ${styles.wallpaperOffline}`
            }
            disabled={busy}
            onClick={() => {
              if (!activeDev.online && activeDev.macAddrs.length > 0) {
                void handleWake(activeDev);
              } else {
                void enterDevice(activeDev);
              }
            }}
          >
            <UuWallpaperArt />
            <span className={styles.addrWatermark}>{activeDev.addr}</span>
            {!activeDev.online && activeDev.macAddrs.length > 0 ? (
              <span className={styles.wolBtn} aria-label="远程开机">
                <IconPower size={26} />
              </span>
            ) : (
              <span className={styles.enterPill}>
                <span>{busy ? "正在连接" : "进入桌面"}</span>
                {!busy && <IconArrowRight size={14} />}
              </span>
            )}
          </button>
        ) : (
          <button
            type="button"
            className={styles.wallpaper}
            onClick={() => {
              setAssistId("");
              setCodeInput("");
              setCodeModalOpen(true);
            }}
          >
            <UuWallpaperArt />
            <span className={styles.enterPill}>
              <span>绑定第一台电脑</span>
              <IconArrowRight size={14} />
            </span>
          </button>
        )}

        <div className={styles.actionBar}>
          <button
            type="button"
            className={styles.actionCell}
            onClick={() =>
              activeDev ? void enterDevice(activeDev, { files: true }) : setCodeModalOpen(true)
            }
          >
            <span className={styles.actionIco}>
              <IconFolderTransfer size={19} />
            </span>
            <span>文件传输</span>
          </button>
          <button
            type="button"
            className={styles.actionCell}
            onClick={() =>
              activeDev ? void enterDevice(activeDev, { viewOnly: true }) : setCodeModalOpen(true)
            }
          >
            <span className={styles.actionIco}>
              <IconEyePlay size={19} />
            </span>
            <span>观看模式</span>
          </button>
          <button
            type="button"
            className={styles.actionCell}
            onClick={() =>
              activeDev ? void enterDevice(activeDev, { term: true }) : setCodeModalOpen(true)
            }
          >
            <span className={styles.actionIco}>
              <IconTerminal size={19} />
            </span>
            <span>终端</span>
          </button>
          <button
            type="button"
            className={styles.actionCell}
            onClick={() => setDevSheetOpen(true)}
          >
            <span className={styles.actionIco}>
              <IconGridMore size={18} />
            </span>
            <span>更多</span>
          </button>
        </div>
      </section>

      <div className={styles.sectionRow}>
        <span className={styles.sectionTitle}>快速启动</span>
        <button type="button" className={styles.sectionTag} onClick={() => void runScan(false)}>
          刷新发现
        </button>
      </div>

      <section className={styles.quickLaunchGrid} aria-label="快速启动">
        <button
          type="button"
          className={styles.appTile}
          onClick={() => (activeDev ? void enterDevice(activeDev) : setCodeModalOpen(true))}
        >
          <span
            className={styles.appIcon}
            style={{ background: "linear-gradient(145deg, #2563eb, #38bdf8)" }}
          >
            <IconDesktop size={22} />
          </span>
          <span>完整桌面</span>
        </button>
        <button
          type="button"
          className={styles.appTile}
          onClick={() =>
            activeDev ? void enterDevice(activeDev, { term: true }) : setCodeModalOpen(true)
          }
        >
          <span
            className={styles.appIcon}
            style={{ background: "linear-gradient(145deg, #1f2430, #394152)" }}
          >
            <IconTerminal size={22} />
          </span>
          <span>原生终端</span>
        </button>
        <button type="button" className={styles.appTile} onClick={onGoWaystation}>
          <span
            className={styles.appIcon}
            style={{ background: "linear-gradient(145deg, #0284c7, #38bdf8)" }}
          >
            <IconLinkAssist size={21} />
          </span>
          <span>9位码房间</span>
        </button>
        <button type="button" className={styles.appTile} onClick={onGoLab}>
          <span
            className={styles.appIcon}
            style={{ background: "linear-gradient(145deg, #4f46e5, #818cf8)" }}
          >
            <IconSpeed size={21} />
          </span>
          <span>极客测速</span>
        </button>
        {discovered.slice(0, 3).map((d) => (
          <button
            key={d.addr}
            type="button"
            className={styles.appTile}
            onClick={() => {
              setAssistId(d.addr);
              setCodeInput("");
              setCodeModalOpen(true);
            }}
          >
            <span
              className={styles.appIcon}
              style={{ background: "linear-gradient(145deg, #059669, #34d399)" }}
            >
              <IconRadar size={21} />
            </span>
            <span>{d.name || "局域网机"}</span>
          </button>
        ))}
        <button
          type="button"
          className={styles.appTile}
          onClick={() => {
            setAssistId("");
            setCodeInput("");
            setCodeModalOpen(true);
          }}
        >
          <span className={`${styles.appIcon} ${styles.appIconAdd}`}>
            <IconPlus size={20} />
          </span>
          <span>添加电脑</span>
        </button>
      </section>

      {devSheetOpen && (
        <div
          className={styles.sheetMask}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDevSheetOpen(false);
          }}
        >
          <div className={styles.sheet}>
            <div className={styles.sheetTitle}>
              <span>我的设备 ({devices.length})</span>
              <button
                type="button"
                className={styles.sheetCancel}
                onClick={() => setDevSheetOpen(false)}
              >
                完成
              </button>
            </div>
            {devices.map((d) => (
              <div
                key={d.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "11px 4px",
                  borderBottom: "0.5px solid #eceef2",
                }}
              >
                <button
                  type="button"
                  style={{ border: "none", background: "transparent", textAlign: "left", cursor: "pointer" }}
                  onClick={() => {
                    setSelectedId(d.id);
                    setDevSheetOpen(false);
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 15, color: "#1d2129" }}>{d.name}</div>
                  <div style={{ fontSize: 12, color: "#86909c" }}>{d.addr}</div>
                </button>
                <button
                  type="button"
                  className={styles.sheetCancel}
                  style={{ color: "#cb2634" }}
                  onClick={() => {
                    void removeDevice(d.id).then(() => refresh());
                  }}
                >
                  移除
                </button>
              </div>
            ))}
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ marginTop: 14 }}
              onClick={() => {
                setDevSheetOpen(false);
                setAssistId("");
                setCodeInput("");
                setCodeModalOpen(true);
              }}
            >
              添加新电脑 / 输入 9 位码
            </button>
          </div>
        </div>
      )}

      {codeModalOpen && (
        <div
          className={styles.sheetMask}
          onClick={(e) => {
            if (e.target === e.currentTarget) setCodeModalOpen(false);
          }}
        >
          <form className={styles.sheet} onSubmit={(e) => void handleConnectWithCode(e)}>
            <div className={styles.sheetTitle}>
              <span>连接电脑</span>
              <button
                type="button"
                className={styles.sheetCancel}
                onClick={() => setCodeModalOpen(false)}
              >
                取消
              </button>
            </div>
            <input
              className={styles.lightInput}
              placeholder="输入局域网 IP（如 127.0.0.1）或 9 位设备 ID"
              value={assistId}
              onChange={(e) => setAssistId(e.currentTarget.value)}
              autoCapitalize="none"
              autoCorrect="off"
            />
            <input
              className={styles.lightInput}
              placeholder="输入 6 位设备验证码（已信任可留空）"
              value={codeInput}
              onChange={(e) => setCodeInput(e.currentTarget.value)}
            />
            <button type="submit" className={styles.primaryBtn} disabled={busy || !assistId.trim()}>
              {busy ? "正在连接…" : "开始远控"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
