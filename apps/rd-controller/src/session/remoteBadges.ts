export interface RemoteNotificationPayload {
  deviceId: string;
  appId: string;
  title: string;
  subtitle?: string;
  body?: string;
  timestampMs?: number;
}

export interface RemoteBadgeUpdatePayload {
  deviceId: string;
  appId: string;
  badgeText: string;
}

/**
 * 从远端窗口标题提取未读角标数字（如 `(3) 微信` / `[99+] Slack` / `Discord (5)`），
 * 并排除 `(x64)` / `(2026)` / `(0)` 等非未读数噪音。
 */
export function extractBadgeFromTitle(title: string): string | null {
  const trimmed = title.trim();
  if (!trimmed) return null;
  const lead = trimmed.match(/^(?:\(([^)]+)\)|\[([^\]]+)\]|（([^）]+)）|【([^】]+)】)/);
  const trail = trimmed.match(/(?:\(([^)]+)\)|\[([^\]]+)\]|（([^）]+)）|【([^】]+)】)$/);
  const candidate = (lead?.[1] ?? lead?.[2] ?? lead?.[3] ?? lead?.[4] ??
    trail?.[1] ?? trail?.[2] ?? trail?.[3] ?? trail?.[4] ?? "").trim();
  if (!candidate || candidate.length > 4) return null;
  const hasPlus = candidate.endsWith("+");
  const digits = hasPlus ? candidate.slice(0, -1) : candidate;
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  if (n === 0 || (!hasPlus && n >= 1900)) return null;
  return candidate;
}

/** 将远端通知事件格式化为简洁单行提示文案。 */
export function formatNotificationToast(n: RemoteNotificationPayload): string {
  const head = n.title.trim() || n.appId || "远端通知";
  const body = (n.body ?? n.subtitle ?? "").trim();
  return body ? `${head}：${body.slice(0, 60)}` : head;
}

/**
 * 应用来自 `remote-badge-update` 的增量徽章状态（小写归一化键；空文本时删除）。
 */
export function applyBadgeUpdate(
  prev: Record<string, string>,
  payload: Pick<RemoteBadgeUpdatePayload, "appId" | "badgeText">,
): Record<string, string> {
  const key = payload.appId.trim().toLowerCase();
  if (!key) return prev;
  const badge = payload.badgeText.trim();
  if (!badge) {
    if (!(key in prev)) return prev;
    const next = { ...prev };
    delete next[key];
    return next;
  }
  if (prev[key] === badge) return prev;
  return { ...prev, [key]: badge };
}

/** 汇总所有远端应用的未读角标总数（`"99+"` 按 `99` 计，非数字非空串按 `1` 计）。 */
export function sumRemoteBadges(badges: Record<string, string>): number {
  let total = 0;
  for (const raw of Object.values(badges)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed === "99+") {
      total += 99;
      continue;
    }
    const digits = trimmed.endsWith("+") ? trimmed.slice(0, -1) : trimmed;
    if (/^\d+$/.test(digits)) {
      total += Number(digits);
    } else {
      total += 1;
    }
  }
  return total;
}

/** 按窗口标题不区分大小写匹配已缓存的远端应用角标。 */
export function lookupBadgeForTitle(badges: Record<string, string>, title: string): string | null {
  const lower = title.toLowerCase();
  if (!lower) return null;
  for (const [appId, badge] of Object.entries(badges)) {
    if (appId && badge && lower.includes(appId)) {
      return badge;
    }
  }
  return null;
}
