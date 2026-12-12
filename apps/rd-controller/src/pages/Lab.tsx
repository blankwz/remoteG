/**
 * RD Geek Lab · 方案实验室（分场景三步闭环实战向导 + 画质底层调优台）。
 *
 * 彻底解决「不会建方案、不会用打洞/虚拟组网、拉取并绑定公共 STUN 后不知道怎么走下去」的痛点：
 * 1) 顶层五大场景卡片点击即展开对应的【1 → 2 → 3 步可走通实战向导】：
 *    - 局域网直连：一键扫描同网段电脑 → 实测 QUIC 延迟 → 配对直入 4K@144Hz 桌面
 *    - P2P 打洞（零服务器公共 STUN）：自动优选国内最快 STUN + NAT 体检 → 被控端一键生成 `rd-p2p://` 打洞码（含同端口保活与双向开洞脉冲）→ 控制端粘贴直连桌面
 *    - 虚拟组网（EasyTier / Tailscale / ZeroTier）：一键装内核 → 免重启热启动组网口令房间 → 扫描在线虚拟 IP 成员 → 点一下连接桌面
 *    - 自建中转（rd-relay · 9位ID · SSH一键建）：保存即免重启热上线 → 本机 9 位 ID 展示 → 输对方 9 位 ID 自动打洞+中转直入桌面
 *    - 轻量穿透（frp / CF Workers / DERP）：填公网映射地址 → 实测连通 → 保存方案并直连桌面
 * 2) 节点池智能导流：STUN 节点一键送入「P2P 打洞向导」，EasyTier 节点送入「虚拟组网向导」，绝不再把公共 STUN 误绑成死胡同。
 * 3) 全链路内联配对闭环：任何方案或陌生 IP 点「连接桌面」时，若尚未配对，自动弹出内联 6 位配对码输入框，输完直达完整远程桌面。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { frameDiagnosticReport } from "../video/frameDiagnostics";
import {
  labDiagnoseNat,
  labExportDiagnosticLog,
  labFetchPublicNodes,
  labIrohConnectTicket,
  labIrohHostOpen,
  labP2pCheckStatus,
  labP2pConnectToken,
  labP2pHostOpen,
  labP2pHostPunchPeer,
  labProbeNode,
  labProbeTargetPlan,
  labScanMeshPeers,
  type IrohHostOpenDto,
  type MeshPeerItemDto,
  type NatDiagnosisDto,
  type P2pHostOpenDto,
  type PoolNodeKind,
  type RealPlanProbeResultDto,
  type RealTestPlanDto,
  type RemotePlanMode,
} from "../api/lab";
import {
  connectByRelayId,
  connectDevice,
  discoverDevices,
  easytierAutoInstall,
  easytierDetectStatus,
  easytierGenerateInvite,
  easytierJoinInvite,
  editDevice,
  getRelayAddr,
  labConnectDirectOrMesh,
  listDevices,
  rememberHostVersion,
  rememberLastDeviceId,
  relayIdStatus,
  relayResolveId,
  setRelayAddr,
  type DeviceDto,
  type DiscoveredDeviceDto,
  type EasyTierStatusDto,
  type RelayIdStatusDto,
  type RelayResolveIdResultDto,
} from "../api/devices";
import { call } from "../api/bridge";
import { openDeviceSession } from "../ui/openSessionWindow";
import {
  deployRelaySsh,
  normalizeSshInput,
  type SshDeployResult,
} from "../api/relayDeploy";
import { GeekTuningDeck } from "./lab/GeekTuningDeck";
import { LearningGuide } from "./lab/LearningGuide";
import { SshCredentials, useSshIdentity } from "../ui/SshCredentials";
import { EasyTierInstallModal } from "./lab/EasyTierInstallModal";
import {
  ConnectionTopologyDiagram,
  METHOD_TOPOLOGIES,
  MethodFlowModal,
  type TopologySchemeId,
} from "./lab/MethodFlowModal";
import { RouteSpeedtestPanel } from "./lab/RouteSpeedtestPanel";
import {
  buildSmartStarterPlans,
  inferNodeKind,
  MODE_META,
  SCHEME_FAMILIES,
  type RelayNodeItem,
  type SchemeFamilyId,
} from "./lab/schemes";
import {
  formatRelativeTime,
  loadConnHistory,
  loadSavedSites,
  persistConnHistory,
  persistSavedSites,
  type ConnHistoryItem,
  type SavedSite,
} from "./lab/storage";
import styles from "./Lab.module.css";

interface LabProps {
  /** 指定操控的设备 ID；省略时自动附着当前活跃设备。 */
  deviceId?: string | null;
  /** 是否作为 Session 内嵌极客抽屉展示（抽屉模式默认直达画质调优台）。 */
  drawer?: boolean;
  /** 抽屉模式下的关闭回调。 */
  onClose?: () => void;
}

const ALL_MODES: readonly RemotePlanMode[] = [
  "direct",
  "apple_screen",
  "iroh",
  "punch",
  "relay",
  "easytier",
  "tailscale",
  "zerotier",
  "turn",
  "cf_worker",
  "frp",
  "derp",
];

/** 实验室左侧导航分区：统一连接方式页 + 架构全景图 + 概览 + 工具。 */
type LabSection = "overview" | "methods" | "atlas" | "speedtest" | "servers" | "tuning" | "logs";

/** 工具类分区（左侧精简 4 大核心分区中的后 3 项）。 */
const TOOL_SECTIONS: readonly { id: LabSection; title: string }[] = [
  { id: "speedtest", title: "线路测速" },
  { id: "servers", title: "节点与部署" },
  { id: "tuning", title: "画质调优" },
];

/** 待补填 6 位配对码的挂起连接上下文（任意通道首次连接未信任设备时触发）。 */
type PendingPairContext =
  | {
      kind: "direct";
      targetAddr: string;
      relayAddr?: string;
      name?: string;
      prompt: string;
    }
  | {
      kind: "relay_id";
      relayAddr: string;
      numericId: string;
      name?: string;
      prompt: string;
    }
  | {
      kind: "p2p";
      tokenOrAddr: string;
      stunAddr?: string;
      prompt: string;
    };

async function copyTextSafe(text: string): Promise<void> {
  try {
    await call<void>("local_clipboard_write", { text });
    return;
  } catch {
    // fallback to navigator.clipboard in browser preview
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // ignore
  }
}

export function Lab({ deviceId, drawer = false, onClose }: LabProps) {
  /**
   * 单一导航状态（左侧栏）：独立页默认「智能寻优」，会话抽屉默认「画质调优」。
   * 五大连接方式各自是一个分区，选中即进入其分步向导。
   */
  const [section, setSection] = useState<LabSection>(drawer ? "tuning" : "methods");
  const [flowModalFamily, setFlowModalFamily] = useState<SchemeFamilyId | null>(null);
  const [atlasFamily, setAtlasFamily] = useState<TopologySchemeId>("waystation");
  const setActiveGuide = useCallback((g: SchemeFamilyId) => {
    setSection("methods");
    window.setTimeout(() => {
      const el = document.getElementById(`method-card-${g}`);
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }, 30);
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3800);
  }, []);

  // ── 目标设备与全局状态 ──
  const [savedDevices, setSavedDevices] = useState<DeviceDto[]>([]);
  const [targetDeviceId, setTargetDeviceId] = useState<string>(deviceId ?? "");
  const [customIp, setCustomIp] = useState<string>("");
  const [defaultRelayAddr, setDefaultRelayAddr] = useState<string>("");
  const [connectingBusy, setConnectingBusy] = useState(false);


  // ── 统一内联 6 位配对码补填状态 ──
  const [pendingPair, setPendingPair] = useState<PendingPairContext | null>(null);
  const [pairCodeInput, setPairCodeInput] = useState("");

  // ── 常用站点（收藏）与最近连接历史 ──
  const [savedSites, setSavedSites] = useState<SavedSite[]>(loadSavedSites);
  const [connHistory, setConnHistory] = useState<ConnHistoryItem[]>(loadConnHistory);
  const [showAddSite, setShowAddSite] = useState(false);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [siteNameInput, setSiteNameInput] = useState("");
  const [siteModeInput, setSiteModeInput] = useState<RemotePlanMode>("direct");
  const [siteAddrInput, setSiteAddrInput] = useState("");
  const [siteRelayInput, setSiteRelayInput] = useState("");
  const [siteNoteInput, setSiteNoteInput] = useState("");

  // ── 各连接方式内局部切换（降低单屏信息密度，小白零干扰） ──
  const [p2pRole, setP2pRole] = useState<"ctrl" | "host">("ctrl");
  const [meshTab, setMeshTab] = useState<"connect" | "room">("connect");
  const [meshRoomRole, setMeshRoomRole] = useState<"join" | "create">("create");
  const [showMeshBootstrap, setShowMeshBootstrap] = useState(false);
  const [relayRole, setRelayRole] = useState<"ctrl" | "host">("ctrl");

  const saveSites = useCallback((next: SavedSite[]) => {
    setSavedSites(next);
    persistSavedSites(next);
  }, []);

  const recordHistory = useCallback(
    (item: Omit<ConnHistoryItem, "id" | "timestamp">) => {
      setConnHistory((prev) => {
        const entry: ConnHistoryItem = {
          ...item,
          id: `hist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
        };
        // 去重相邻相同目标的旧记录，最新排最前
        const filtered = prev.filter(
          (h) => !(h.mode === entry.mode && h.targetAddr === entry.targetAddr && (h.relayAddr ?? "") === (entry.relayAddr ?? "")),
        );
        const next = [entry, ...filtered].slice(0, 20);
        persistConnHistory(next);
        return next;
      });
    },
    [],
  );

  const upsertSavedSite = useCallback(
    (draft: {
      name: string;
      mode: RemotePlanMode;
      targetAddr: string;
      relayAddr?: string;
      note?: string;
    }) => {
      const addr = draft.targetAddr.trim();
      if (!addr) {
        showToast("请先填写目标地址或 9 位 ID");
        return;
      }
      const cleanName = draft.name.trim() || `${MODE_META[draft.mode].shortLabel} · ${addr}`;
      const existing = savedSites.find(
        (s) => s.mode === draft.mode && s.targetAddr === addr && (s.relayAddr ?? "") === (draft.relayAddr?.trim() ?? ""),
      );
      if (existing) {
        const next = savedSites.map((s) =>
          s.id === existing.id
            ? { ...s, name: cleanName, note: draft.note?.trim() || s.note, lastUsedAt: Date.now() }
            : s,
        );
        saveSites(next);
        showToast(`已更新常用站点「${cleanName}」`);
        return;
      }
      const site: SavedSite = {
        id: `site-${Date.now().toString(36)}`,
        name: cleanName,
        mode: draft.mode,
        targetAddr: addr,
        relayAddr: draft.relayAddr?.trim() || undefined,
        note: draft.note?.trim() || undefined,
        createdAt: Date.now(),
      };
      saveSites([site, ...savedSites]);
      showToast(`已收藏到常用站点「${cleanName}」`);
    },
    [saveSites, savedSites, showToast],
  );

  // ── 按目标持久化的多绑定方案 ──
  const [plansByTarget, setPlansByTarget] = useState<Record<string, RealTestPlanDto[]>>(() => {
    try {
      const raw = window.localStorage.getItem("rd.labTargetPlans");
      if (raw) return JSON.parse(raw) as Record<string, RealTestPlanDto[]>;
    } catch {
      // ignore
    }
    return {};
  });
  const [confirmedPlanByTarget, setConfirmedPlanByTarget] = useState<Record<string, string>>(
    () => {
      try {
        const raw = window.localStorage.getItem("rd.labConfirmedPlans");
        if (raw) return JSON.parse(raw) as Record<string, string>;
      } catch {
        // ignore
      }
      return {};
    },
  );

  // ── 新增 / 编辑自定义方案表单 ──
  const [showAddPlan, setShowAddPlan] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [newPlanName, setNewPlanName] = useState("");
  const [newPlanMode, setNewPlanMode] = useState<RemotePlanMode>("direct");
  const [newPlanAddr, setNewPlanAddr] = useState("");
  const [newPlanRelay, setNewPlanRelay] = useState("");

  // ── 真实测速与智能寻优状态 ──
  const [realResults, setRealResults] = useState<Record<string, RealPlanProbeResultDto>>({});
  const [testingPlanId, setTestingPlanId] = useState<string | null>(null);
  const [runningBatch, setRunningBatch] = useState(false);
  const [smartRacing, setSmartRacing] = useState(false);
  const [smartHint, setSmartHint] = useState<{
    level: "ok" | "suggest" | "warn";
    title: string;
    detail: string;
    bestPlan?: RealTestPlanDto;
    guideTarget?: SchemeFamilyId;
  } | null>(null);

  // ── 共用节点池（STUN / EasyTier / Relay / CF Workers / frp / DERP） ──
  const [serverPool, setServerPool] = useState<RelayNodeItem[]>(() => {
    try {
      const raw = window.localStorage.getItem("rd.labServerPool");
      if (raw) return JSON.parse(raw) as RelayNodeItem[];
    } catch {
      // ignore
    }
    return [];
  });
  const saveServerPool = useCallback((next: RelayNodeItem[]) => {
    setServerPool(next);
    try {
      window.localStorage.setItem("rd.labServerPool", JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);
  const [poolFilter, setPoolFilter] = useState<"all" | PoolNodeKind>("all");
  const [fetchingPublic, setFetchingPublic] = useState(false);
  const [customSubUrl, setCustomSubUrl] = useState(() => {
    try {
      return window.localStorage.getItem("rd.labCustomSubUrl") ?? "";
    } catch {
      return "";
    }
  });
  const [batchKind, setBatchKind] = useState<"auto" | PoolNodeKind>("auto");
  const [batchText, setBatchText] = useState("");
  const [probingPool, setProbingPool] = useState(false);
  const [probingNodeId, setProbingNodeId] = useState<string | null>(null);

  // ── 场景 1：局域网直连状态 ──
  const [lanScanning, setLanScanning] = useState(false);
  const [lanFound, setLanFound] = useState<DiscoveredDeviceDto[]>([]);
  const [lanIpInput, setLanIpInput] = useState("");
  const [lanPairCode, setLanPairCode] = useState("");

  // ── 场景 2：P2P 打洞向导状态（STUN 探测节点已由后台全自动优选） ──
  const [selectedStunAddr, setSelectedStunAddr] = useState<string>("stun.miwifi.com:3478");
  const [natResult, setNatResult] = useState<NatDiagnosisDto | null>(null);
  const [p2pHostBusy, setP2pHostBusy] = useState(false);
  const [p2pHostInfo, setP2pHostInfo] = useState<P2pHostOpenDto | null>(null);
  const [irohHostBusy, setIrohHostBusy] = useState(false);
  const [irohHostInfo, setIrohHostInfo] = useState<IrohHostOpenDto | null>(null);
  const [p2pReceiptInput, setP2pReceiptInput] = useState("");
  const [p2pPunchingPeer, setP2pPunchingPeer] = useState(false);
  const [p2pTokenInput, setP2pTokenInput] = useState("");
  const [p2pCtrlBusy, setP2pCtrlBusy] = useState(false);
  const [p2pReverseCode, setP2pReverseCode] = useState<string | null>(null);
  const [p2pLiveStatus, setP2pLiveStatus] = useState<{
    txPulses: number;
    rxPulses: number;
    ctrlNatType: string;
    hostNatType: string;
    attemptCount: number;
    detail: string;
    punchedPeer: string | null;
  } | null>(null);

  // ── 场景 3：虚拟组网（EasyTier + Tailscale + ZeroTier）状态 ──
  const [etStatus, setEtStatus] = useState<EasyTierStatusDto | null>(null);
  const [etBusy, setEtBusy] = useState(false);
  const [etInstallModalOpen, setEtInstallModalOpen] = useState(false);
  const [etInviteCode, setEtInviteCode] = useState("");
  const [etJoinInput, setEtJoinInput] = useState("");
  const [selectedEtBootstrap, setSelectedEtBootstrap] = useState<string>("");
  const [meshPeers, setMeshPeers] = useState<MeshPeerItemDto[]>([]);
  const [scanningMesh, setScanningMesh] = useState(false);
  const [meshManualIp, setMeshManualIp] = useState("");

  // ── 场景 4：自建中转（rd-relay · 9位ID · SSH一键部署）状态 ──
  const [relayInputAddr, setRelayInputAddr] = useState("");
  const [savingRelay, setSavingRelay] = useState(false);
  const [relayIdInfo, setRelayIdInfo] = useState<RelayIdStatusDto | null>(null);
  const [peerNumericId, setPeerNumericId] = useState("");
  const [relayPairCode, setRelayPairCode] = useState("");
  const [relayLookupRes, setRelayLookupRes] = useState<RelayResolveIdResultDto | null>(null);
  const [showInlineSsh, setShowInlineSsh] = useState(false);
  const [sshName, setSshName] = useState("");
  const [sshHost, setSshHost] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshUser, setSshUser] = useState("root");
  const [sshKeyPath, setSshKeyPath] = useState("");
  const [sshAuthMode, setSshAuthMode] = useState<"key" | "password">("key");
  const [sshPassword, setSshPassword] = useState("");
  const sshIdentity = useSshIdentity(sshHost, sshPort);
  const [sshMode, setSshMode] = useState<"udp" | "docker" | "easytier">("udp");
  const [sshDomain, setSshDomain] = useState("");
  const [sshBusy, setSshBusy] = useState(false);
  const [sshResult, setSshResult] = useState<SshDeployResult | null>(null);

  // ── 场景 5：轻量/无服务器穿透（frp / CF Workers / DERP）状态 ──
  const [tunnelMode, setTunnelMode] = useState<"frp" | "cf_worker" | "derp">("frp");
  const [tunnelAddrInput, setTunnelAddrInput] = useState("");
  const [tunnelProbeText, setTunnelProbeText] = useState<string | null>(null);

  // ── 实时探测日志 ──
  const [eventLogs, setEventLogs] = useState<
    { id: number; time: string; level: "info" | "ok" | "warn"; text: string }[]
  >(() => [
    {
      id: 1,
      time: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
      level: "info",
      text: "实战向导就绪：点击任一方案卡片（局域网 / P2P打洞 / 虚拟组网 / 自建中转 / 轻量穿透），按 1→2→3 步即可真实连入远程桌面。",
    },
  ]);
  const logSeqRef = useRef(2);
  const pushLog = useCallback((level: "info" | "ok" | "warn", text: string) => {
    const id = logSeqRef.current++;
    const time = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    setEventLogs((prev) => [...prev, { id, time, level, text }].slice(-120));
  }, []);

  const enterRemoteDesktop = useCallback((devId: string) => {
    rememberLastDeviceId(devId);
    void openDeviceSession(devId);
  }, []);

  const refreshDevicesAndStatus = useCallback(async () => {
    try {
      const list = await listDevices();
      if (Array.isArray(list)) {
        setSavedDevices(list);
        if (!targetDeviceId && list[0]) {
          setTargetDeviceId(list[0].id);
        }
      }
    } catch {
      // ignore
    }
    try {
      const r = await getRelayAddr();
      const addr = typeof r === "string" ? r.trim() : "";
      setDefaultRelayAddr(addr);
      setRelayInputAddr((prev) => prev || addr);
      if (addr) {
        setServerPool((prev) => {
          if (prev.some((n) => n.addr === addr)) return prev;
          const kind = inferNodeKind({ addr, name: "默认中转" });
          const next: RelayNodeItem[] = [
            ...prev,
            {
              id: "default-relay",
              name: "默认中转节点",
              addr,
              kind,
              lastRttMs: null,
              status: "idle",
            },
          ];
          try {
            window.localStorage.setItem("rd.labServerPool", JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
      }
    } catch {
      // ignore
    }
    try {
      const st = await easytierDetectStatus();
      if (st && typeof st === "object") {
        setEtStatus(st);
        if (st.inviteCode) setEtInviteCode(st.inviteCode);
      }
    } catch {
      // ignore
    }
    try {
      const info = await relayIdStatus();
      if (info && typeof info === "object") setRelayIdInfo(info);
    } catch {
      // ignore
    }
  }, [targetDeviceId]);

  useEffect(() => {
    void refreshDevicesAndStatus();
  }, [refreshDevicesAndStatus]);

  const selectedDevice = savedDevices.find((d) => d.id === targetDeviceId) ?? null;
  const targetKey =
    customIp.trim().length > 0
      ? `custom:${customIp.trim()}`
      : selectedDevice
        ? `dev:${selectedDevice.id}`
        : "manual:default";
  const baseTargetIp =
    customIp.trim().length > 0
      ? customIp.trim()
      : selectedDevice
        ? selectedDevice.addr.replace(/:21118$/, "")
        : "";
  const activePlans: RealTestPlanDto[] = (() => {
    const existing = plansByTarget[targetKey];
    if (existing && existing.length > 0) return existing;
    return buildSmartStarterPlans(
      targetKey,
      baseTargetIp,
      defaultRelayAddr,
      selectedDevice?.relay,
    );
  })();
  const confirmedPlanId = confirmedPlanByTarget[targetKey] ?? activePlans[0]?.planId ?? null;

  const savePlansForTarget = useCallback(
    (nextPlans: RealTestPlanDto[]) => {
      setPlansByTarget((prev) => {
        const updated = { ...prev, [targetKey]: nextPlans };
        try {
          window.localStorage.setItem("rd.labTargetPlans", JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
    },
    [targetKey],
  );

  // ── 通用：通过 IP / 虚拟网 IP / 穿透地址发起真实连接（自动处理已信任直入 & 未信任弹配对码） ──
  const executeDirectOrMeshConnect = useCallback(
    async (params: {
      targetAddr: string;
      relayAddr?: string;
      code?: string;
      name?: string;
      mode?: RemotePlanMode;
    }) => {
      const addr = params.targetAddr.trim();
      if (!addr) {
        showToast("请先填写或选择目标设备地址");
        return;
      }
      // 防呆：用户若把 rd-et:// 组网房间口令直接粘进连接框，自动帮他加入房间并刷新成员，不再报地址解析失败
      if (addr.toLowerCase().startsWith("rd-et://")) {
        setConnectingBusy(true);
        try {
          const joined = await easytierJoinInvite(addr);
          setMeshManualIp("");
          pushLog("ok", `已自动识别 EasyTier 组网口令并加入房间「${joined.networkName}」`);
          showToast(`已自动加入房间「${joined.networkName}」，正在扫描在线成员…`);
          const st = await easytierDetectStatus();
          setEtStatus(st);
          const peers = await labScanMeshPeers();
          setMeshPeers(peers);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          pushLog("warn", `加入 EasyTier 房间失败：${msg}`);
          showToast(msg);
        } finally {
          setConnectingBusy(false);
        }
        return;
      }
      const mode: RemotePlanMode =
        params.mode ??
        (addr.startsWith("100.")
          ? "tailscale"
          : addr.startsWith("10.126.")
            ? "easytier"
            : params.relayAddr
              ? "relay"
              : "direct");
      setConnectingBusy(true);
      try {
        const res = await labConnectDirectOrMesh(params);
        if (res.needPairCode) {
          setPendingPair({
            kind: "direct",
            targetAddr: addr,
            relayAddr: params.relayAddr,
            name: params.name,
            prompt: res.detail,
          });
          setPairCodeInput("");
          pushLog("info", res.detail);
          showToast("已连通对方电脑，请在上方输入 6 位配对码");
          return;
        }
        if (res.ok && res.device) {
          setPendingPair(null);
          pushLog("ok", res.detail);
          recordHistory({
            name: params.name || res.device.name || addr,
            mode,
            targetAddr: addr,
            relayAddr: params.relayAddr,
            ok: true,
            detail: res.detail,
          });
          await refreshDevicesAndStatus();
          enterRemoteDesktop(res.device.id);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        recordHistory({
          name: params.name || addr,
          mode,
          targetAddr: addr,
          relayAddr: params.relayAddr,
          ok: false,
          detail: msg,
        });
        pushLog("warn", `连接失败：${msg}`);
        showToast(`连接失败：${msg}`);
      } finally {
        setConnectingBusy(false);
      }
    },
    [enterRemoteDesktop, pushLog, recordHistory, refreshDevicesAndStatus, showToast],
  );

  // ── 确认并启用某个方案（安全过滤 STUN，仅把真正中继写回设备 relay） ──
  const handleConfirmPlan = useCallback(
    async (plan: RealTestPlanDto) => {
      if (plan.mode === "punch") {
        if (plan.relayAddr.trim()) {
          setSelectedStunAddr(plan.relayAddr.trim());
        }
        setActiveGuide("p2p");
        showToast("已切到「P2P 打洞向导」，请按第 2 步生成/粘贴打洞连接码连接！");
        return;
      }
      setConfirmedPlanByTarget((prev) => {
        const next = { ...prev, [targetKey]: plan.planId };
        try {
          window.localStorage.setItem("rd.labConfirmedPlans", JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (selectedDevice) {
        try {
          const nextAddr =
            plan.mode === "frp" && plan.relayAddr.trim()
              ? plan.relayAddr.trim()
              : plan.targetAddr.trim() || selectedDevice.addr.replace(/:21118$/, "");
          const isRealRelay = plan.mode === "relay" || plan.mode === "cf_worker" || plan.mode === "derp";
          const nextRelay = isRealRelay ? plan.relayAddr.trim() : "";
          await editDevice(selectedDevice.id, selectedDevice.name, nextAddr, nextRelay);
          pushLog("ok", `已将「${plan.planName}」设为 ${selectedDevice.name} 的默认连接方案`);
          showToast(`已切换为「${plan.planName}」`);
        } catch (e) {
          pushLog("warn", `同步设备配置失败：${e instanceof Error ? e.message : String(e)}`);
        }
      } else {
        showToast(`已选中默认方案：${plan.planName}`);
      }
    },
    [pushLog, selectedDevice, showToast, targetKey],
  );

  // ── 一键使用任意已绑定方案直接连接远程桌面 ──
  const handleConnectPlan = useCallback(
    async (plan: RealTestPlanDto) => {
      if (plan.mode === "punch") {
        if (plan.relayAddr.trim()) {
          setSelectedStunAddr(plan.relayAddr.trim());
        }
        setActiveGuide("p2p");
        showToast("已切到 P2P 直连：推荐点「生成 Iroh 全自动口令」（免回执只粘一次），或在下方粘对方口令直连！");
        return;
      }
      await handleConfirmPlan(plan);
      if (plan.mode === "frp" && plan.relayAddr.trim()) {
        await executeDirectOrMeshConnect({
          targetAddr: plan.relayAddr.trim(),
          name: plan.planName,
        });
        return;
      }
      const target = plan.targetAddr.trim() || baseTargetIp;
      const relay =
        plan.mode === "relay" || plan.mode === "cf_worker" || plan.mode === "derp"
          ? plan.relayAddr.trim()
          : undefined;
      if (selectedDevice && !customIp.trim() && target === selectedDevice.addr.replace(/:21118$/, "")) {
        setConnectingBusy(true);
        try {
          if (!selectedDevice.online) {
            const ack = await connectDevice(selectedDevice.id);
            rememberHostVersion(selectedDevice.id, ack.hostVersion);
          }
          enterRemoteDesktop(selectedDevice.id);
          return;
        } catch {
          // fallback to unified pair-aware connect flow
        } finally {
          setConnectingBusy(false);
        }
      }
      await executeDirectOrMeshConnect({
        targetAddr: target,
        relayAddr: relay,
        name: selectedDevice?.name || plan.planName,
      });
    },
    [
      baseTargetIp,
      customIp,
      enterRemoteDesktop,
      executeDirectOrMeshConnect,
      handleConfirmPlan,
      selectedDevice,
      showToast,
    ],
  );

  // ── 提交补填的 6 位配对码完成连接并直入桌面 ──
  const handleSubmitPendingPair = useCallback(async () => {
    if (!pendingPair) return;
    const code = pairCodeInput.trim();
    if (code.length !== 6) {
      showToast("请输入对方电脑显示的 6 位数字配对码");
      return;
    }
    if (pendingPair.kind === "direct") {
      await executeDirectOrMeshConnect({
        targetAddr: pendingPair.targetAddr,
        relayAddr: pendingPair.relayAddr,
        code,
        name: pendingPair.name,
      });
    } else if (pendingPair.kind === "relay_id") {
      setConnectingBusy(true);
      try {
        const res = await connectByRelayId({
          relayAddr: pendingPair.relayAddr,
          numericId: pendingPair.numericId,
          code,
          name: pendingPair.name,
        });
        if (res.ok && res.device) {
          setPendingPair(null);
          await refreshDevicesAndStatus();
          enterRemoteDesktop(res.device.id);
        } else {
          showToast(res.detail);
        }
      } catch (e) {
        showToast(`配对失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setConnectingBusy(false);
      }
    } else if (pendingPair.kind === "p2p") {
      setP2pCtrlBusy(true);
      try {
        const res = await labP2pConnectToken(
          pendingPair.tokenOrAddr,
          code,
          pendingPair.stunAddr,
        );
        if (res.ok && res.device) {
          setPendingPair(null);
          await refreshDevicesAndStatus();
          enterRemoteDesktop(res.device.id);
        } else {
          showToast(res.detail);
        }
      } catch (e) {
        showToast(`P2P 配对失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setP2pCtrlBusy(false);
      }
    }
  }, [
    enterRemoteDesktop,
    executeDirectOrMeshConnect,
    pairCodeInput,
    pendingPair,
    refreshDevicesAndStatus,
    showToast,
  ]);

  // ── 单个方案真实探测 ──
  const probeSinglePlan = useCallback(
    async (plan: RealTestPlanDto): Promise<RealPlanProbeResultDto | null> => {
      setTestingPlanId(plan.planId);
      try {
        const res = await labProbeTargetPlan(plan);
        setRealResults((prev) => ({ ...prev, [plan.planId]: res }));
        res.logs.forEach((l) => pushLog(res.ok ? "ok" : "warn", l));
        return res;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        pushLog("warn", `探测「${plan.planName}」异常：${msg}`);
        return null;
      } finally {
        setTestingPlanId(null);
      }
    },
    [pushLog],
  );

  // ── 批量实测当前目标已绑定方案 ──
  const runBoundPlansBatch = useCallback(async () => {
    setRunningBatch(true);
    setSmartHint(null);
    pushLog("info", `开始实测 ${activePlans.length} 个已绑定方案…`);
    let bestPlan: RealTestPlanDto | undefined;
    let bestRtt = Number.POSITIVE_INFINITY;
    for (const plan of activePlans) {
      const res = await probeSinglePlan(plan);
      if (plan.mode !== "punch" && res?.ok && (res.avgRttMs ?? 9999) < bestRtt) {
        bestRtt = res.avgRttMs ?? 9999;
        bestPlan = plan;
      }
    }
    if (bestPlan) {
      setSmartHint({
        level: "ok",
        title: `最优可达方案：${bestPlan.planName}（${bestRtt.toFixed(1)} ms）`,
        detail: "真实 QUIC 握手已验证可达，点右侧按钮直接连入远程桌面。",
        bestPlan,
      });
    } else {
      setSmartHint({
        level: "warn",
        title: "当前直连/已绑方案未连通对方设备",
        detail: "跨网连接请在下方切换「P2P 打洞向导」生成打洞码，或使用「虚拟组网 (EasyTier)」口令组网！",
        guideTarget: "p2p",
      });
    }
    setRunningBatch(false);
  }, [activePlans, probeSinglePlan, pushLog]);

  // ── 一键全方案智能寻优（真实区分“直接可连方案”与“跨网打洞/组网引导”） ──
  const runSmartAutoRace = useCallback(async () => {
    setSmartRacing(true);
    setSmartHint(null);
    pushLog("info", "⚡ 启动全方案智能寻优：实测已绑线路 + 同步公共节点 + 自动 NAT 穿透体检…");

    let bestPlan: RealTestPlanDto | undefined;
    let bestPlanRtt = Number.POSITIVE_INFINITY;

    for (const plan of activePlans) {
      const res = await probeSinglePlan(plan);
      if (plan.mode !== "punch" && res?.ok && (res.avgRttMs ?? 9999) < bestPlanRtt) {
        bestPlanRtt = res.avgRttMs ?? 9999;
        bestPlan = plan;
      }
    }

    let pool = serverPool;
    if (pool.length === 0) {
      try {
        const fetched = await labFetchPublicNodes(customSubUrl || undefined);
        if (fetched?.nodes?.length) {
          pool = fetched.nodes.map((n, idx) => ({
            id: `pub-${idx}-${Date.now().toString(36)}`,
            name: n.name,
            addr: n.addr,
            kind: n.kind,
            region: n.region,
            source: n.source,
            lastRttMs: null,
            status: "idle" as const,
          }));
          saveServerPool(pool);
        }
      } catch {
        // ignore
      }
    }

    let currentNat = natResult;
    if (!currentNat) {
      const stuns = pool
        .filter((n) => inferNodeKind(n) === "stun")
        .slice(0, 2)
        .map((n) => n.addr);
      try {
        const diag = await labDiagnoseNat(
          stuns.length >= 2 ? stuns : ["stun.miwifi.com:3478", "stun.chat.bilibili.com:3478"],
        );
        currentNat = diag;
        setNatResult(diag);
        if (diag.serverA) setSelectedStunAddr(diag.serverA);
        pushLog("info", `自动 NAT 体检：${diag.label}`);
      } catch {
        // ignore
      }
    }

    if (bestPlan) {
      setSmartHint({
        level: "ok",
        title: `推荐直接连接：${bestPlan.planName}（${bestPlanRtt.toFixed(1)} ms）`,
        detail: "该通道已完成真实握手，点击右侧按钮直接进入 4K@144Hz 完整桌面！",
        bestPlan,
      });
    } else if (currentNat?.natType === "cone") {
      setSmartHint({
        level: "suggest",
        title: `本机为「圆锥型 NAT」（STUN ${currentNat.rttAMs ?? 20}ms），非常适合免费 P2P 打洞！`,
        detail:
          "推荐使用「P2P 打洞」：被控端点『生成打洞码』→ 控制端粘贴，无需买服务器即可跨网直连。",
        guideTarget: "p2p",
      });
    } else {
      setSmartHint({
        level: "warn",
        title: "当前网络适合使用「虚拟组网」或「自建中转 9位ID」跨网连接",
        detail:
          "推荐使用「虚拟组网」：点『创建组网房间』把口令发给对方，免重启自动组进同一局域网即可直连。",
        guideTarget: "mesh",
      });
    }
    setSmartRacing(false);
  }, [activePlans, customSubUrl, natResult, probeSinglePlan, pushLog, saveServerPool, serverPool]);

  // ── 节点池智能采用：按节点真实用途导流，绝不再让用户“绑完 STUN 卡住”！ ──
  const handleUsePoolNode = useCallback(
    async (node: RelayNodeItem) => {
      const kind = inferNodeKind(node);
      if (kind === "stun") {
        setSelectedStunAddr(node.addr);
        setActiveGuide("p2p");
        pushLog(
          "ok",
          `已选用公共 STUN「${node.name} (${node.addr})」作为打洞探测节点。日常推荐直接用「Iroh 全自动口令」（仅粘贴一次免回执）`,
        );
        showToast(`已选用 ${node.name}！已切到 P2P 直连页（推荐直接用 Iroh 全自动口令，免来回粘贴）`);
        return;
      }
      if (kind === "easytier") {
        setSelectedEtBootstrap(node.addr);
        setActiveGuide("mesh");
        pushLog("ok", `已选用 EasyTier 引导节点「${node.addr}」，切到「创建/加入房间」即可组网！`);
        showToast(`已选用引导节点 ${node.name}！切到「创建/加入房间」生成口令即可`);
        return;
      }
      const mode: RemotePlanMode =
        kind === "cf_worker"
          ? "cf_worker"
          : kind === "frp"
            ? "frp"
            : kind === "derp"
              ? "derp"
              : "relay";
      const plan: RealTestPlanDto = {
        planId: `adopted-${Date.now().toString(36)}`,
        planName: node.name,
        mode,
        targetAddr: baseTargetIp || "192.168.1.10",
        relayAddr: node.addr,
        rounds: 3,
      };
      savePlansForTarget([...activePlans, plan]);
      await handleConfirmPlan(plan);
      setSection("overview");
      showToast(`已绑定方案「${node.name}」，可在方案列表直接点「连接桌面」`);
    },
    [activePlans, baseTargetIp, handleConfirmPlan, pushLog, savePlansForTarget, setActiveGuide, showToast],
  );

  // ── 保存新增 / 编辑自定义方案 ──
  const handleSaveCustomPlan = useCallback(() => {
    if (newPlanMode === "punch") {
      const stun = newPlanRelay.trim() || selectedStunAddr;
      setSelectedStunAddr(stun);
      setShowAddPlan(false);
      setActiveGuide("p2p");
      showToast("P2P 打洞需双端交换洞口：已为您切到「P2P 打洞向导」，按步骤 2 生成/粘贴打洞码即可！");
      return;
    }
    const meta = MODE_META[newPlanMode];
    const name = newPlanName.trim() || meta.label;
    const addr = newPlanAddr.trim() || baseTargetIp;
    const relay = newPlanRelay.trim() || defaultRelayAddr;
    if (!meta.needsRelayAddr && !addr) {
      showToast("请填写目标设备 IP 地址");
      return;
    }
    if (meta.needsRelayAddr && !relay) {
      showToast(`请填写 ${meta.shortLabel} 服务器地址，或从节点池选择`);
      return;
    }
    if (meta.needsRelayAddr && relay && !serverPool.some((n) => n.addr === relay)) {
      saveServerPool([
        ...serverPool,
        {
          id: `node-${Date.now().toString(36)}`,
          name,
          addr: relay,
          kind: meta.poolKind ?? "relay",
          lastRttMs: null,
          status: "idle",
        },
      ]);
    }
    const plan: RealTestPlanDto = {
      planId: editingPlanId ?? `plan-${Date.now().toString(36)}`,
      planName: name,
      mode: newPlanMode,
      targetAddr: addr,
      relayAddr: meta.needsRelayAddr ? relay : "",
      rounds: 3,
    };
    if (editingPlanId) {
      savePlansForTarget(activePlans.map((p) => (p.planId === editingPlanId ? plan : p)));
      pushLog("ok", `已更新自定义方案「${plan.planName}」`);
    } else {
      savePlansForTarget([...activePlans, plan]);
      pushLog("ok", `已新增方案「${plan.planName}」（点方案右侧『连接桌面』即可使用）`);
    }
    setNewPlanName("");
    setNewPlanAddr("");
    setNewPlanRelay("");
    setEditingPlanId(null);
    setShowAddPlan(false);
  }, [
    activePlans,
    baseTargetIp,
    defaultRelayAddr,
    editingPlanId,
    newPlanAddr,
    newPlanMode,
    newPlanName,
    newPlanRelay,
    pushLog,
    savePlansForTarget,
    saveServerPool,
    selectedStunAddr,
    serverPool,
    showToast,
  ]);

  const handleDeletePlan = useCallback(
    (planId: string) => {
      savePlansForTarget(activePlans.filter((p) => p.planId !== planId));
      pushLog("info", "已移除该绑定方案");
    },
    [activePlans, pushLog, savePlansForTarget],
  );

  // ── 场景 1：局域网扫描 ──
  const handleScanLan = useCallback(async () => {
    setLanScanning(true);
    try {
      const list = await discoverDevices();
      setLanFound(list);
      if (list.length > 0 && !lanIpInput) {
        setLanIpInput(list[0]!.addr.replace(/:21118$/, ""));
      }
      showToast(
        list.length > 0
          ? `发现 ${list.length} 台同网段设备，点击即可填入连接`
          : "暂未扫描到广播应答，可直接手动输入对方局域网 IP",
      );
    } catch (e) {
      showToast(`扫描失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLanScanning(false);
    }
  }, [lanIpInput, showToast]);

  // ── 场景 2：被控端生成真实 STUN 打洞连接码 ──
  const handleGenerateP2pHostCode = useCallback(async () => {
    setP2pHostBusy(true);
    try {
      const info = await labP2pHostOpen(selectedStunAddr);
      setP2pHostInfo(info);
      await copyTextSafe(info.token);
      pushLog(
        "ok",
        `本机打洞监听已开启：公网洞口 ${info.mappedAddr}（已自动复制 rd-p2p:// 连接码，10分钟保活中）`,
      );
      showToast("已生成并复制本机打洞连接码！发给控制端粘贴即可直连");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      pushLog("warn", `生成打洞连接码失败：${msg}`);
      showToast(msg);
    } finally {
      setP2pHostBusy(false);
    }
  }, [pushLog, selectedStunAddr, showToast]);

  // ── 场景 2：被控端粘贴回执码协助双向开洞 ──
  const handleHostAssistPunch = useCallback(async () => {
    if (!p2pReceiptInput.trim()) {
      showToast("请先粘贴控制端发来的 rd-punch:// 回执码");
      return;
    }
    setP2pPunchingPeer(true);
    try {
      const msg = await labP2pHostPunchPeer(p2pReceiptInput.trim());
      pushLog("ok", msg);
      showToast("双向开洞脉冲已发出！请让对方立刻点「完成打洞连接」");
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setP2pPunchingPeer(false);
    }
  }, [p2pReceiptInput, pushLog, showToast]);

  // ── 场景 2：被控端一键生成 Iroh 全自动口令（免 VPS、免回执码） ──
  const handleGenerateIrohTicket = useCallback(async () => {
    setIrohHostBusy(true);
    try {
      const info = await labIrohHostOpen();
      setIrohHostInfo(info);
      await copyTextSafe(info.ticket);
      pushLog("ok", `Iroh 全自动 P2P 已就绪（节点 ${info.nodeId.slice(0, 12)}… · 配对码 ${info.pairCode}），已自动复制口令`);
      showToast("已复制 rd-iroh:// 全自动口令，发给控制端粘贴即可一步进桌面！");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      pushLog("warn", `开启 Iroh 全自动 P2P 失败：${msg}`);
      showToast(msg);
    } finally {
      setIrohHostBusy(false);
    }
  }, [pushLog, showToast]);

  // ── 场景 2：控制端粘贴 rd-iroh:// 或 rd-p2p:// 连接码发起直连 ──
  const handleConnectByP2pToken = useCallback(async () => {
    const raw = p2pTokenInput.trim();
    if (!raw) {
      showToast("请粘贴被控端生成的 rd-iroh:// 或 rd-p2p:// 连接码");
      return;
    }
    setP2pCtrlBusy(true);
    try {
      const isIroh = raw.toLowerCase().startsWith("rd-iroh://");
      const res = isIroh
        ? await labIrohConnectTicket(raw)
        : await labP2pConnectToken(raw, undefined, selectedStunAddr);
      if (res.ok && res.device) {
        setP2pReverseCode(null);
        setP2pLiveStatus(null);
        setPendingPair(null);
        pushLog("ok", res.detail);
        await refreshDevicesAndStatus();
        enterRemoteDesktop(res.device.id);
        return;
      }
      if (res.needPairCode) {
        setP2pReverseCode(null);
        setP2pLiveStatus(null);
        setPendingPair({
          kind: "p2p",
          tokenOrAddr: p2pTokenInput.trim(),
          stunAddr: selectedStunAddr,
          prompt: res.detail,
        });
        setPairCodeInput("");
        showToast("已打通！请输入对方 6 位配对码");
        return;
      }
      if (res.needReversePunch) {
        setP2pReverseCode(res.reverseCode);
        setP2pLiveStatus({
          txPulses: res.txPulses ?? 0,
          rxPulses: res.rxPulses ?? 0,
          ctrlNatType: res.ctrlNatType ?? "unknown",
          hostNatType: res.hostNatType ?? "unknown",
          attemptCount: res.attemptCount ?? 1,
          detail: res.detail,
          punchedPeer: null,
        });
        await copyTextSafe(res.reverseCode);
        pushLog(
          (res.attemptCount ?? 1) > 1 ? "warn" : "info",
          `${res.detail}（回执码：${res.reverseCode}）`,
        );
        showToast(
          (res.attemptCount ?? 1) > 1
            ? `第 ${res.attemptCount} 次检测：已发 ${res.txPulses ?? 0} 包 / 收包 ${res.rxPulses ?? 0}（详见下方诊断框）`
            : "已复制回执码！发给被控端点「协助开洞」，打通瞬间将自动连入桌面",
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      pushLog("warn", `打洞连接异常：${msg}`);
      showToast(msg);
    } finally {
      setP2pCtrlBusy(false);
    }
  }, [
    enterRemoteDesktop,
    p2pTokenInput,
    pushLog,
    refreshDevicesAndStatus,
    selectedStunAddr,
    showToast,
  ]);

  // ── 控制端处于等待双向开洞状态时：每秒实时刷新脉冲计数，收到对方开洞包立即零点击自动连入桌面！ ──
  const autoConnectingRef = useRef(false);
  useEffect(() => {
    if (!p2pReverseCode) {
      autoConnectingRef.current = false;
      return undefined;
    }
    const iv = window.setInterval(() => {
      void labP2pCheckStatus()
        .then((st) => {
          setP2pLiveStatus((prev) =>
            prev
              ? {
                  ...prev,
                  txPulses: st.txPulses,
                  rxPulses: st.rxPulses,
                  ctrlNatType: st.ctrlNatType || prev.ctrlNatType,
                  punchedPeer: st.punchedPeer,
                }
              : prev,
          );
          if (st.punchedPeer && !autoConnectingRef.current && !p2pCtrlBusy) {
            autoConnectingRef.current = true;
            pushLog("ok", `🎯 检测到对方开洞回包 (${st.punchedPeer})！正在自动完成握手进入桌面…`);
            void handleConnectByP2pToken().finally(() => {
              autoConnectingRef.current = false;
            });
          }
        })
        .catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(iv);
  }, [handleConnectByP2pToken, p2pCtrlBusy, p2pReverseCode, pushLog]);

  // ── 一键复制完整排障日志（含系统底层 rd-app.log + P2P 槽位收发包计数 + 界面事件日志） ──
  const handleCopyDiagnosticLog = useCallback(async () => {
    try {
      const backendLog = await labExportDiagnosticLog();
      const uiTail = eventLogs
        .slice(-25)
        .map((l) => `[${l.time}] [${l.level.toUpperCase()}] ${l.text}`)
        .join("\n");
      const full = `${backendLog}\n${frameDiagnosticReport()}\n--- 实验室前端交互记录 ---\n${uiTail}\n`;
      await copyTextSafe(full);
      pushLog("ok", "已将完整排障诊断日志复制到剪贴板，可直接粘贴发给开发者！");
      showToast("📋 已复制排障诊断日志！直接粘贴发给开发者即可");
    } catch (e) {
      showToast(`导出日志失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [eventLogs, pushLog, showToast]);

  // ── 场景 3：虚拟组网动作（安装 / 生成房间 / 加入房间 / 扫描在线成员） ──
  const handleScanAllMeshPeers = useCallback(async () => {
    setScanningMesh(true);
    try {
      const [st, list] = await Promise.all([
        easytierDetectStatus().catch(() => null),
        labScanMeshPeers().catch(() => [] as MeshPeerItemDto[]),
      ]);
      if (st) setEtStatus(st);
      setMeshPeers(list);
      showToast(
        list.length > 0
          ? `已发现 ${list.length} 台虚拟组网/局域网在线设备`
          : "暂未发现其他在线组网成员（请确认对方已加入同一组网口令）",
      );
    } finally {
      setScanningMesh(false);
    }
  }, [showToast]);

  const handleEtAction = useCallback(
    async (action: "install" | "invite" | "join") => {
      setEtBusy(true);
      try {
        if (action === "install") {
          const res = await easytierAutoInstall();
          pushLog("ok", res.detail);
          showToast("EasyTier 下载安装完成！现在可直接创建或加入组网房间");
        } else if (action === "invite") {
          const peers = selectedEtBootstrap
            ? [selectedEtBootstrap]
            : serverPool
                .filter((n) => inferNodeKind(n) === "easytier")
                .slice(0, 3)
                .map((n) => n.addr);
          const res = await easytierGenerateInvite(peers);
          setEtInviteCode(res.inviteCode);
          await copyTextSafe(res.inviteCode);
          pushLog("ok", res.hint);
          showToast("房间已创建并免重启启动！口令已复制，发给对方粘贴即可");
        } else if (action === "join") {
          if (!etJoinInput.trim()) {
            showToast("请先粘贴对方发来的 rd-et:// 组网口令");
            return;
          }
          const res = await easytierJoinInvite(etJoinInput.trim());
          setEtInviteCode(res.inviteCode);
          pushLog("ok", res.hint);
          showToast("已加入房间并后台启动！点击「刷新在线成员」即可看到对方");
        }
        const st = await easytierDetectStatus();
        setEtStatus(st);
        const list = await labScanMeshPeers().catch(() => [] as MeshPeerItemDto[]);
        setMeshPeers(list);
      } catch (e) {
        showToast(`EasyTier 操作失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setEtBusy(false);
      }
    },
    [etJoinInput, pushLog, selectedEtBootstrap, serverPool, showToast],
  );

  // ── 场景 4：自建中转保存热上线 & 9位ID一键连接 ──
  const handleSaveRelayHot = useCallback(async () => {
    const addr = relayInputAddr.trim();
    if (!addr) {
      showToast("请填写自建 rd-relay 服务器地址（如 1.2.3.4:21118）");
      return;
    }
    setSavingRelay(true);
    try {
      await setRelayAddr(addr);
      setDefaultRelayAddr(addr);
      const info = await relayIdStatus();
      setRelayIdInfo(info);
      pushLog("ok", `已保存并免重启热连接中转服务器 ${addr}，本机 9 位 ID（${info.numericId}）已上线！`);
      showToast(`中转已生效！本机 9 位 ID：${info.numericId}`);
    } catch (e) {
      showToast(`保存中转失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSavingRelay(false);
    }
  }, [pushLog, relayInputAddr, showToast]);

  const handleLookupNumericId = useCallback(async () => {
    const id = peerNumericId.replace(/\s+/g, "").trim();
    const relay = relayInputAddr.trim() || relayIdInfo?.relayAddr || defaultRelayAddr;
    if (!id) {
      showToast("请先输入对方的 9 位设备 ID");
      return;
    }
    if (!relay) {
      showToast("请先在第 1 步填写或通过 SSH 一键部署自建中转地址");
      return;
    }
    try {
      const res = await relayResolveId(relay, id);
      setRelayLookupRes(res);
      pushLog(res.online ? "ok" : "warn", `9位ID ${id}：${res.detail}`);
    } catch (e) {
      showToast(`查询失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [defaultRelayAddr, peerNumericId, pushLog, relayIdInfo?.relayAddr, relayInputAddr, showToast]);

  const handleConnectNumericId = useCallback(async () => {
    const id = peerNumericId.replace(/\s+/g, "").trim();
    const relay = relayInputAddr.trim() || relayIdInfo?.relayAddr || defaultRelayAddr;
    if (!id) {
      showToast("请输入对方的 9 位设备 ID");
      return;
    }
    if (!relay) {
      showToast("请先在第 1 步配置自建中转服务器地址");
      return;
    }
    setConnectingBusy(true);
    try {
      const res = await connectByRelayId({
        relayAddr: relay,
        numericId: id,
        code: relayPairCode.trim() || undefined,
      });
      if (res.needPairCode) {
        setPendingPair({
          kind: "relay_id",
          relayAddr: relay,
          numericId: id,
          prompt: res.detail,
        });
        setPairCodeInput("");
        showToast("已找到并连通对方！请输入 6 位配对码");
        return;
      }
      if (res.ok && res.device) {
        setPendingPair(null);
        pushLog("ok", res.detail);
        recordHistory({
          name: res.device.name || `9位ID ${id}`,
          mode: "relay",
          targetAddr: id,
          relayAddr: relay,
          ok: true,
          detail: res.detail,
        });
        await refreshDevicesAndStatus();
        enterRemoteDesktop(res.device.id);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      recordHistory({
        name: `9位ID ${id}`,
        mode: "relay",
        targetAddr: id,
        relayAddr: relay,
        ok: false,
        detail: msg,
      });
      pushLog("warn", `9位ID 连接失败：${msg}`);
      showToast(msg);
    } finally {
      setConnectingBusy(false);
    }
  }, [
    defaultRelayAddr,
    enterRemoteDesktop,
    peerNumericId,
    pushLog,
    refreshDevicesAndStatus,
    relayIdInfo?.relayAddr,
    relayInputAddr,
    relayPairCode,
    showToast,
  ]);

  // ── SSH 一键部署自建中转 ──
  const handleSshDeploy = useCallback(async () => {
    if (!sshHost.trim()) {
      showToast("请先填写 VPS 公网 IP 或域名");
      return;
    }
    if (sshAuthMode === "password" && !sshPassword) { showToast("请填写SSH密码"); return; }
    setSshBusy(true);
    setSshResult(null);
    try {
      const normalized = normalizeSshInput({
        host: sshHost,
        port: sshPort,
        user: sshUser,
        keyPath: sshKeyPath,
      });
      const hostKey = await sshIdentity.authorize(normalized.host, normalized.port);
      if (!hostKey) return;
      const password = sshPassword; setSshPassword("");
      const res = await deployRelaySsh({
        host: normalized.host,
        port: normalized.port,
        user: normalized.user,
        keyPath: normalized.keyPath,
        authMode: sshAuthMode,
        password: sshAuthMode === "password" ? password : "",
        hostKey,
        relayPort: sshMode === "easytier" ? 11010 : 21118,
        mode: sshMode,
        domain: sshDomain.trim(),
      });
      setSshResult(res);
      if (res.ok && res.relayAddr) {
        if (sshMode === "easytier") {
          setSelectedEtBootstrap(res.relayAddr);
          saveServerPool([
            ...serverPool.filter((n) => n.addr !== res.relayAddr),
            {
              id: `et-ssh-${Date.now().toString(36)}`,
              name: sshName.trim() || `自建 EasyTier (${normalized.host})`,
              addr: res.relayAddr,
              kind: "easytier",
              lastRttMs: null,
              status: "ok",
            },
          ]);
          setActiveGuide("mesh");
          pushLog("ok", `EasyTier 引导节点 SSH 部署成功：${res.relayAddr}（${res.summary}）`);
          showToast(res.summary || `EasyTier 引导节点已就绪：${res.relayAddr}`);
        } else {
          await setRelayAddr(res.relayAddr, res.relaySecret);
          setDefaultRelayAddr(res.relayAddr);
          setRelayInputAddr(res.relayAddr);
          const info = await relayIdStatus().catch(() => null);
          if (info) setRelayIdInfo(info);
          saveServerPool([
            ...serverPool,
            {
              id: `ssh-${Date.now().toString(36)}`,
              name: sshName.trim() || `自建中转 (${normalized.host})`,
              addr: res.relayAddr,
              kind: "relay",
              lastRttMs: null,
              status: "ok",
            },
          ]);
          setShowInlineSsh(false);
          pushLog("ok", `SSH 一键部署成功：${res.relayAddr}（${res.summary}）`);
          showToast(res.summary || `部署成功并已生效：${res.relayAddr}`);
        }
      } else {
        const detail = res.log.trim() ? ` | 详情：${res.log.trim()}` : "";
        pushLog("warn", `${res.summary || "SSH 部署未完成"}${detail}`);
        showToast(res.summary || "SSH 部署未完成，请查看下方诊断日志");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      pushLog("warn", `SSH 部署失败：${msg}`);
      showToast(`SSH 部署失败：${msg}`);
    } finally {
      setSshBusy(false);
    }
  }, [
    pushLog,
    saveServerPool,
    serverPool,
    showToast,
    sshDomain,
    sshHost,
    sshKeyPath,
    sshMode,
    sshName,
    sshPort,
    sshUser,
    sshAuthMode, sshPassword, sshIdentity,
  ]);

  // ── 节点池操作：拉取公共源 / 批量导入 / 并发测速 ──
  const handleFetchPublicNodes = useCallback(async () => {
    setFetchingPublic(true);
    try {
      if (customSubUrl.trim()) {
        window.localStorage.setItem("rd.labCustomSubUrl", customSubUrl.trim());
      }
      const res = await labFetchPublicNodes(customSubUrl || undefined);
      const existing = new Set(serverPool.map((n) => n.addr.toLowerCase()));
      const added: RelayNodeItem[] = [];
      for (const n of res.nodes) {
        if (!existing.has(n.addr.toLowerCase())) {
          existing.add(n.addr.toLowerCase());
          added.push({
            id: `pub-${Date.now().toString(36)}-${added.length}`,
            name: n.name,
            addr: n.addr,
            kind: n.kind,
            region: n.region,
            source: n.source,
            lastRttMs: null,
            status: "idle",
          });
        }
      }
      saveServerPool([...serverPool, ...added]);
      res.logs.forEach((l) => pushLog("info", l));
      showToast(`已同步公共节点池：新增 ${added.length} 个节点`);
    } catch (e) {
      showToast(`拉取公共节点失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setFetchingPublic(false);
    }
  }, [customSubUrl, pushLog, saveServerPool, serverPool, showToast]);

  const handleBatchImportNodes = useCallback(() => {
    const lines = batchText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));
    if (lines.length === 0) return;
    const existing = new Set(serverPool.map((n) => n.addr.toLowerCase()));
    const added: RelayNodeItem[] = [];
    for (const line of lines) {
      const [addrPart, namePart] = line.split(/\s+/);
      const addr = (addrPart ?? "").trim();
      if (!addr || existing.has(addr.toLowerCase())) continue;
      existing.add(addr.toLowerCase());
      const kind: PoolNodeKind =
        batchKind === "auto" ? inferNodeKind({ addr, name: namePart ?? addr }) : batchKind;
      added.push({
        id: `imp-${Date.now().toString(36)}-${added.length}`,
        name: namePart?.trim() || `${kind.toUpperCase()} · ${addr.slice(0, 24)}`,
        addr,
        kind,
        lastRttMs: null,
        status: "idle",
      });
    }
    saveServerPool([...serverPool, ...added]);
    setBatchText("");
    showToast(`已导入 ${added.length} 个自定义节点`);
  }, [batchKind, batchText, saveServerPool, serverPool, showToast]);

  const handleProbeAllPool = useCallback(async () => {
    const targets = serverPool.filter(
      (n) => poolFilter === "all" || inferNodeKind(n) === poolFilter,
    );
    if (targets.length === 0) return;
    setProbingPool(true);
    const results = await Promise.all(
      targets.map(async (node) => {
        const k = inferNodeKind(node);
        try {
          const r = await labProbeNode(k, node.addr);
          return {
            ...node,
            kind: k,
            lastRttMs: r.rttMs,
            mappedAddr: r.mappedAddr,
            status: r.ok ? ("ok" as const) : ("fail" as const),
          };
        } catch {
          return { ...node, status: "fail" as const };
        }
      }),
    );
    const byId = new Map(results.map((r) => [r.id, r]));
    const merged = serverPool
      .map((n) => byId.get(n.id) ?? n)
      .sort((a, b) => (a.lastRttMs ?? 99999) - (b.lastRttMs ?? 99999));
    saveServerPool(merged);
    setProbingPool(false);
    showToast(`已完成 ${targets.length} 个节点并发测速并按延迟排序`);
  }, [poolFilter, saveServerPool, serverPool, showToast]);

  const handleProbeOneNode = useCallback(
    async (node: RelayNodeItem) => {
      setProbingNodeId(node.id);
      const k = inferNodeKind(node);
      try {
        const r = await labProbeNode(k, node.addr);
        saveServerPool(
          serverPool.map((n) =>
            n.id === node.id
              ? {
                  ...n,
                  kind: k,
                  lastRttMs: r.rttMs,
                  mappedAddr: r.mappedAddr,
                  status: r.ok ? "ok" : "fail",
                }
              : n,
          ),
        );
        pushLog(r.ok ? "ok" : "warn", `${node.name}：${r.detail}`);
      } finally {
        setProbingNodeId(null);
      }
    },
    [pushLog, saveServerPool, serverPool],
  );

  const visiblePool = serverPool.filter((n) => {
    const k = inferNodeKind(n);
    if (k === "stun") return false;
    return poolFilter === "all" || k === poolFilter;
  });
  const busyAny = smartRacing || runningBatch || testingPlanId !== null;

  /** 常用站点排序：置顶优先，其次按最近使用/创建时间倒序。 */
  const orderedSites = [...savedSites].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt);
  });

  /** 一键连接某个常用站点或历史记录。 */
  const handleConnectSavedEntry = useCallback(
    async (entry: { name: string; mode: RemotePlanMode; targetAddr: string; relayAddr?: string; siteId?: string }) => {
      if (entry.siteId) {
        saveSites(
          savedSites.map((s) => (s.id === entry.siteId ? { ...s, lastUsedAt: Date.now() } : s)),
        );
      }
      if (entry.mode === "punch") {
        setP2pRole("ctrl");
        setP2pTokenInput(entry.targetAddr);
        setActiveGuide("p2p");
        showToast("已填入打洞码，点击「连接桌面」开始穿透");
        return;
      }
      const digitsOnly = entry.targetAddr.replace(/\s+/g, "");
      if (entry.mode === "relay" && /^\d{9}$/.test(digitsOnly)) {
        const relay = entry.relayAddr?.trim() || defaultRelayAddr || relayInputAddr.trim();
        if (!relay) {
          setPeerNumericId(entry.targetAddr);
          setRelayRole("ctrl");
          setActiveGuide("relay");
          showToast("请先配置自建中转服务器地址");
          return;
        }
        setConnectingBusy(true);
        try {
          const res = await connectByRelayId({ relayAddr: relay, numericId: digitsOnly });
          if (res.needPairCode) {
            setPendingPair({
              kind: "relay_id",
              relayAddr: relay,
              numericId: digitsOnly,
              name: entry.name,
              prompt: res.detail,
            });
            setPairCodeInput("");
            showToast("已连通对方，请输入 6 位配对码");
            return;
          }
          if (res.ok && res.device) {
            recordHistory({
              name: entry.name,
              mode: "relay",
              targetAddr: digitsOnly,
              relayAddr: relay,
              ok: true,
              detail: res.detail,
            });
            await refreshDevicesAndStatus();
            enterRemoteDesktop(res.device.id);
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          recordHistory({
            name: entry.name,
            mode: "relay",
            targetAddr: digitsOnly,
            relayAddr: relay,
            ok: false,
            detail: msg,
          });
          showToast(`连接失败：${msg}`);
        } finally {
          setConnectingBusy(false);
        }
        return;
      }
      await executeDirectOrMeshConnect({
        targetAddr: entry.targetAddr,
        relayAddr: entry.relayAddr,
        name: entry.name,
        mode: entry.mode,
      });
    },
    [
      defaultRelayAddr,
      enterRemoteDesktop,
      executeDirectOrMeshConnect,
      recordHistory,
      refreshDevicesAndStatus,
      relayInputAddr,
      saveSites,
      savedSites,
      showToast,
    ],
  );

  const handleSaveNewSite = () => {
    const addr = siteAddrInput.trim();
    if (!addr) {
      showToast("请先填写目标地址或 9 位 ID");
      return;
    }
    if (editingSiteId) {
      const cleanName = siteNameInput.trim() || `${MODE_META[siteModeInput].shortLabel} · ${addr}`;
      saveSites(
        savedSites.map((s) =>
          s.id === editingSiteId
            ? {
                ...s,
                name: cleanName,
                mode: siteModeInput,
                targetAddr: addr,
                relayAddr: siteRelayInput.trim() || undefined,
                note: siteNoteInput.trim() || undefined,
              }
            : s,
        ),
      );
      showToast(`已保存站点「${cleanName}」`);
    } else {
      upsertSavedSite({
        name: siteNameInput,
        mode: siteModeInput,
        targetAddr: addr,
        relayAddr: siteRelayInput,
        note: siteNoteInput,
      });
    }
    setEditingSiteId(null);
    setSiteNameInput("");
    setSiteAddrInput("");
    setSiteRelayInput("");
    setSiteNoteInput("");
    setShowAddSite(false);
  };

  const startEditSite = (site: SavedSite) => {
    setEditingSiteId(site.id);
    setSiteNameInput(site.name);
    setSiteModeInput(site.mode);
    setSiteAddrInput(site.targetAddr);
    setSiteRelayInput(site.relayAddr ?? "");
    setSiteNoteInput(site.note ?? "");
    setShowAddSite(true);
  };

  /** 左侧导航每项下方的一行状态说明。 */
  const sectionSub = (id: LabSection): { tone: "ok" | "idle"; text: string } => {
    switch (id) {
      case "overview":
        return savedSites.length > 0
          ? { tone: "ok", text: `${savedSites.length} 个常用站点` }
          : { tone: "idle", text: "站点 · 历史 · 寻优" };
      case "methods":
        return { tone: "ok", text: `${SCHEME_FAMILIES.length} 种方式 · 含节点图` };
      case "atlas":
        return { tone: "ok", text: "链路分类 · 节点连线" };
      case "speedtest":
        return { tone: "idle", text: "多线路真机对比" };
      case "servers":
        return defaultRelayAddr
          ? { tone: "ok", text: `中转在线 · ${visiblePool.length} 节点` }
          : { tone: "idle", text: "SSH 部署与节点池" };
      case "tuning":
        return { tone: "idle", text: "4K@144Hz · 弱网" };
      case "logs":
        return { tone: "idle", text: `${eventLogs.length} 条记录` };
    }
  };

  const renderNavItem = (id: LabSection, title: string) => {
    const sub = sectionSub(id);
    const active = section === id;
    return (
      <button
        key={id}
        type="button"
        aria-current={active ? "page" : undefined}
        className={active ? `${styles.navItem} ${styles.navItemActive}` : styles.navItem}
        onClick={() => setSection(id)}
      >
        <span className={styles.navItemTitle}>{title}</span>
        <span className={styles.navItemSub} data-tone={sub.tone}>
          {sub.text}
        </span>
      </button>
    );
  };

  const startEditPlan = (plan: RealTestPlanDto) => {
    setEditingPlanId(plan.planId);
    setNewPlanName(plan.planName);
    setNewPlanMode(plan.mode);
    setNewPlanAddr(plan.targetAddr);
    setNewPlanRelay(plan.relayAddr);
    setShowAddPlan(true);
    setSection("overview");
  };

  /** 方案列表：概览页展示全部，连接方式分区只展示本方式的方案。 */
  const renderPlanList = (plans: RealTestPlanDto[]) => (
    <ul className={styles.planList}>
      {plans.map((plan) => {
        const res = realResults[plan.planId];
        const isConfirmed = confirmedPlanId === plan.planId;
        const meta = MODE_META[plan.mode];
        return (
          <li
            key={plan.planId}
            className={isConfirmed ? `${styles.planRow} ${styles.planRowConfirmed}` : styles.planRow}
          >
            <div className={styles.planInfo}>
              <div className={styles.planTitleLine}>
                <span className={styles.modeTag}>{meta.shortLabel}</span>
                <strong>{plan.planName}</strong>
                {isConfirmed && <span className={styles.defaultTag}>默认</span>}
              </div>
              <span className={styles.planAddrText}>
                {meta.needsRelayAddr
                  ? `节点：${plan.relayAddr || "未填写"}`
                  : `目标：${plan.targetAddr || baseTargetIp || "未填写"}`}
                {res ? ` · ${res.routeDetail}` : ""}
              </span>
            </div>
            <div className={styles.planMetrics}>
              {res ? (
                <span className={res.ok ? styles.rttBadgeOk : styles.rttBadgeFail}>
                  {res.ok && res.avgRttMs !== null
                    ? `${res.avgRttMs.toFixed(1)} ms · 丢包 ${res.lossPct}%`
                    : "不可达"}
                </span>
              ) : (
                <span className={styles.rttBadgeIdle}>未测速</span>
              )}
            </div>
            <div className={styles.planActions}>
              <button
                type="button"
                className={styles.btnGhost}
                disabled={testingPlanId === plan.planId}
                onClick={() => void probeSinglePlan(plan)}
              >
                {testingPlanId === plan.planId ? "测速中…" : "实测"}
              </button>
              {!isConfirmed && plan.mode !== "punch" && (
                <button
                  type="button"
                  className={styles.btnGhost}
                  onClick={() => void handleConfirmPlan(plan)}
                >
                  设为默认
                </button>
              )}
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() =>
                  upsertSavedSite({
                    name: plan.planName,
                    mode: plan.mode,
                    targetAddr: plan.targetAddr || baseTargetIp || plan.relayAddr,
                    relayAddr: plan.relayAddr || undefined,
                  })
                }
              >
                存为站点
              </button>
              <button type="button" className={styles.btnGhost} onClick={() => startEditPlan(plan)}>
                编辑
              </button>
              {activePlans.length > 1 && (
                <button
                  type="button"
                  className={`${styles.btnGhost} ${styles.btnGhostDanger}`}
                  onClick={() => handleDeletePlan(plan.planId)}
                >
                  删除
                </button>
              )}
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={connectingBusy}
                onClick={() => void handleConnectPlan(plan)}
              >
                {plan.mode === "punch" ? "去打洞连接" : "连接桌面"}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );

  /** SSH 一键部署表单（「节点与部署」完整版 / 「自建中转」内联版共用）。 */
  const renderSshForm = (withMode: boolean) => (
    <div className={styles.sshForm}>
      <div className={styles.planFormRow}>
        <input
          type="text"
          className={styles.textInput}
          value={sshHost}
          onChange={(e) => setSshHost(e.currentTarget.value)}
          placeholder="服务器公网 IP 或域名（如 47.x.x.x）"
          aria-label="SSH 服务器主机"
        />
        <input
          type="text"
          className={styles.smallInput}
          value={sshPort}
          onChange={(e) => setSshPort(e.currentTarget.value)}
          placeholder="22"
          aria-label="SSH 端口"
        />
        <input
          type="text"
          className={styles.smallInput}
          value={sshUser}
          onChange={(e) => setSshUser(e.currentTarget.value)}
          placeholder="root"
          aria-label="SSH 用户名"
        />
        {withMode && (
          <select
            className={styles.select}
            aria-label="部署模式"
            value={sshMode}
            onChange={(e) => setSshMode(e.target.value as "udp" | "docker" | "easytier")}
          >
            <option value="udp">原生 rd-relay UDP (21118 · 免Docker)</option>
            <option value="easytier">EasyTier 引导节点 (11010 · 免Docker)</option>
            <option value="docker">Docker HTTPS/WSS (443)</option>
          </select>
        )}
      </div>
      <div className={styles.planFormRow}>
        {sshAuthMode === "key" && <input
          type="text"
          className={styles.textInput}
          value={sshKeyPath}
          onChange={(e) => setSshKeyPath(e.currentTarget.value)}
          placeholder="私钥路径（留空自动使用 ~/.ssh/id_ed25519 或 id_rsa）"
          aria-label="SSH 私钥路径"
        />}
        <SshCredentials mode={sshAuthMode} onMode={setSshAuthMode} password={sshPassword} onPassword={setSshPassword} busy={sshBusy} />
        {sshIdentity.view}
        <input
          type="text"
          className={styles.textInput}
          value={sshName}
          onChange={(e) => setSshName(e.currentTarget.value)}
          placeholder="备注名（可选，如：阿里云上海中转）"
          aria-label="自建节点备注名"
        />
        {withMode && sshMode === "docker" && (
          <input
            type="text"
            className={styles.textInput}
            value={sshDomain}
            onChange={(e) => setSshDomain(e.currentTarget.value)}
            placeholder="已解析域名（如 relay.example.com）"
            aria-label="Docker HTTPS 域名"
          />
        )}
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary}`}
          disabled={sshBusy || !sshHost.trim()}
          onClick={() => void handleSshDeploy()}
        >
          {sshBusy ? "正在上传并部署…" : "一键上传部署并自动回填"}
        </button>
      </div>
      {sshResult && (
        <div className={styles.sshResultBox} data-ok={sshResult.ok}>
          <div className={styles.sshResultSummary}>{sshResult.summary}</div>
          {sshResult.log.trim().length > 0 && <pre className={styles.sshLog}>{sshResult.log}</pre>}
        </div>
      )}
    </div>
  );

  return (
    <section className={drawer ? styles.labDrawer : styles.labPage} aria-label="方案实验室">
      {/* ── 顶栏：极简标题 + 辅助工具入口（去除冗余全局目标输入框） ── */}
      <header className={styles.topBar}>
        <div className={styles.titleGroup}>
          <span className={styles.labBadge}>RD LAB</span>
          <h1 className={styles.labTitle}>方案实验室</h1>
        </div>

        <div className={styles.actionGroup}>
          <button
            type="button"
            className={styles.btnGhost}
            onClick={() => {
              void call<string>("open_switchboard_studio").catch(() => {
                // 非 Tauri 或未安装 sb 时静默忽略，由日志记录
              });
            }}
            title="打开 Switchboard Studio 本地协议搭配台与学习工作台（仅高级模式可见）"
          >
            打开 Switchboard Studio
          </button>
          <button
            type="button"
            className={section === "overview" ? styles.btn : styles.btnGhost}
            onClick={() => setSection(section === "overview" ? "methods" : "overview")}
            title="按网络场景选型、常用站点与历史记录"
          >
            概览与站点
          </button>
          <button
            type="button"
            className={section === "logs" ? styles.btn : styles.btnGhost}
            onClick={() => setSection(section === "logs" ? "methods" : "logs")}
            title="查看实时探测与连接日志，并支持一键复制完整排障报告给 AI"
          >
            日志与排障 ({eventLogs.length})
          </button>
          {drawer && onClose && (
            <button type="button" className={styles.btn} onClick={onClose}>
              收起 (Esc)
            </button>
          )}
        </div>
      </header>

      <div className={styles.labBody}>
        {/* ── 左侧导航：连接与架构 + 工具 ── */}
        <nav className={styles.sideNav} aria-label="实验室导航">
          <span className={styles.navGroupLabel}>连接</span>
          {renderNavItem("methods", "全部连接方式")}
          {renderNavItem("atlas", "架构全景图")}
          <span className={styles.navGroupLabel}>工具</span>
          {TOOL_SECTIONS.map((t) => renderNavItem(t.id, t.title))}
        </nav>

        <div className={styles.labContent}>
          {/* 统一内联 6 位配对码补填（任意分区触发首次连接时置顶出现） */}
          {pendingPair && (
            <div className={styles.pairPromptWrap}>
              <div className={styles.pairPromptCard} role="region" aria-label="输入配对码完成连接">
                <div className={styles.hintTextCol}>
                  <strong>{pendingPair.prompt}</strong>
                  <span>请对方查看软件主界面的「一次性配对码（6 位数字）」，输入后直接进入完整桌面。</span>
                </div>
                <div className={styles.planFormRow}>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    className={styles.codeInput}
                    value={pairCodeInput}
                    onChange={(e) =>
                      setPairCodeInput(e.currentTarget.value.replace(/\D/g, "").slice(0, 6))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !connectingBusy && !p2pCtrlBusy) {
                        void handleSubmitPendingPair();
                      }
                    }}
                    placeholder="6位数字"
                    aria-label="输入对方 6 位配对码"
                  />
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnPrimary}`}
                    disabled={connectingBusy || p2pCtrlBusy}
                    onClick={() => void handleSubmitPendingPair()}
                  >
                    {connectingBusy || p2pCtrlBusy ? "验证并连接中…" : "完成配对并进入桌面"}
                  </button>
                  <button type="button" className={styles.btn} onClick={() => setPendingPair(null)}>
                    取消
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── 分区：场景概览与站点 ── */}
          {section === "overview" && (
            <div className={styles.centerBody}>
              {/* 场景化选型与开发者教学速查卡（零删减、按场景清晰归类） */}
              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: 10,
                  background: "rgba(30, 41, 59, 0.55)",
                  border: "1px solid rgba(148, 163, 184, 0.22)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                  <strong style={{ fontSize: 13, color: "#f8fafc" }}>
                    多方案场景选型指南（开发者教学 · 可复用底座）
                  </strong>
                  <span style={{ fontSize: 11, color: "#94a3b8" }}>
                    连接、传输与安全模块供远控及端口映射复用；按实际握手与目标环境验证选型
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 8 }}>
                  <div style={{ padding: "8px 10px", borderRadius: 8, background: "rgba(15, 23, 42, 0.65)", border: "1px solid rgba(148,163,184,0.16)" }}>
                    <div style={{ fontWeight: 600, color: "#38bdf8", marginBottom: 3 }}>1. 同局域网 / Wi-Fi</div>
                    <div style={{ color: "#cbd5e1", lineHeight: 1.45 }}>优先尝试 <b>LAN 直连</b>，减少中转开销；帧率与码率按设备能力调节，以实际测量为准。参考 Sunshine + Moonlight。</div>
                  </div>
                  <div style={{ padding: "8px 10px", borderRadius: 8, background: "rgba(15, 23, 42, 0.65)", border: "1px solid rgba(148,163,184,0.16)" }}>
                    <div style={{ fontWeight: 600, color: "#4ade80", marginBottom: 3 }}>2. 跨网免服务器</div>
                    <div style={{ color: "#cbd5e1", lineHeight: 1.45 }}>首选 <b>空间站自动赛马</b> / <b>Iroh</b> / <b>STUN 打洞</b>，先出画面后后台热升级。参考 MeshCentral + crossdesk。</div>
                  </div>
                  <div style={{ padding: "8px 10px", borderRadius: 8, background: "rgba(15, 23, 42, 0.65)", border: "1px solid rgba(148,163,184,0.16)" }}>
                    <div style={{ fontWeight: 600, color: "#fbbf24", marginBottom: 3 }}>3. 严格对称 NAT / 公司防火墙</div>
                    <div style={{ color: "#cbd5e1", lineHeight: 1.45 }}>首选 <b>自建 rd-relay</b>（256 端口生日悖论打洞 + 中转保底）或 <b>EasyTier 组网</b>。</div>
                  </div>
                  <div style={{ padding: "8px 10px", borderRadius: 8, background: "rgba(15, 23, 42, 0.65)", border: "1px solid rgba(148,163,184,0.16)" }}>
                    <div style={{ fontWeight: 600, color: "#c084fc", marginBottom: 3 }}>4. 通用隧道与远程开发</div>
                    <div style={{ color: "#cbd5e1", lineHeight: 1.45 }}>从「工具 → 端口映射」配置 <b>本地↔远端服务</b>，可转发 SSH；实际跨网与权限按目标环境验证。</div>
                  </div>
                </div>
              </div>

              {/* 0) Tailscale 风格：一眼看懂本机网络就绪状态灯条 */}
              <div className={styles.statusStrip} role="group" aria-label="网络通道实时状态">
                <button
                  type="button"
                  className={styles.statusPill}
                  data-tone="ok"
                  onClick={() => setActiveGuide("lan")}
                >
                  <span className={styles.statusDot} aria-hidden="true" />
                  局域网直连就绪
                </button>
                <button
                  type="button"
                  className={styles.statusPill}
                  data-tone={defaultRelayAddr ? "ok" : "idle"}
                  onClick={() => setActiveGuide("relay")}
                >
                  <span className={styles.statusDot} aria-hidden="true" />
                  {defaultRelayAddr ? `自建中转在线 (${defaultRelayAddr})` : "未配置自建中转"}
                </button>
                <button
                  type="button"
                  className={styles.statusPill}
                  data-tone={etStatus?.running ? "ok" : "idle"}
                  onClick={() => setActiveGuide("mesh")}
                >
                  <span className={styles.statusDot} aria-hidden="true" />
                  {etStatus?.running
                    ? `EasyTier 运行中${etStatus.virtualIp ? ` · ${etStatus.virtualIp}` : ""}`
                    : "虚拟组网未启动"}
                </button>
              </div>

              {/* 1) 智能寻优精简条 */}
              <div className={styles.heroCard}>
                <div className={styles.heroText}>
                  <h2 className={styles.heroTitle}>不确定用哪种方式？让软件自动检测</h2>
                  <p className={styles.heroSub}>
                    自动测试已保存线路并识别网络环境，直接推荐最稳、最快的连接方式。
                  </p>
                </div>
                <div className={styles.heroActions}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnPrimary} ${styles.btnLg}`}
                    disabled={busyAny}
                    onClick={() => void runSmartAutoRace()}
                  >
                    {smartRacing ? "正在诊断…" : "一键智能寻优"}
                  </button>
                  <button
                    type="button"
                    className={styles.btn}
                    disabled={busyAny}
                    onClick={() => void runBoundPlansBatch()}
                  >
                    {runningBatch ? "测速中…" : "测已保存方案"}
                  </button>
                </div>
              </div>

              {/* 1.5) 首次使用按场景 3 秒速选（有常用站点后自动让位） */}
              {orderedSites.length === 0 && (
                <div className={styles.quickPickGrid} aria-label="按场景快速选择连接方式">
                  <button
                    type="button"
                    className={styles.quickPickCard}
                    onClick={() => setActiveGuide("lan")}
                  >
                    <strong className={styles.quickPickTitle}>同一 WiFi / 局域网</strong>
                    <span className={styles.quickPickDesc}>零中转，最高 4K@144Hz 原画流畅</span>
                  </button>
                  <button
                    type="button"
                    className={styles.quickPickCard}
                    onClick={() => setActiveGuide("p2p")}
                  >
                    <strong className={styles.quickPickTitle}>异地 · 没有服务器</strong>
                    <span className={styles.quickPickDesc}>免费 P2P 打洞，或用 EasyTier 口令组网</span>
                  </button>
                  <button
                    type="button"
                    className={styles.quickPickCard}
                    onClick={() => setActiveGuide("relay")}
                  >
                    <strong className={styles.quickPickTitle}>异地 · 自建中转</strong>
                    <span className={styles.quickPickDesc}>SSH 一键部署，像 RustDesk 输 9 位 ID 秒连</span>
                  </button>
                </div>
              )}

              {smartHint && (
                <div
                  className={
                    smartHint.level === "warn" ? styles.hintBannerWarn : styles.hintBannerOk
                  }
                >
                  <div className={styles.hintTextCol}>
                    <strong>{smartHint.title}</strong>
                    <span>{smartHint.detail}</span>
                  </div>
                  <div className={styles.hintActions}>
                    {smartHint.bestPlan && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        onClick={() => void handleConnectPlan(smartHint.bestPlan!)}
                      >
                        用此方案连接
                      </button>
                    )}
                    {smartHint.guideTarget && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        onClick={() => setActiveGuide(smartHint.guideTarget!)}
                      >
                        打开「
                        {SCHEME_FAMILIES.find((f) => f.id === smartHint.guideTarget)?.title ?? ""}
                        」→
                      </button>
                    )}
                    <button type="button" className={styles.btnGhost} onClick={() => setSmartHint(null)}>
                      关闭
                    </button>
                  </div>
                </div>
              )}

              {/* 2) 常用站点（收藏） */}
              <div className={styles.planListCard} role="region" aria-label="常用站点">
                <div className={styles.sectionHeadRow}>
                  <div className={styles.hintTextCol}>
                    <h2 className={styles.sectionHeading}>常用站点（{orderedSites.length}）</h2>
                    <span className={styles.stepHint}>
                      把常用的电脑、9 位 ID、虚拟网 IP 或穿透节点收藏起来，下次一点直连。
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => {
                      setEditingSiteId(null);
                      setShowAddSite((v) => !v);
                    }}
                  >
                    {showAddSite ? "收起" : "+ 收藏站点"}
                  </button>
                </div>

                {showAddSite && (
                  <div className={styles.subtleForm}>
                    <div className={styles.planFormRow}>
                      <input
                        type="text"
                        className={styles.textInput}
                        value={siteNameInput}
                        onChange={(e) => setSiteNameInput(e.currentTarget.value)}
                        placeholder="站点名称（如：公司主机 / 家里 NAS）"
                        aria-label="常用站点名称"
                      />
                      <select
                        className={styles.select}
                        aria-label="常用站点连接方式"
                        value={siteModeInput}
                        onChange={(e) => setSiteModeInput(e.target.value as RemotePlanMode)}
                      >
                        {ALL_MODES.map((m) => (
                          <option key={m} value={m}>
                            {MODE_META[m].shortLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className={styles.planFormRow}>
                      <input
                        type="text"
                        className={styles.textInput}
                        value={siteAddrInput}
                        onChange={(e) => setSiteAddrInput(e.currentTarget.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveNewSite();
                        }}
                        placeholder={
                          siteModeInput === "relay"
                            ? "对方 9 位 ID 或 IP（如 482916305）"
                            : MODE_META[siteModeInput].placeholder
                        }
                        aria-label="常用站点目标地址"
                      />
                      {MODE_META[siteModeInput].needsRelayAddr && (
                        <input
                          type="text"
                          className={styles.textInput}
                          value={siteRelayInput}
                          onChange={(e) => setSiteRelayInput(e.currentTarget.value)}
                          placeholder="中转/节点地址（可选，留空用默认中转）"
                          aria-label="常用站点中转地址"
                        />
                      )}
                      <input
                        type="text"
                        className={styles.textInput}
                        value={siteNoteInput}
                        onChange={(e) => setSiteNoteInput(e.currentTarget.value)}
                        placeholder="备注（可选，如：办公桌主力机）"
                        aria-label="常用站点备注"
                      />
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        onClick={handleSaveNewSite}
                      >
                        {editingSiteId ? "保存修改" : "保存站点"}
                      </button>
                      {editingSiteId && (
                        <button
                          type="button"
                          className={styles.btnGhost}
                          onClick={() => {
                            setEditingSiteId(null);
                            setShowAddSite(false);
                          }}
                        >
                          取消
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {orderedSites.length === 0 ? (
                  <p className={styles.emptyHint}>
                    还没有收藏的站点。点击右上角「+ 收藏站点」，或在任意连接方式 / 最近历史中点「存为站点」。
                  </p>
                ) : (
                  <div className={styles.siteGrid}>
                    {orderedSites.map((site) => (
                      <div
                        key={site.id}
                        className={site.pinned ? `${styles.siteCard} ${styles.siteCardPinned}` : styles.siteCard}
                      >
                        <div className={styles.siteCardTop}>
                          <span className={styles.modeTag}>{MODE_META[site.mode].shortLabel}</span>
                          {site.pinned && <span className={styles.defaultTag}>置顶</span>}
                        </div>
                        <strong className={styles.siteName}>{site.name}</strong>
                        <span className={styles.planAddrText}>
                          {site.targetAddr}
                          {site.relayAddr ? ` · ${site.relayAddr}` : ""}
                        </span>
                        {site.note && <span className={styles.siteNote}>{site.note}</span>}
                        <div className={styles.siteCardFoot}>
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={connectingBusy}
                            onClick={() =>
                              void handleConnectSavedEntry({
                                siteId: site.id,
                                name: site.name,
                                mode: site.mode,
                                targetAddr: site.targetAddr,
                                relayAddr: site.relayAddr,
                              })
                            }
                          >
                            连接桌面
                          </button>
                          <div className={styles.siteMiniActions}>
                            <button
                              type="button"
                              className={styles.btnGhost}
                              onClick={() => {
                                void copyTextSafe(site.targetAddr);
                                showToast(`已复制地址：${site.targetAddr}`);
                              }}
                            >
                              复制
                            </button>
                            <button
                              type="button"
                              className={styles.btnGhost}
                              onClick={() => startEditSite(site)}
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              className={styles.btnGhost}
                              onClick={() =>
                                saveSites(
                                  savedSites.map((s) =>
                                    s.id === site.id ? { ...s, pinned: !s.pinned } : s,
                                  ),
                                )
                              }
                            >
                              {site.pinned ? "取消置顶" : "置顶"}
                            </button>
                            <button
                              type="button"
                              className={`${styles.btnGhost} ${styles.btnGhostDanger}`}
                              onClick={() => {
                                saveSites(savedSites.filter((s) => s.id !== site.id));
                                showToast(`已移除站点「${site.name}」`);
                              }}
                            >
                              删除
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3) 最近连接历史 */}
              <div className={styles.planListCard} role="region" aria-label="最近连接历史">
                <div className={styles.sectionHeadRow}>
                  <h2 className={styles.sectionHeading}>最近连接历史（{connHistory.length}）</h2>
                  {connHistory.length > 0 && (
                    <button
                      type="button"
                      className={styles.btnGhost}
                      onClick={() => {
                        setConnHistory([]);
                        persistConnHistory([]);
                        showToast("已清空连接历史");
                      }}
                    >
                      清空历史
                    </button>
                  )}
                </div>

                {connHistory.length === 0 ? (
                  <p className={styles.emptyHint}>
                    暂无连接记录。每次通过任意方式发起连接后会自动记在这里，方便下次一键重连或存为站点。
                  </p>
                ) : (
                  <ul className={styles.planList}>
                    {connHistory.slice(0, 8).map((h) => (
                      <li key={h.id} className={styles.planRow} style={{ overflow: "hidden" }}>
                        <div className={styles.planInfo} style={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
                          <div className={styles.planTitleLine} style={{ minWidth: 0, flexWrap: "wrap" }}>
                            <span className={styles.modeTag}>{MODE_META[h.mode].shortLabel}</span>
                            <strong
                              title={h.name}
                              style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}
                            >
                              {h.name}
                            </strong>
                            <span className={h.ok ? styles.rttBadgeOk : styles.rttBadgeFail}>
                              {h.ok ? "成功" : "失败"}
                            </span>
                            <span className={styles.historyTime}>{formatRelativeTime(h.timestamp)}</span>
                          </div>
                          <span
                            className={styles.planAddrText}
                            title={`${h.targetAddr}${h.relayAddr ? ` · ${h.relayAddr}` : ""}`}
                            style={{
                              display: "block",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              maxWidth: "100%",
                            }}
                          >
                            {h.targetAddr}
                            {h.relayAddr ? ` · ${h.relayAddr}` : ""}
                          </span>
                        </div>
                        <div className={styles.planActions}>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            onClick={() =>
                              upsertSavedSite({
                                name: h.name,
                                mode: h.mode,
                                targetAddr: h.targetAddr,
                                relayAddr: h.relayAddr,
                              })
                            }
                          >
                            存为站点
                          </button>
                          <button
                            type="button"
                            className={styles.btn}
                            disabled={connectingBusy}
                            onClick={() =>
                              void handleConnectSavedEntry({
                                name: h.name,
                                mode: h.mode,
                                targetAddr: h.targetAddr,
                                relayAddr: h.relayAddr,
                              })
                            }
                          >
                            重连
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* 4) 当前目标已绑定方案 */}
              <div className={styles.planListCard}>
                <div className={styles.sectionHeadRow}>
                  <h2 className={styles.sectionHeading}>当前目标连接方案（{activePlans.length}）</h2>
                  <div className={styles.planActions}>
                    {natResult && (
                      <span className={styles.natPill} data-cone={natResult.natType === "cone"}>
                        NAT：{natResult.label}
                      </span>
                    )}
                    <button
                      type="button"
                      className={styles.btn}
                      onClick={() => {
                        setEditingPlanId(null);
                        setShowAddPlan((v) => !v);
                      }}
                    >
                      + 自定义方案
                    </button>
                  </div>
                </div>

                {showAddPlan && (
                  <div className={styles.subtleForm}>
                    <div className={styles.planFormRow}>
                      <select
                        className={styles.select}
                        aria-label="方案类型"
                        value={newPlanMode}
                        onChange={(e) => setNewPlanMode(e.target.value as RemotePlanMode)}
                      >
                        {ALL_MODES.map((m) => (
                          <option key={m} value={m}>
                            {MODE_META[m].label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className={styles.textInput}
                        value={newPlanName}
                        onChange={(e) => setNewPlanName(e.currentTarget.value)}
                        placeholder="方案名称（如：公司 Tailscale / 香港中转）"
                        aria-label="自定义方案名称"
                      />
                    </div>
                    <div className={styles.planFormRow}>
                      {MODE_META[newPlanMode].needsRelayAddr ? (
                        <>
                          {serverPool.length > 0 && (
                            <select
                              className={styles.select}
                              aria-label="从节点池快速填入"
                              value={
                                serverPool.some((n) => n.addr === newPlanRelay) ? newPlanRelay : ""
                              }
                              onChange={(e) => {
                                if (e.target.value) setNewPlanRelay(e.target.value);
                              }}
                            >
                              <option value="">从节点池选择…</option>
                              {serverPool.map((n) => (
                                <option key={n.id} value={n.addr}>
                                  {n.name} ({n.addr})
                                  {n.lastRttMs !== null ? ` · ${n.lastRttMs}ms` : ""}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            type="text"
                            className={styles.textInput}
                            value={newPlanRelay}
                            onChange={(e) => setNewPlanRelay(e.currentTarget.value)}
                            placeholder={MODE_META[newPlanMode].placeholder}
                            aria-label="节点或中转服务器地址"
                          />
                        </>
                      ) : (
                        <input
                          type="text"
                          className={styles.textInput}
                          value={newPlanAddr}
                          onChange={(e) => setNewPlanAddr(e.currentTarget.value)}
                          placeholder={MODE_META[newPlanMode].placeholder}
                          aria-label="目标设备地址"
                        />
                      )}
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        onClick={handleSaveCustomPlan}
                      >
                        {editingPlanId ? "保存修改" : "保存方案"}
                      </button>
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={() => {
                          setShowAddPlan(false);
                          setEditingPlanId(null);
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}

                {activePlans.length === 0 ? (
                  <p className={styles.emptyHint}>暂无方案，点击「+ 自定义方案」添加。</p>
                ) : (
                  renderPlanList(activePlans)
                )}
              </div>
            </div>
          )}

          {/* ── 分区：架构全景图（控制端 → 服务/信令 → 打洞决策 → 目标端 统一分类连线） ── */}
          {section === "atlas" && (
            <div className={styles.centerBody}>
              <div className={styles.planListCard}>
                <div className={styles.sectionHeadRow}>
                  <div className={styles.hintTextCol}>
                    <h2 className={styles.sectionHeading}>连接方式架构全景图</h2>
                    <span className={styles.stepHint}>
                      所有跨网方案本质都是「控制端 → 发现/信令服务 → 打洞（成功直连 / 失败中转保底）→ 目标端」。悬停节点即可查看职责与排障方法。
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnPrimary}`}
                    onClick={() => {
                      if (atlasFamily === "waystation") {
                        window.location.hash = "#/waystation";
                      } else {
                        setActiveGuide(atlasFamily);
                      }
                    }}
                  >
                    去使用「{METHOD_TOPOLOGIES[atlasFamily].shortName}」→
                  </button>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
                  {(["waystation", "relay", "p2p", "mesh", "lan", "tunnel"] as const).map((fid) => (
                    <button
                      key={fid}
                      type="button"
                      className={atlasFamily === fid ? `${styles.btn} ${styles.btnPrimary}` : styles.btn}
                      onClick={() => setAtlasFamily(fid)}
                    >
                      {METHOD_TOPOLOGIES[fid].shortName}
                    </button>
                  ))}
                </div>

                <ConnectionTopologyDiagram familyId={atlasFamily} />
              </div>

              <div className={styles.planListCard}>
                <div className={styles.sectionHeadRow}>
                  <h2 className={styles.sectionHeading}>六大方案组成与控制台名称对照</h2>
                  <span className={styles.stepHint}>点击任意行切换上方节点连线图</span>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--rd-border)", color: "var(--rd-text-dim)", textAlign: "left" }}>
                        <th style={{ padding: "8px 10px" }}>方案</th>
                        <th style={{ padding: "8px 10px" }}>找人 / 信令服务</th>
                        <th style={{ padding: "8px 10px" }}>打洞技术</th>
                        <th style={{ padding: "8px 10px" }}>打不通时保底</th>
                        <th style={{ padding: "8px 10px" }}>控制中心显示名称</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(["waystation", "relay", "p2p", "mesh", "lan", "tunnel"] as const).map((fid) => {
                        const s = METHOD_TOPOLOGIES[fid];
                        const on = atlasFamily === fid;
                        return (
                          <tr
                            key={fid}
                            onClick={() => setAtlasFamily(fid)}
                            style={{
                              cursor: "pointer",
                              borderBottom: "1px solid var(--rd-border)",
                              background: on ? "var(--rd-bg-deep)" : "transparent",
                            }}
                          >
                            <td style={{ padding: "8px 10px", fontWeight: 600, color: "var(--rd-accent)", whiteSpace: "nowrap" }}>
                              {s.shortName}
                            </td>
                            <td style={{ padding: "8px 10px" }}>{s.signalLabel}</td>
                            <td style={{ padding: "8px 10px" }}>{s.punchLabel}</td>
                            <td style={{ padding: "8px 10px", color: "var(--rd-text-dim)" }}>{s.fallbackLabel}</td>
                            <td style={{ padding: "8px 10px", fontFamily: "var(--rd-font-mono)", fontSize: 11 }}>
                              {s.isTunnelOnly ? s.consoleRelayName : s.consoleDirectName}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── 分区：全部连接方式（一页展示 · 一行两张卡片 · 每张带「流程说明」） ── */}
          {section === "methods" && (
            <div className={styles.centerBody}>
              <LearningGuide kind="connections" />
              <div className={styles.methodsGrid} aria-label="全部连接方式卡片网格">
                {/* ===== 卡片 1：局域网直连 ===== */}
                <article id="method-card-lan" className={styles.methodCard} aria-label="局域网直连">
                    <div className={styles.methodCardHead}>
                      <div className={styles.guideTitleGroup}>
                        <h2 className={styles.guideTitle}>局域网直连</h2>
                        <p className={styles.guideSubtitle}>
                          同一路由器或 WiFi 下，零中转直连，支持 4K@144Hz。
                        </p>
                      </div>
                      <div className={styles.methodHeadRight}>
                        <button
                          type="button"
                          className={styles.flowBtn}
                          onClick={() => setFlowModalFamily("lan")}
                        >
                          流程说明
                        </button>
                        <button
                          type="button"
                          className={styles.btn}
                          disabled={lanScanning}
                          onClick={() => void handleScanLan()}
                        >
                          {lanScanning ? "扫描中…" : "扫描局域网"}
                        </button>
                      </div>
                    </div>

                    <div className={styles.cleanFormBlock}>
                      <div className={styles.planFormRow}>
                        <input
                          type="text"
                          className={styles.textInput}
                          value={lanIpInput || baseTargetIp}
                          onChange={(e) => setLanIpInput(e.currentTarget.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !connectingBusy) {
                              void executeDirectOrMeshConnect({
                                targetAddr: (lanIpInput || baseTargetIp).trim(),
                                code: lanPairCode || undefined,
                                mode: "direct",
                              });
                            }
                          }}
                          placeholder="输入对方局域网 IP（如 192.168.1.10）"
                          aria-label="局域网目标 IP"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          className={styles.smallInput}
                          value={lanPairCode}
                          onChange={(e) =>
                            setLanPairCode(e.currentTarget.value.replace(/\D/g, "").slice(0, 6))
                          }
                          placeholder="6位码(首连)"
                          aria-label="局域网首次连接 6 位配对码"
                        />
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnPrimary}`}
                          disabled={connectingBusy}
                          onClick={() =>
                            void executeDirectOrMeshConnect({
                              targetAddr: (lanIpInput || baseTargetIp).trim(),
                              code: lanPairCode || undefined,
                              mode: "direct",
                            })
                          }
                        >
                          {connectingBusy ? "连接中…" : "连接桌面"}
                        </button>
                      </div>

                      {lanFound.length > 0 && (
                        <div className={styles.presetRow}>
                          <span className={styles.inlineHint}>发现同网段设备：</span>
                          {lanFound.map((d) => (
                            <button
                              key={d.addr}
                              type="button"
                              className={styles.presetChip}
                              onClick={() => setLanIpInput(d.addr.replace(/:21118$/, ""))}
                            >
                              {d.name} ({d.addr.replace(/:21118$/, "")})
                            </button>
                          ))}
                        </div>
                      )}

                      <div className={styles.quietActionRow}>
                        <button
                          type="button"
                          className={styles.btnGhost}
                          disabled={testingPlanId !== null}
                          onClick={() => {
                            const ip = (lanIpInput || baseTargetIp).trim();
                            if (!ip) {
                              showToast("请先输入或扫描出对方 IP");
                              return;
                            }
                            void probeSinglePlan({
                              planId: "lan-guide-probe",
                              planName: `局域网直连 (${ip})`,
                              mode: "direct",
                              targetAddr: ip,
                              relayAddr: "",
                              rounds: 3,
                            });
                          }}
                        >
                          测试延迟
                        </button>
                        <button
                          type="button"
                          className={styles.btnGhost}
                          onClick={() => {
                            const ip = (lanIpInput || baseTargetIp).trim();
                            upsertSavedSite({
                              name: `局域网 (${ip})`,
                              mode: "direct",
                              targetAddr: ip,
                            });
                          }}
                        >
                          存为常用站点
                        </button>
                      </div>
                    </div>
                </article>

                {/* ===== 卡片 2：P2P 打洞（按角色切换：我要连别人 / 让别人连我） ===== */}
                <article id="method-card-p2p" className={styles.methodCard} aria-label="P2P 打洞直连">
                    <div className={styles.methodCardHead}>
                      <div className={styles.guideTitleGroup}>
                        <h2 className={styles.guideTitle}>P2P 打洞直连</h2>
                        <p className={styles.guideSubtitle}>
                          无需自建服务器，用 Iroh 口令或一次性连接码直接跨网穿透（NAT 探测后台全自动）。
                        </p>
                      </div>
                      <div className={styles.methodHeadRight}>
                        <button
                          type="button"
                          className={styles.flowBtn}
                          onClick={() => setFlowModalFamily("p2p")}
                        >
                          流程说明
                        </button>
                        <div className={styles.roleSwitch} role="tablist" aria-label="选择本机角色">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={p2pRole === "ctrl"}
                          className={
                            p2pRole === "ctrl"
                              ? `${styles.roleSwitchBtn} ${styles.roleSwitchBtnActive}`
                              : styles.roleSwitchBtn
                          }
                          onClick={() => setP2pRole("ctrl")}
                        >
                          我要连别人
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={p2pRole === "host"}
                          className={
                            p2pRole === "host"
                              ? `${styles.roleSwitchBtn} ${styles.roleSwitchBtnActive}`
                              : styles.roleSwitchBtn
                          }
                          onClick={() => setP2pRole("host")}
                        >
                          让别人连我
                        </button>
                        </div>
                      </div>
                    </div>

                    {/* 主操作区：同一时间只展示当前角色需要做的 1 件事 */}
                    {p2pRole === "ctrl" ? (
                      <div className={styles.cleanFormBlock}>
                        <span className={styles.fieldCaption}>
                          粘贴对方发来的 <code>rd-iroh://...</code>（全自动免回执，推荐）或 <code>rd-p2p://...</code> 连接码：
                        </span>
                        <div className={styles.planFormRow}>
                          <input
                            type="text"
                            className={styles.textInput}
                            value={p2pTokenInput}
                            onChange={(e) => setP2pTokenInput(e.currentTarget.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !p2pCtrlBusy) {
                                void handleConnectByP2pToken();
                              }
                            }}
                            placeholder="粘贴 rd-iroh://... 或 rd-p2p://... 连接码"
                            aria-label="粘贴对方 STUN 打洞连接码"
                          />
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={p2pCtrlBusy}
                            onClick={() => void handleConnectByP2pToken()}
                          >
                            {p2pCtrlBusy
                              ? "正在打洞连接…"
                              : p2pReverseCode
                                ? "重试完成连接"
                                : "一键打洞并进入远程桌面"}
                          </button>
                        </div>

                        {p2pReverseCode && (
                          <div className={styles.reverseBox}>
                            <strong>
                              需要对方协助开洞（已发 {p2pLiveStatus?.txPulses ?? 0} 包 · 收到{" "}
                              {p2pLiveStatus?.rxPulses ?? 0} 包）
                            </strong>
                            <span className={styles.stepHint}>
                              {p2pLiveStatus?.detail ??
                                "把下方回执码发给对方，对方粘贴到「让别人连我 → 协助开洞」后将自动连通。"}
                            </span>
                            <div className={styles.planFormRow}>
                              <code className={styles.inlineCode}>{p2pReverseCode}</code>
                              <button
                                type="button"
                                className={styles.btn}
                                onClick={() => {
                                  void copyTextSafe(p2pReverseCode);
                                  showToast("已复制回执码，发给对方点「协助开洞」即可");
                                }}
                              >
                                复制回执码
                              </button>
                              {(p2pLiveStatus?.ctrlNatType === "symmetric" ||
                                p2pLiveStatus?.hostNatType === "symmetric") && (
                                <button
                                  type="button"
                                  className={`${styles.btn} ${styles.btnPrimary}`}
                                  onClick={() => setActiveGuide("mesh")}
                                >
                                  改用虚拟组网 →
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className={styles.cleanFormBlock}>
                        <span className={styles.fieldCaption}>
                          零服务器点对点推荐用 <strong>Iroh 全自动口令</strong>（只粘贴一次、免回执码）。若已配自建中转，直连时底层已全自动执行「同端口打洞 + 对称 NAT 端口预测 + 公网 IPv6 直连」，无需手工换码：
                        </span>
                        <div className={styles.planFormRow}>
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={irohHostBusy}
                            onClick={() => void handleGenerateIrohTicket()}
                          >
                            {irohHostBusy ? "正在启动 Iroh 全自动节点…" : "生成 Iroh 全自动口令（推荐 · 免回执）"}
                          </button>
                        </div>

                        {irohHostInfo && (
                          <div className={styles.tokenBox}>
                            <div className={styles.planFormRow}>
                              <span className={styles.planAddrText}>
                                Iroh 节点：{irohHostInfo.nodeId.slice(0, 14)}… · 配对码：{irohHostInfo.pairCode}（免回执码）
                              </span>
                              <button
                                type="button"
                                className={styles.btn}
                                onClick={() => {
                                  void copyTextSafe(irohHostInfo.ticket);
                                  showToast("Iroh 口令已复制，发给控制端粘贴即可一步直达桌面");
                                }}
                              >
                                复制 Iroh 口令
                              </button>
                            </div>
                            <code className={styles.tokenCode}>{irohHostInfo.ticket}</code>
                          </div>
                        )}

                        <details className={styles.subtleForm}>
                          <summary className={styles.fieldCaption} style={{ cursor: "pointer" }}>
                            极客调试：传统手动 STUN 双端换码（需互发打洞码与回执码，日常无需展开）
                          </summary>
                          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
                            <div className={styles.planFormRow}>
                              <button
                                type="button"
                                className={styles.btnGhost}
                                disabled={p2pHostBusy}
                                onClick={() => void handleGenerateP2pHostCode()}
                              >
                                {p2pHostBusy ? "正在开启公网洞口…" : "生成本机 STUN 打洞连接码"}
                              </button>
                            </div>

                            {p2pHostInfo && (
                              <div className={styles.tokenBox}>
                                <div className={styles.planFormRow}>
                                  <span className={styles.planAddrText}>
                                    公网洞口：{p2pHostInfo.mappedAddr} · 配对码：{p2pHostInfo.pairCode}
                                  </span>
                                  <button
                                    type="button"
                                    className={styles.btn}
                                    onClick={() => {
                                      void copyTextSafe(p2pHostInfo.token);
                                      showToast("打洞码已复制，发给控制端电脑即可");
                                    }}
                                  >
                                    复制连接码
                                  </button>
                                </div>
                                <code className={styles.tokenCode}>{p2pHostInfo.token}</code>
                              </div>
                            )}

                            <div className={styles.planFormRow}>
                              <input
                                type="text"
                                className={styles.textInput}
                                value={p2pReceiptInput}
                                onChange={(e) => setP2pReceiptInput(e.currentTarget.value)}
                                placeholder="粘贴对方发来的 rd-punch:// 回执码"
                                aria-label="粘贴控制端回执码协助双向开洞"
                              />
                              <button
                                type="button"
                                className={styles.btn}
                                disabled={p2pPunchingPeer || !p2pReceiptInput.trim()}
                                onClick={() => void handleHostAssistPunch()}
                              >
                                {p2pPunchingPeer ? "发送中…" : "协助开洞"}
                              </button>
                            </div>
                          </div>
                        </details>
                      </div>
                    )}
                </article>

                {/* ===== 卡片 3：虚拟组网（EasyTier / Tailscale / ZeroTier） ===== */}
                <article id="method-card-mesh" className={styles.methodCard} aria-label="虚拟组网直连">
                    <div className={styles.methodCardHead}>
                      <div className={styles.guideTitleGroup}>
                        <h2 className={styles.guideTitle}>虚拟组网直连</h2>
                        <p className={styles.guideSubtitle}>
                          把多台设备拉进同一虚拟局域网（EasyTier / Tailscale / ZeroTier），穿透任意复杂网络。
                        </p>
                      </div>
                      <div className={styles.methodHeadRight}>
                        <button
                          type="button"
                          className={styles.flowBtn}
                          onClick={() => setFlowModalFamily("mesh")}
                        >
                          流程说明
                        </button>
                        <div className={styles.roleSwitch} role="tablist" aria-label="虚拟组网操作">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={meshTab === "connect"}
                          className={
                            meshTab === "connect"
                              ? `${styles.roleSwitchBtn} ${styles.roleSwitchBtnActive}`
                              : styles.roleSwitchBtn
                          }
                          onClick={() => setMeshTab("connect")}
                        >
                          连接组网设备
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={meshTab === "room"}
                          className={
                            meshTab === "room"
                              ? `${styles.roleSwitchBtn} ${styles.roleSwitchBtnActive}`
                              : styles.roleSwitchBtn
                          }
                          onClick={() => setMeshTab("room")}
                        >
                          组网房间
                        </button>
                        </div>
                      </div>
                    </div>

                    {/* 顶部精简内核状态条 */}
                    <div className={styles.quietStatusBar}>
                      <span className={styles.planAddrText}>
                        EasyTier：
                        {etStatus?.running
                          ? `运行中${etStatus.virtualIp ? ` · 本机 ${etStatus.virtualIp}` : ""}`
                          : etStatus?.installed
                            ? "已安装，未加入房间"
                            : "未安装（也可直接连接已有的 Tailscale / ZeroTier）"}
                      </span>
                      <button
                        type="button"
                        className={styles.btnGhost}
                        disabled={etBusy}
                        onClick={() => setEtInstallModalOpen(true)}
                      >
                        {etStatus?.installed ? "管理内核" : "安装 EasyTier"}
                      </button>
                    </div>

                    {meshTab === "connect" ? (
                      <div className={styles.cleanFormBlock}>
                        <div className={styles.sectionHeadRow}>
                          <span className={styles.fieldCaption}>在线组网设备</span>
                          <button
                            type="button"
                            className={styles.btn}
                            disabled={scanningMesh}
                            onClick={() => void handleScanAllMeshPeers()}
                          >
                            {scanningMesh ? "扫描中…" : "刷新在线组网设备"}
                          </button>
                        </div>

                        {meshPeers.length > 0 ? (
                          <ul className={styles.peerList}>
                            {meshPeers.map((p) => {
                              const mode: RemotePlanMode =
                                p.source === "Tailscale"
                                  ? "tailscale"
                                  : p.source === "ZeroTier"
                                    ? "zerotier"
                                    : "easytier";
                              return (
                                <li key={`${p.source}-${p.addr}`} className={styles.peerRow}>
                                  <div className={styles.planInfo}>
                                    <div className={styles.planTitleLine}>
                                      <span className={styles.modeTag}>{p.source}</span>
                                      <strong>{p.name}</strong>
                                      <code className={styles.inlineCode}>{p.addr}</code>
                                      {p.latencyMs !== null && (
                                        <span className={styles.rttBadgeOk}>
                                          {p.latencyMs.toFixed(1)} ms
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className={styles.planActions}>
                                    <button
                                      type="button"
                                      className={styles.btnGhost}
                                      onClick={() =>
                                        upsertSavedSite({
                                          name: `${p.source} · ${p.name}`,
                                          mode,
                                          targetAddr: p.addr,
                                        })
                                      }
                                    >
                                      存为站点
                                    </button>
                                    <button
                                      type="button"
                                      className={`${styles.btn} ${styles.btnPrimary}`}
                                      disabled={connectingBusy}
                                      onClick={() =>
                                        void executeDirectOrMeshConnect({
                                          targetAddr: p.addr,
                                          name: p.name,
                                          mode,
                                        })
                                      }
                                    >
                                      连接桌面
                                    </button>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className={styles.emptyHint}>
                            点「刷新在线组网设备」扫描当前虚拟网成员，或直接在下方输入对方的虚拟 IP。
                          </p>
                        )}

                        <div className={styles.planFormRow}>
                          <input
                            type="text"
                            className={styles.textInput}
                            value={meshManualIp}
                            onChange={(e) => setMeshManualIp(e.currentTarget.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !connectingBusy && meshManualIp.trim()) {
                                void executeDirectOrMeshConnect({
                                  targetAddr: meshManualIp.trim(),
                                  mode: meshManualIp.trim().startsWith("100.")
                                    ? "tailscale"
                                    : "easytier",
                                });
                              }
                            }}
                            placeholder="输入对方虚拟 IP（10.126.x.x）或直接粘贴 rd-et:// 房间口令"
                            aria-label="手动输入虚拟组网 IP"
                          />
                          <button
                            type="button"
                            className={styles.btnGhost}
                            disabled={!meshManualIp.trim()}
                            onClick={() =>
                              upsertSavedSite({
                                name: `虚拟组网 (${meshManualIp.trim()})`,
                                mode: meshManualIp.trim().startsWith("100.") ? "tailscale" : "easytier",
                                targetAddr: meshManualIp.trim(),
                              })
                            }
                          >
                            存为站点
                          </button>
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={connectingBusy || !meshManualIp.trim()}
                            onClick={() =>
                              void executeDirectOrMeshConnect({
                                targetAddr: meshManualIp.trim(),
                                mode: meshManualIp.trim().startsWith("100.") ? "tailscale" : "easytier",
                              })
                            }
                          >
                            连接桌面
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className={styles.cleanFormBlock}>
                        <div className={styles.planFormRow}>
                          <button
                            type="button"
                            className={
                              meshRoomRole === "create"
                                ? `${styles.btn} ${styles.btnPrimary}`
                                : styles.btn
                            }
                            onClick={() => setMeshRoomRole("create")}
                          >
                            创建房间（生成口令）
                          </button>
                          <button
                            type="button"
                            className={
                              meshRoomRole === "join"
                                ? `${styles.btn} ${styles.btnPrimary}`
                                : styles.btn
                            }
                            onClick={() => setMeshRoomRole("join")}
                          >
                            加入房间（粘贴口令）
                          </button>
                        </div>

                        {meshRoomRole === "create" ? (
                          <>
                            <span className={styles.fieldCaption}>
                              在本机创建虚拟组网房间，把生成的口令发给另一台电脑粘贴加入即可互通。
                            </span>
                            <div className={styles.planFormRow}>
                              <button
                                type="button"
                                className={`${styles.btn} ${styles.btnPrimary}`}
                                disabled={etBusy}
                                onClick={() => void handleEtAction("invite")}
                              >
                                {etBusy ? "启动中…" : "创建组网房间并启动"}
                              </button>
                            </div>
                            {etInviteCode && (
                              <div className={styles.tokenBox}>
                                <div className={styles.planFormRow}>
                                  <span className={styles.planAddrText}>房间口令（发给另一台电脑）：</span>
                                  <button
                                    type="button"
                                    className={styles.btn}
                                    onClick={() => {
                                      void copyTextSafe(etInviteCode);
                                      showToast("组网口令已复制");
                                    }}
                                  >
                                    复制口令
                                  </button>
                                </div>
                                <code className={styles.tokenCode}>{etInviteCode}</code>
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            <span className={styles.fieldCaption}>
                              粘贴另一台电脑发来的 <code>rd-et://...</code> 组网口令，免重启立即加入：
                            </span>
                            <div className={styles.planFormRow}>
                              <input
                                type="text"
                                className={styles.textInput}
                                value={etJoinInput}
                                onChange={(e) => setEtJoinInput(e.currentTarget.value)}
                                placeholder="粘贴 rd-et://... 组网口令"
                                aria-label="粘贴 EasyTier 组网口令"
                              />
                              <button
                                type="button"
                                className={`${styles.btn} ${styles.btnPrimary}`}
                                disabled={etBusy || !etJoinInput.trim()}
                                onClick={() => void handleEtAction("join")}
                              >
                                {etBusy ? "加入中…" : "加入并启动"}
                              </button>
                            </div>
                          </>
                        )}

                        <div className={styles.quietActionRow}>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            onClick={() => setShowMeshBootstrap((v) => !v)}
                          >
                            {showMeshBootstrap ? "收起引导节点" : "高级：自定义引导节点"}
                          </button>
                        </div>

                        {showMeshBootstrap && (
                          <div className={styles.subtleForm}>
                            <div className={styles.planFormRow}>
                              <input
                                type="text"
                                className={styles.textInput}
                                value={selectedEtBootstrap}
                                onChange={(e) => setSelectedEtBootstrap(e.currentTarget.value)}
                                placeholder="tcp://你的VPS:11010（留空使用公共引导节点）"
                                aria-label="EasyTier 引导节点地址"
                              />
                              <button
                                type="button"
                                className={styles.btn}
                                onClick={() => {
                                  setSshMode("easytier");
                                  setSection("servers");
                                }}
                              >
                                SSH 部署引导节点 →
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                </article>

                {/* ===== 卡片 4：自建中转（9 位 ID 连接） ===== */}
                <article id="method-card-relay" className={styles.methodCard} aria-label="自建中转 · 9 位 ID 连接">
                    <div className={styles.methodCardHead}>
                      <div className={styles.guideTitleGroup}>
                        <h2 className={styles.guideTitle}>自建中转 · 9 位 ID 连接</h2>
                        <p className={styles.guideSubtitle}>
                          双端填写同一自建 rd-relay 地址，自动优先打洞直连，打不通无缝走中转。
                        </p>
                      </div>
                      <div className={styles.methodHeadRight}>
                        <button
                          type="button"
                          className={styles.flowBtn}
                          onClick={() => setFlowModalFamily("relay")}
                        >
                          流程说明
                        </button>
                        <div className={styles.roleSwitch} role="tablist" aria-label="选择本机角色">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={relayRole === "ctrl"}
                          className={
                            relayRole === "ctrl"
                              ? `${styles.roleSwitchBtn} ${styles.roleSwitchBtnActive}`
                              : styles.roleSwitchBtn
                          }
                          onClick={() => setRelayRole("ctrl")}
                        >
                          输入对方 ID 连接
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={relayRole === "host"}
                          className={
                            relayRole === "host"
                              ? `${styles.roleSwitchBtn} ${styles.roleSwitchBtnActive}`
                              : styles.roleSwitchBtn
                          }
                          onClick={() => setRelayRole("host")}
                        >
                          我的 9 位 ID
                        </button>
                        </div>
                      </div>
                    </div>

                    {/* 中转地址配置条 */}
                    <div className={styles.quietStatusBar}>
                      <div className={styles.planFormRow} style={{ flex: 1 }}>
                        <input
                          type="text"
                          className={styles.textInput}
                          value={relayInputAddr}
                          onChange={(e) => setRelayInputAddr(e.currentTarget.value)}
                          placeholder="自建中转地址（如 1.2.3.4:21118，双端填同一个）"
                          aria-label="自建中转服务器地址"
                        />
                        <button
                          type="button"
                          className={styles.btn}
                          disabled={savingRelay}
                          onClick={() => void handleSaveRelayHot()}
                        >
                          {savingRelay ? "保存中…" : "保存并上线"}
                        </button>
                        <button
                          type="button"
                          className={styles.btnGhost}
                          onClick={() => {
                            setSshMode("udp");
                            setShowInlineSsh((v) => !v);
                          }}
                        >
                          {showInlineSsh ? "收起部署" : "SSH 一键部署"}
                        </button>
                      </div>
                    </div>

                    {showInlineSsh && <div className={styles.subtleForm}>{renderSshForm(false)}</div>}

                    {relayRole === "ctrl" ? (
                      <div className={styles.cleanFormBlock}>
                        <div className={styles.planFormRow}>
                          <input
                            type="text"
                            className={styles.textInput}
                            value={peerNumericId}
                            onChange={(e) => setPeerNumericId(e.currentTarget.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !connectingBusy) {
                                void handleConnectNumericId();
                              }
                            }}
                            placeholder="输入对方 9 位设备 ID（如 482 916 305）"
                            aria-label="输入对方 9 位设备 ID"
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            className={styles.smallInput}
                            value={relayPairCode}
                            onChange={(e) =>
                              setRelayPairCode(e.currentTarget.value.replace(/\D/g, "").slice(0, 6))
                            }
                            placeholder="6位码(首连)"
                            aria-label="9位ID首次连接配对码"
                          />
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={connectingBusy}
                            onClick={() => void handleConnectNumericId()}
                          >
                            {connectingBusy ? "连接中…" : "连接桌面"}
                          </button>
                        </div>

                        <div className={styles.quietActionRow}>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            onClick={() => void handleLookupNumericId()}
                          >
                            查询在线状态
                          </button>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            disabled={!peerNumericId.trim()}
                            onClick={() =>
                              upsertSavedSite({
                                name: `9位ID · ${peerNumericId.trim()}`,
                                mode: "relay",
                                targetAddr: peerNumericId.replace(/\s+/g, "").trim(),
                                relayAddr: relayInputAddr.trim() || defaultRelayAddr,
                              })
                            }
                          >
                            存为常用站点
                          </button>
                          {relayLookupRes && (
                            <span className={styles.planAddrText}>{relayLookupRes.detail}</span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className={styles.cleanFormBlock}>
                        <span className={styles.fieldCaption}>
                          把本机 9 位 ID 和主界面的 6 位一次性配对码发给对方即可被控：
                        </span>
                        <div className={styles.planFormRow}>
                          <code className={styles.bigIdCode}>
                            {relayIdInfo?.numericId ?? "--- --- ---"}
                          </code>
                          {relayIdInfo?.numericId && (
                            <button
                              type="button"
                              className={styles.btn}
                              onClick={() => {
                                void copyTextSafe(relayIdInfo.numericId.replace(/\s+/g, ""));
                                showToast(`已复制本机 ID：${relayIdInfo.numericId}`);
                              }}
                            >
                              复制本机 ID
                            </button>
                          )}
                        </div>
                        <span className={styles.stepHint}>
                          {defaultRelayAddr
                            ? `已注册到 ${defaultRelayAddr}`
                            : "请先在上方保存中转服务器地址，本机 ID 将立即上线。"}
                        </span>
                      </div>
                    )}
                </article>

                {/* ===== 卡片 5：轻量穿透（frp / CF Workers / DERP） ===== */}
                <article id="method-card-tunnel" className={styles.methodCard} aria-label="轻量 / 无服务器穿透">
                    <div className={styles.methodCardHead}>
                      <div className={styles.guideTitleGroup}>
                        <h2 className={styles.guideTitle}>轻量 / 无服务器穿透</h2>
                        <p className={styles.guideSubtitle}>
                          适合已配置好 frp 端口映射，或自建 Cloudflare Workers / DERP 边缘节点的场景。
                        </p>
                      </div>
                      <div className={styles.methodHeadRight}>
                        <button
                          type="button"
                          className={styles.flowBtn}
                          onClick={() => setFlowModalFamily("tunnel")}
                        >
                          流程说明
                        </button>
                      </div>
                    </div>

                    <div className={styles.cleanFormBlock}>
                      <div className={styles.planFormRow}>
                        <select
                          className={styles.select}
                          aria-label="选择轻量穿透类型"
                          value={tunnelMode}
                          onChange={(e) =>
                            setTunnelMode(e.target.value as "frp" | "cf_worker" | "derp")
                          }
                        >
                          <option value="frp">frp 端口映射 (host:port)</option>
                          <option value="cf_worker">Cloudflare Workers (https://...)</option>
                          <option value="derp">DERP 中继 (https://...)</option>
                        </select>
                        <input
                          type="text"
                          className={styles.textInput}
                          value={tunnelAddrInput}
                          onChange={(e) => setTunnelAddrInput(e.currentTarget.value)}
                          placeholder={MODE_META[tunnelMode].placeholder}
                          aria-label="轻量穿透服务器地址"
                        />
                        {tunnelMode === "frp" ? (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={connectingBusy || !tunnelAddrInput.trim()}
                            onClick={() =>
                              void executeDirectOrMeshConnect({
                                targetAddr: tunnelAddrInput.trim(),
                                name: `frp (${tunnelAddrInput.trim()})`,
                                mode: "frp",
                              })
                            }
                          >
                            连接桌面
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={!tunnelAddrInput.trim()}
                            onClick={() =>
                              upsertSavedSite({
                                name: `${MODE_META[tunnelMode].shortLabel} (${tunnelAddrInput.trim()})`,
                                mode: tunnelMode,
                                targetAddr: baseTargetIp || tunnelAddrInput.trim(),
                                relayAddr: tunnelAddrInput.trim(),
                              })
                            }
                          >
                            存为常用站点
                          </button>
                        )}
                      </div>

                      <div className={styles.quietActionRow}>
                        <button
                          type="button"
                          className={styles.btnGhost}
                          onClick={async () => {
                            if (!tunnelAddrInput.trim()) {
                              showToast("请先填写节点地址");
                              return;
                            }
                            const r = await labProbeNode(tunnelMode, tunnelAddrInput.trim());
                            setTunnelProbeText(r.detail);
                            pushLog(r.ok ? "ok" : "warn", r.detail);
                          }}
                        >
                          测试连通性
                        </button>
                        <button
                          type="button"
                          className={styles.btnGhost}
                          disabled={!tunnelAddrInput.trim()}
                          onClick={() =>
                            upsertSavedSite({
                              name: `${MODE_META[tunnelMode].shortLabel} (${tunnelAddrInput.trim()})`,
                              mode: tunnelMode,
                              targetAddr: tunnelMode === "frp" ? tunnelAddrInput.trim() : baseTargetIp || tunnelAddrInput.trim(),
                              relayAddr: tunnelMode === "frp" ? undefined : tunnelAddrInput.trim(),
                            })
                          }
                        >
                          存为常用站点
                        </button>
                        {tunnelProbeText && (
                          <span className={styles.planAddrText}>{tunnelProbeText}</span>
                        )}
                      </div>
                    </div>
                </article>

                {/* ===== 卡片 6：专项工具直达（收纳原顶栏低频入口，保持顶栏极简） ===== */}
                <article id="method-card-extras" className={styles.methodCard} aria-label="专项工具直达">
                    <div className={styles.methodCardHead}>
                      <div className={styles.guideTitleGroup}>
                        <h2 className={styles.guideTitle}>专项连接与沙箱</h2>
                        <p className={styles.guideSubtitle}>
                          免装 Agent 直连 Mac，或在后台隔离沙箱中独立运行被控环境。
                        </p>
                      </div>
                    </div>
                    <div className={styles.cleanFormBlock}>
                      <div className={styles.planFormRow}>
                        <a
                          className={styles.btn}
                          href="#/apple-screen"
                          style={{ textDecoration: "none" }}
                        >
                          Apple 原生屏幕共享 (Mac 5900)
                        </a>
                        <a
                          className={styles.btn}
                          href="#/sandbox"
                          style={{ textDecoration: "none" }}
                        >
                          后台隔离沙箱
                        </a>
                      </div>
                      <span className={styles.stepHint}>
                        提示：STUN NAT 探测节点已由后台全自动拉取并测速优选，无需手动配置。
                      </span>
                    </div>
                </article>
              </div>
            </div>
          )}

          {/* ── 分区：服务器与节点（SSH 一键部署 + 共用节点池） ── */}
          {section === "servers" && (
            <div className={styles.centerBody}>
              <div className={styles.planListCard}>
                <div className={styles.sectionHeadRow}>
                  <div className={styles.hintTextCol}>
                    <h2 className={styles.sectionHeading}>SSH 一键部署自建服务器</h2>
                    <span className={styles.stepHint}>
                      填入云服务器 SSH 信息，自动上传、systemd 守护、放行防火墙并做健康检查，成功后自动回填地址。
                    </span>
                  </div>
                  {defaultRelayAddr && (
                    <span className={styles.rttBadgeOk}>当前中转：{defaultRelayAddr}</span>
                  )}
                </div>
                {renderSshForm(true)}
              </div>

              <div className={styles.planListCard}>
                <div className={styles.sectionHeadRow}>
                  <div className={styles.hintTextCol}>
                    <h2 className={styles.sectionHeading}>共用节点池（{serverPool.length}）</h2>
                    <span className={styles.stepHint}>
                      用途说明：STUN 节点供 P2P 打洞探测公网映射（后台已自动优选，此处用于手动测速与排障）；自建中转 / EasyTier / CF 节点点右侧「选用」后会直接回填进对应连接方案与线路测速中生效。
                    </span>
                  </div>
                  <div className={styles.planActions}>
                    <button
                      type="button"
                      className={styles.btn}
                      disabled={fetchingPublic}
                      onClick={() => void handleFetchPublicNodes()}
                    >
                      {fetchingPublic ? "同步中…" : "拉取公共节点"}
                    </button>
                    <button
                      type="button"
                      className={styles.btn}
                      disabled={probingPool || visiblePool.length === 0}
                      onClick={() => void handleProbeAllPool()}
                    >
                      {probingPool ? "并发测速中…" : "全部测速并排序"}
                    </button>
                  </div>
                </div>

                <div className={styles.planFormRow}>
                  <select
                    className={styles.select}
                    aria-label="筛选节点类型"
                    value={poolFilter}
                    onChange={(e) => setPoolFilter(e.target.value as "all" | PoolNodeKind)}
                  >
                    <option value="all">全部类型 ({visiblePool.length})</option>
                    <option value="relay">自建中转</option>
                    <option value="easytier">EasyTier</option>
                    <option value="cf_worker">CF Workers</option>
                    <option value="frp">frp 隧道</option>
                    <option value="derp">DERP 中继</option>
                  </select>
                  <input
                    type="text"
                    className={styles.textInput}
                    value={customSubUrl}
                    onChange={(e) => setCustomSubUrl(e.currentTarget.value)}
                    placeholder="可选：自定义节点订阅 URL（拉取公共节点时使用）"
                    aria-label="自定义节点订阅地址"
                  />
                </div>

                <div className={styles.planFormRow}>
                  <select
                    className={styles.select}
                    aria-label="批量导入类型"
                    value={batchKind}
                    onChange={(e) => setBatchKind(e.target.value as "auto" | PoolNodeKind)}
                  >
                    <option value="auto">自动识别类型</option>
                    <option value="relay">自建中转</option>
                    <option value="easytier">EasyTier</option>
                    <option value="cf_worker">CF Workers</option>
                    <option value="frp">frp</option>
                    <option value="derp">DERP</option>
                  </select>
                  <input
                    type="text"
                    className={styles.textInput}
                    value={batchText}
                    onChange={(e) => setBatchText(e.currentTarget.value)}
                    placeholder="手动添加节点（如 1.2.3.4:21118 或 https://xxx.workers.dev）"
                    aria-label="批量导入节点"
                  />
                  <button type="button" className={styles.btn} onClick={handleBatchImportNodes}>
                    加入节点池
                  </button>
                </div>

                {visiblePool.length === 0 ? (
                  <p className={styles.emptyHint}>
                    节点池为空。点「拉取公共节点」获取 EasyTier / DERP 节点，或用上方 SSH 部署自己的服务器（STUN 探测节点已由后台全自动维护）。
                  </p>
                ) : (
                  <ul className={styles.poolList}>
                    {visiblePool.map((node) => {
                      const kind = inferNodeKind(node);
                      const actionLabel =
                        kind === "stun"
                          ? "用于 P2P 打洞 →"
                          : kind === "easytier"
                            ? "用于虚拟组网 →"
                            : "绑定为方案";
                      return (
                        <li key={node.id} className={styles.poolItem}>
                          <div className={styles.planInfo}>
                            <div className={styles.planTitleLine}>
                              <span className={styles.modeTag}>{kind.toUpperCase()}</span>
                              <strong>{node.name}</strong>
                              {node.region && (
                                <span className={styles.planAddrText}>· {node.region}</span>
                              )}
                            </div>
                            <span className={styles.planAddrText}>
                              {node.addr}
                              {node.mappedAddr ? ` · 本机公网映射 ${node.mappedAddr}` : ""}
                            </span>
                          </div>
                          <span
                            className={
                              node.status === "ok"
                                ? styles.rttBadgeOk
                                : node.status === "fail"
                                  ? styles.rttBadgeFail
                                  : styles.rttBadgeIdle
                            }
                          >
                            {node.lastRttMs !== null ? `${node.lastRttMs.toFixed(1)} ms` : node.status}
                          </span>
                          <div className={styles.planActions}>
                            <button
                              type="button"
                              className={styles.btnGhost}
                              disabled={probingNodeId === node.id}
                              onClick={() => void handleProbeOneNode(node)}
                            >
                              测速
                            </button>
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnPrimary}`}
                              onClick={() => void handleUsePoolNode(node)}
                            >
                              {actionLabel}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* ── 分区：运行日志 ── */}
          {section === "logs" && (
            <div className={styles.centerBody}>
              <div className={styles.planListCard}>
                <div className={styles.sectionHeadRow}>
                  <h2 className={styles.sectionHeading}>运行日志（{eventLogs.length}）</h2>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => void handleCopyDiagnosticLog()}
                  >
                    复制完整排障日志
                  </button>
                </div>
                <div className={`${styles.logPanel} ${styles.logPanelTall}`} role="log" aria-live="polite">
                  {eventLogs.map((l) => (
                    <div key={l.id} className={styles.logLine} data-level={l.level}>
                      <span className={styles.logTime}>[{l.time}]</span>
                      <span>{l.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── 分区：多线路真实测速（保活挂载，切换标签不中断测速也不丢失日志） ── */}
          <div style={{ display: section === "speedtest" ? undefined : "none" }}>
            <RouteSpeedtestPanel
              devices={savedDevices}
              selectedDeviceId={targetDeviceId}
              customIp={customIp}
              defaultRelayAddr={defaultRelayAddr}
              onSelectDevice={(id) => {
                setTargetDeviceId(id);
                setCustomIp("");
              }}
              onCopyText={copyTextSafe}
              onToast={showToast}
            />
          </div>

          {/* ── 分区：画质与传输底层调优（4K@144Hz / 200Mbps / 示波器 / 1:1 微距镜 / A-B） ── */}
          {section === "tuning" && (
            <GeekTuningDeck
              deviceId={selectedDevice?.id ?? deviceId ?? null}
              drawer={drawer}
              onToast={showToast}
            />
          )}
        </div>
      </div>

      {toast && (
        <div className={styles.toastBar} role="status">
          {toast}
        </div>
      )}

      {/* EasyTier 安装、日志与手动绑定向导弹窗 */}
      <EasyTierInstallModal
        open={etInstallModalOpen}
        defaultInstallDir={etStatus?.defaultInstallDir ?? ""}
        currentBinaryPath={etStatus?.binaryPath ?? ""}
        onClose={() => setEtInstallModalOpen(false)}
        onSuccess={(res) => {
          pushLog("ok", res.detail);
          showToast(res.detail);
          void easytierDetectStatus()
            .then((st) => setEtStatus(st))
            .catch(() => undefined);
        }}
        onCopyText={copyTextSafe}
        onToast={showToast}
      />
      {/* 连接方式「流程说明」图解弹窗 */}
      <MethodFlowModal familyId={flowModalFamily} onClose={() => setFlowModalFamily(null)} />
    </section>
  );
}
