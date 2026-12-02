/**
 * 方案实验室本地持久化：常用站点（Saved Sites）与最近连接历史（Connection History）。
 *
 * 与设备列表互补：允许用户把任意临时测试跑通的连接（局域网 IP / 9位ID / 虚拟组网 IP /
 * frp 隧道 / 自定义中转）起名收藏为「常用站点」，并自动记录每次连接历史以便一键重连或转存。
 */
import type { RemotePlanMode } from "../../api/lab";

export interface SavedSite {
  id: string;
  name: string;
  mode: RemotePlanMode;
  /** 目标地址：IP / 虚拟网 IP / 9位ID / frp 地址等 */
  targetAddr: string;
  /** 可选中转或节点地址（relay / cf_worker / derp / frp 等） */
  relayAddr?: string;
  /** 备注（如「公司主力机」「家里 NAS」） */
  note?: string;
  pinned?: boolean;
  createdAt: number;
  lastUsedAt?: number;
}

export interface ConnHistoryItem {
  id: string;
  name: string;
  mode: RemotePlanMode;
  targetAddr: string;
  relayAddr?: string;
  ok: boolean;
  detail?: string;
  timestamp: number;
}

const SITES_KEY = "rd.labSavedSites.v1";
const HISTORY_KEY = "rd.labConnHistory.v1";
const MAX_HISTORY = 20;

export function loadSavedSites(): SavedSite[] {
  try {
    const raw = window.localStorage.getItem(SITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedSite[]) : [];
  } catch {
    return [];
  }
}

export function persistSavedSites(sites: SavedSite[]): void {
  try {
    window.localStorage.setItem(SITES_KEY, JSON.stringify(sites));
  } catch {
    // ignore storage quota errors
  }
}

export function loadConnHistory(): ConnHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ConnHistoryItem[]) : [];
  } catch {
    return [];
  }
}

export function persistConnHistory(items: ConnHistoryItem[]): void {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
  } catch {
    // ignore storage quota errors
  }
}

export function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
