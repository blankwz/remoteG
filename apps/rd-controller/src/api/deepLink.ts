/**
 * 深度链接解析器（借鉴 OpenScreens `AppLink.swift`）。
 *
 * 支持外部快捷指令 / Spotlight / 浏览器链接直达：
 * - `rd://open?id=<deviceId>` 或 `rd://connect/<deviceId>` → `#/session/<deviceId>`
 * - `rd://apple/<host[:port]>` 或 `vnc://<host[:port]>` → `#/apple-screen?host=<host[:port]>`
 */

export type RdDeepLink =
  | { kind: "device"; deviceId: string }
  | { kind: "appleScreen"; host: string };

export function parseRdDeepLink(rawUrl: string): RdDeepLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const scheme = parsed.protocol.replace(/:$/, "").toLowerCase();
  if (scheme === "vnc") {
    const host = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
    return host ? { kind: "appleScreen", host } : null;
  }

  if (scheme === "rd") {
    const action = parsed.hostname.toLowerCase();
    if (action === "open") {
      const id = parsed.searchParams.get("id")?.trim();
      return id ? { kind: "device", deviceId: id } : null;
    }
    if (action === "connect") {
      const id = parsed.pathname.replace(/^\/+/, "").trim();
      return id ? { kind: "device", deviceId: id } : null;
    }
    if (action === "apple") {
      const host = parsed.pathname.replace(/^\/+/, "").trim() || parsed.searchParams.get("host")?.trim() || "";
      return host ? { kind: "appleScreen", host } : null;
    }
  }

  return null;
}

/** 将深度链接转换为前端 hash 路由。 */
export function deepLinkToHash(link: RdDeepLink): string {
  if (link.kind === "device") {
    return `#/session/${encodeURIComponent(link.deviceId)}`;
  }
  return `#/apple-screen?host=${encodeURIComponent(link.host)}`;
}
