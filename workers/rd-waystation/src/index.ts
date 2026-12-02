/**
 * RD Waystation（《中间站》）服务端 — Cloudflare Workers 免费版 + SQLite Durable Objects。
 *
 * 设计定位（与方案实验室彻底分离）：
 * - 零 VPS 成本：依托 Cloudflare Workers Free Tier + SQLite Durable Objects（强一致、免运维）。
 * - 房间通信录：每个房间号独立映射为一个 `WaystationRoom` Durable Object，互不干扰。
 * - 自动 9 位短码：成员进入房间并上报各类连接方式（LAN / rd-iroh / rd-p2p / 自建中转 / EasyTier）后，
 *   服务端自动为每条连接方式分配并绑定稳定的 9 位数字短码（优先保留自建中转既有的 9 位 ID），
 *   并在全局 `ShortCodeIndex` 注册，供手动输入 9 位短码精准切换通道使用。
 * - 隐私安全：支持可选服务端令牌 `WAYSTATION_TOKEN`（Wrangler Secret）及房间口令，
 *   全站仅存储连接路由元数据，绝不中转音视频流量。
 */
import { DurableObject } from "cloudflare:workers";

export interface Env {
  WAYSTATION_ROOM: DurableObjectNamespace<WaystationRoom>;
  SHORT_CODE_INDEX: DurableObjectNamespace<ShortCodeIndex>;
  /** 可选：部署者通过 `wrangler secret put WAYSTATION_TOKEN` 设置的全局访问令牌。 */
  WAYSTATION_TOKEN?: string;
}

export type WaystationScheme = "lan" | "iroh" | "p2p" | "relay" | "easytier";

export interface EndpointInput {
  scheme: WaystationScheme;
  label: string;
  target: string;
  /** 可选：优先尝试绑定的 9 位短码（如自建中转已生成的 9 位 ID）。 */
  preferredCode9?: string | null;
  /** 可选补充信息（如中继服务器地址、EasyTier 邀请码、虚拟 IP 等）。 */
  meta?: Record<string, string>;
}

export interface PublishedEndpoint {
  scheme: WaystationScheme;
  label: string;
  target: string;
  shortCode9: string;
  meta: Record<string, string>;
}

export interface SyncRequestBody {
  peerId: string;
  nickname: string;
  os?: string;
  pairCode?: string;
  fingerprintShort?: string;
  roomSecret?: string;
  endpoints: EndpointInput[];
}

export interface RoomMemberRecord {
  peerId: string;
  nickname: string;
  os: string;
  pairCode: string;
  fingerprintShort: string;
  online: boolean;
  lastSeenMs: number;
  endpoints: PublishedEndpoint[];
}

export interface ShortCodeResolution {
  code9: string;
  roomId: string;
  peerId: string;
  nickname: string;
  scheme: WaystationScheme;
  label: string;
  target: string;
  pairCode: string;
  fingerprintShort: string;
  meta: Record<string, string>;
  updatedAtMs: number;
}

const ONLINE_TTL_MS = 45_000;
const STALE_PRUNE_MS = 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;
const VALID_SCHEMES = new Set<WaystationScheme>(["lan", "iroh", "p2p", "relay", "easytier"]);

function corsHeaders(): HeadersInit {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Waystation-Token, X-Room-Secret",
    "Cache-Control": "no-store",
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(),
    },
  });
}

function normalizeCode9(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  return digits.length === 9 ? digits : null;
}

function randomCode9(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  // 范围 100_000_000 ~ 999_999_999，避免前导 0 引发用户输入歧义
  const n = 100_000_000 + (buf[0] % 900_000_000);
  return String(n);
}

function sanitizeRoomId(raw: string): string | null {
  const cleaned = raw.trim().slice(0, 64);
  if (!cleaned || !/^[a-zA-Z0-9_\-\u4e00-\u9fa5.]{1,64}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, maxLen);
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEquals(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.byteLength !== bb.byteLength) return false;
  return crypto.subtle.timingSafeEqual(ba, bb);
}

async function readJsonLimited<T>(request: Request): Promise<T> {
  const contentLength = request.headers.get("Content-Length");
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    throw new Error("请求体过大");
  }
  const reader = request.body?.getReader();
  if (!reader) {
    throw new Error("请求体为空");
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("请求体超过 64KB 限制");
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(merged)) as T;
}

// ---------------------------------------------------------------------------
// Durable Object 1：全局 9 位短码索引（支持跨房间/手动输入 9 位短码精准切换）
// ---------------------------------------------------------------------------

export class ShortCodeIndex extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS short_codes (
          code9 TEXT PRIMARY KEY,
          owner_key TEXT NOT NULL UNIQUE,
          room_id TEXT NOT NULL,
          peer_id TEXT NOT NULL,
          nickname TEXT NOT NULL,
          scheme TEXT NOT NULL,
          label TEXT NOT NULL,
          target TEXT NOT NULL,
          pair_code TEXT NOT NULL,
          fingerprint_short TEXT NOT NULL,
          meta_json TEXT NOT NULL,
          updated_at_ms INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_short_codes_updated ON short_codes(updated_at_ms);
      `);
    });
  }

  /** 为某成员的某条连接方案分配或更新稳定的 9 位数字短码。 */
  async upsertCode(entry: {
    ownerKey: string;
    preferredCode9?: string | null;
    roomId: string;
    peerId: string;
    nickname: string;
    scheme: WaystationScheme;
    label: string;
    target: string;
    pairCode: string;
    fingerprintShort: string;
    meta: Record<string, string>;
  }): Promise<string> {
    const now = Date.now();
    // 清理 24 小时前失效记录，保持 SQLite 极轻量化
    this.ctx.storage.sql.exec(
      "DELETE FROM short_codes WHERE updated_at_ms < ?",
      now - STALE_PRUNE_MS,
    );

    const existingRows = this.ctx.storage.sql
      .exec<{ code9: string }>(
        "SELECT code9 FROM short_codes WHERE owner_key = ?",
        entry.ownerKey,
      )
      .toArray();

    let chosenCode = existingRows[0]?.code9 ?? null;
    const preferred = normalizeCode9(entry.preferredCode9);

    if (preferred && chosenCode !== preferred) {
      const taken = this.ctx.storage.sql
        .exec<{ owner_key: string }>(
          "SELECT owner_key FROM short_codes WHERE code9 = ?",
          preferred,
        )
        .toArray();
      if (taken.length === 0 || taken[0].owner_key === entry.ownerKey) {
        if (chosenCode) {
          this.ctx.storage.sql.exec(
            "DELETE FROM short_codes WHERE owner_key = ?",
            entry.ownerKey,
          );
        }
        chosenCode = preferred;
      }
    }

    if (!chosenCode) {
      for (let attempt = 0; attempt < 24; attempt++) {
        const candidate = randomCode9();
        const taken = this.ctx.storage.sql
          .exec<{ code9: string }>(
            "SELECT code9 FROM short_codes WHERE code9 = ?",
            candidate,
          )
          .toArray();
        if (taken.length === 0) {
          chosenCode = candidate;
          break;
        }
      }
      if (!chosenCode) {
        throw new Error("无法分配 9 位短码，请稍后重试");
      }
    }

    this.ctx.storage.sql.exec(
      `INSERT INTO short_codes (
         code9, owner_key, room_id, peer_id, nickname, scheme, label, target,
         pair_code, fingerprint_short, meta_json, updated_at_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner_key) DO UPDATE SET
         code9 = excluded.code9,
         room_id = excluded.room_id,
         peer_id = excluded.peer_id,
         nickname = excluded.nickname,
         scheme = excluded.scheme,
         label = excluded.label,
         target = excluded.target,
         pair_code = excluded.pair_code,
         fingerprint_short = excluded.fingerprint_short,
         meta_json = excluded.meta_json,
         updated_at_ms = excluded.updated_at_ms`,
      chosenCode,
      entry.ownerKey,
      entry.roomId,
      entry.peerId,
      entry.nickname,
      entry.scheme,
      entry.label,
      entry.target,
      entry.pairCode,
      entry.fingerprintShort,
      JSON.stringify(entry.meta ?? {}),
      now,
    );

    return chosenCode;
  }

  /** 根据 9 位数字短码解析目标连接方式与元数据。 */
  async resolveCode(rawCode: string): Promise<ShortCodeResolution | null> {
    const code9 = normalizeCode9(rawCode);
    if (!code9) return null;
    const rows = this.ctx.storage.sql
      .exec<{
        code9: string;
        room_id: string;
        peer_id: string;
        nickname: string;
        scheme: string;
        label: string;
        target: string;
        pair_code: string;
        fingerprint_short: string;
        meta_json: string;
        updated_at_ms: number;
      }>("SELECT * FROM short_codes WHERE code9 = ?", code9)
      .toArray();

    const row = rows[0];
    if (!row) return null;
    if (Date.now() - row.updated_at_ms > STALE_PRUNE_MS) {
      this.ctx.storage.sql.exec("DELETE FROM short_codes WHERE code9 = ?", code9);
      return null;
    }
    let meta: Record<string, string> = {};
    try {
      meta = JSON.parse(row.meta_json) as Record<string, string>;
    } catch {
      meta = {};
    }
    return {
      code9: row.code9,
      roomId: row.room_id,
      peerId: row.peer_id,
      nickname: row.nickname,
      scheme: (VALID_SCHEMES.has(row.scheme as WaystationScheme)
        ? row.scheme
        : "lan") as WaystationScheme,
      label: row.label,
      target: row.target,
      pairCode: row.pair_code,
      fingerprintShort: row.fingerprint_short,
      meta,
      updatedAtMs: row.updated_at_ms,
    };
  }
}

// ---------------------------------------------------------------------------
// Durable Object 2：单房间通信录（每个房间号独立隔离）
// ---------------------------------------------------------------------------

export class WaystationRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_meta (
          k TEXT PRIMARY KEY,
          v TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS members (
          peer_id TEXT PRIMARY KEY,
          nickname TEXT NOT NULL,
          os TEXT NOT NULL,
          pair_code TEXT NOT NULL,
          fingerprint_short TEXT NOT NULL,
          endpoints_json TEXT NOT NULL,
          last_seen_ms INTEGER NOT NULL,
          explicit_offline INTEGER NOT NULL DEFAULT 0
        );
      `);
    });
  }

  private async verifyRoomSecret(roomSecret?: string): Promise<boolean> {
    const existing = this.ctx.storage.sql
      .exec<{ v: string }>("SELECT v FROM room_meta WHERE k = 'secret_hash'")
      .toArray()[0]?.v;
    const provided = (roomSecret ?? "").trim();
    if (!existing) {
      if (provided.length > 0) {
        const hash = await sha256Hex(provided);
        this.ctx.storage.sql.exec(
          "INSERT OR REPLACE INTO room_meta (k, v) VALUES ('secret_hash', ?)",
          hash,
        );
      }
      return true;
    }
    if (!provided) return false;
    const hash = await sha256Hex(provided);
    return constantTimeEquals(existing, hash);
  }

  async syncMember(
    roomId: string,
    body: SyncRequestBody,
  ): Promise<{ ok: true; roomId: string; serverTimeMs: number; selfPeerId: string; members: RoomMemberRecord[] } | { ok: false; status: number; error: string }> {
    const secretOk = await this.verifyRoomSecret(body.roomSecret);
    if (!secretOk) {
      return { ok: false, status: 403, error: "房间口令不正确（该房间已启用口令保护）" };
    }

    const peerId = sanitizeText(body.peerId, 80);
    const nickname = sanitizeText(body.nickname, 40) || "未命名设备";
    if (!peerId) {
      return { ok: false, status: 400, error: "peerId 不能为空" };
    }
    const os = sanitizeText(body.os, 32) || "unknown";
    const pairCode = sanitizeText(body.pairCode, 16);
    const fingerprintShort = sanitizeText(body.fingerprintShort, 32);

    const rawEndpoints = Array.isArray(body.endpoints) ? body.endpoints.slice(0, 16) : [];
    const indexStub = this.env.SHORT_CODE_INDEX.getByName("global");
    const published: PublishedEndpoint[] = [];

    for (let i = 0; i < rawEndpoints.length; i++) {
      const ep = rawEndpoints[i];
      if (!ep || !VALID_SCHEMES.has(ep.scheme)) continue;
      const target = sanitizeText(ep.target, 512);
      if (!target) continue;
      const label = sanitizeText(ep.label, 64) || ep.scheme.toUpperCase();
      const meta: Record<string, string> = {};
      if (ep.meta && typeof ep.meta === "object") {
        for (const [k, v] of Object.entries(ep.meta).slice(0, 12)) {
          if (typeof v === "string") {
            meta[k.slice(0, 32)] = v.slice(0, 256);
          }
        }
      }
      const ownerKey = `${roomId}::${peerId}::${ep.scheme}::${i}`;
      const shortCode9 = await indexStub.upsertCode({
        ownerKey,
        preferredCode9: ep.preferredCode9,
        roomId,
        peerId,
        nickname,
        scheme: ep.scheme,
        label,
        target,
        pairCode,
        fingerprintShort,
        meta,
      });
      published.push({
        scheme: ep.scheme,
        label,
        target,
        shortCode9,
        meta,
      });
    }

    const now = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT INTO members (
         peer_id, nickname, os, pair_code, fingerprint_short, endpoints_json,
         last_seen_ms, explicit_offline
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(peer_id) DO UPDATE SET
         nickname = excluded.nickname,
         os = excluded.os,
         pair_code = excluded.pair_code,
         fingerprint_short = excluded.fingerprint_short,
         endpoints_json = excluded.endpoints_json,
         last_seen_ms = excluded.last_seen_ms,
         explicit_offline = 0`,
      peerId,
      nickname,
      os,
      pairCode,
      fingerprintShort,
      JSON.stringify(published),
      now,
    );

    const members = this.listMembersInternal(now);
    return {
      ok: true,
      roomId,
      serverTimeMs: now,
      selfPeerId: peerId,
      members,
    };
  }

  async listMembers(
    roomSecret?: string,
  ): Promise<{ ok: true; serverTimeMs: number; members: RoomMemberRecord[] } | { ok: false; status: number; error: string }> {
    const secretOk = await this.verifyRoomSecret(roomSecret);
    if (!secretOk) {
      return { ok: false, status: 403, error: "房间口令不正确" };
    }
    const now = Date.now();
    return {
      ok: true,
      serverTimeMs: now,
      members: this.listMembersInternal(now),
    };
  }

  async leaveMember(peerId: string): Promise<{ ok: true }> {
    const clean = sanitizeText(peerId, 80);
    if (clean) {
      this.ctx.storage.sql.exec(
        "UPDATE members SET explicit_offline = 1 WHERE peer_id = ?",
        clean,
      );
    }
    return { ok: true };
  }

  private listMembersInternal(now: number): RoomMemberRecord[] {
    this.ctx.storage.sql.exec(
      "DELETE FROM members WHERE last_seen_ms < ?",
      now - STALE_PRUNE_MS,
    );
    const rows = this.ctx.storage.sql
      .exec<{
        peer_id: string;
        nickname: string;
        os: string;
        pair_code: string;
        fingerprint_short: string;
        endpoints_json: string;
        last_seen_ms: number;
        explicit_offline: number;
      }>("SELECT * FROM members ORDER BY last_seen_ms DESC")
      .toArray();

    return rows.map((row) => {
      let endpoints: PublishedEndpoint[] = [];
      try {
        endpoints = JSON.parse(row.endpoints_json) as PublishedEndpoint[];
      } catch {
        endpoints = [];
      }
      const online =
        row.explicit_offline === 0 && now - row.last_seen_ms <= ONLINE_TTL_MS;
      return {
        peerId: row.peer_id,
        nickname: row.nickname,
        os: row.os,
        pairCode: row.pair_code,
        fingerprintShort: row.fingerprint_short,
        online,
        lastSeenMs: row.last_seen_ms,
        endpoints,
      };
    });
  }
}

// ---------------------------------------------------------------------------
// Worker 入口路由
// ---------------------------------------------------------------------------

function checkAccessToken(request: Request, env: Env): boolean {
  const required = env.WAYSTATION_TOKEN?.trim();
  if (!required) return true;
  const auth = request.headers.get("Authorization") ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const headerToken = (request.headers.get("X-Waystation-Token") ?? "").trim();
  const candidate = bearer || headerToken;
  if (!candidate) return false;
  return constantTimeEquals(required, candidate);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "GET" && (path === "/" || path === "/health")) {
      return jsonResponse({
        ok: true,
        service: "rd-waystation",
        version: "0.1.0",
        mode: "cloudflare-do-sqlite",
        authRequired: Boolean(env.WAYSTATION_TOKEN?.trim()),
      });
    }

    if (!checkAccessToken(request, env)) {
      return jsonResponse({ ok: false, error: "访问令牌无效或缺失" }, 401);
    }

    // GET /api/codes/:code9 — 按 9 位短码反查目标连接方式
    const codeMatch = /^\/api\/codes\/([^/]+)$/.exec(path);
    if (request.method === "GET" && codeMatch) {
      const rawCode = decodeURIComponent(codeMatch[1]);
      const indexStub = env.SHORT_CODE_INDEX.getByName("global");
      const found = await indexStub.resolveCode(rawCode);
      if (!found) {
        return jsonResponse({ ok: false, error: "未找到该 9 位短码或已过期" }, 404);
      }
      return jsonResponse({ ok: true, entry: found });
    }

    // /api/rooms/:roomId/(sync|members|leave)
    const roomMatch = /^\/api\/rooms\/([^/]+)\/(sync|members|leave)$/.exec(path);
    if (roomMatch) {
      const roomId = sanitizeRoomId(decodeURIComponent(roomMatch[1]));
      if (!roomId) {
        return jsonResponse({ ok: false, error: "房间号格式无效（仅支持字母、数字、中文、-_ .）" }, 400);
      }
      const action = roomMatch[2];
      const roomStub = env.WAYSTATION_ROOM.getByName(roomId);

      try {
        if (action === "sync" && request.method === "POST") {
          const body = await readJsonLimited<SyncRequestBody>(request);
          const result = await roomStub.syncMember(roomId, body);
          if (!result.ok) {
            return jsonResponse({ ok: false, error: result.error }, result.status);
          }
          return jsonResponse(result);
        }

        if (action === "members" && request.method === "GET") {
          const secret =
            request.headers.get("X-Room-Secret") ??
            url.searchParams.get("roomSecret") ??
            undefined;
          const result = await roomStub.listMembers(secret);
          if (!result.ok) {
            return jsonResponse({ ok: false, error: result.error }, result.status);
          }
          return jsonResponse({ ...result, roomId });
        }

        if (action === "leave" && request.method === "POST") {
          const body = await readJsonLimited<{ peerId?: string }>(request);
          await roomStub.leaveMember(body.peerId ?? "");
          return jsonResponse({ ok: true, roomId });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "服务端处理异常";
        return jsonResponse({ ok: false, error: msg }, 400);
      }
    }

    return jsonResponse({ ok: false, error: "Not Found" }, 404);
  },
};
