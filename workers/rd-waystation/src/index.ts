/**
 * RD Waystation（《空间站》）服务端 — Cloudflare Workers 免费版 + SQLite Durable Objects。
 *
 * 设计定位（与方案实验室彻底分离）：
 * - 零 VPS 成本：依托 Cloudflare Workers Free Tier + SQLite Durable Objects（强一致、免运维）。
 * - 房间通信录：每个房间号独立映射为一个 `WaystationRoom` Durable Object，互不干扰。
 * - 自动 9 位短码：成员进入房间并上报各类连接方式（LAN / rd-iroh / rd-p2p / 自建中转 / EasyTier）后，
 *   服务端通过单次批量 RPC 为每条连接方式分配并绑定稳定的 9 位数字短码（优先保留自建中转既有的 9 位 ID），
 *   心跳期若端点未变化则在 10 分钟窗口内跳过 `ShortCodeIndex` 写入，节省 >90% Free Tier 写入额度。
 * - 安全与隐私：
 *   1) 支持可选全局访问令牌 `WAYSTATION_TOKEN`（Wrangler Secret，常量时间比对）；
 *   2) 支持房间口令：9 位短码反查同样校验所属房间口令，防止绕过口令枚举配对码；
 *   3) 成员入房签发 `sessionSecret`，退房 `leave` 校验 `sessionSecret`，防止他人伪造踢人下线。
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
  sessionSecret?: string;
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

export interface UpsertBatchItem {
  ownerKey: string;
  preferredCode9?: string | null;
  roomId: string;
  secretHash: string;
  peerId: string;
  nickname: string;
  scheme: WaystationScheme;
  label: string;
  target: string;
  pairCode: string;
  fingerprintShort: string;
  meta: Record<string, string>;
}

const ONLINE_TTL_MS = 45_000;
const STALE_PRUNE_MS = 24 * 60 * 60 * 1000;
/** 心跳期若端点未变更，每 10 分钟才向 ShortCodeIndex 续期一次，节省 Free Tier 写入额度。 */
const CODE_REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;
const VALID_SCHEMES = new Set<WaystationScheme>(["lan", "iroh", "p2p", "relay", "easytier"]);

function corsHeaders(): HeadersInit {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-Waystation-Token, X-Room-Secret, X-Session-Secret",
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
  const n = 100_000_000 + (buf[0] % 900_000_000);
  return String(n);
}

function randomSessionSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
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

function ensureColumn(sql: SqlStorage, table: string, column: string, ddl: string): void {
  const cols = sql
    .exec<{ name: string }>(`PRAGMA table_info(${table})`)
    .toArray()
    .map((c) => c.name);
  if (!cols.includes(column)) {
    sql.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

// ---------------------------------------------------------------------------
// Durable Object 1：全局 9 位短码索引（批量写入 + 房间口令校验）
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
          secret_hash TEXT NOT NULL DEFAULT '',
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
        CREATE TABLE IF NOT EXISTS code_attempts (
          caller_key TEXT PRIMARY KEY,
          failures INTEGER NOT NULL,
          window_start_ms INTEGER NOT NULL,
          blocked_until_ms INTEGER NOT NULL
        );
      `);
      ensureColumn(this.ctx.storage.sql, "short_codes", "secret_hash", "TEXT NOT NULL DEFAULT ''");
    });
  }

  /** 单次批量 RPC 为成员的全部连接方案分配或续期 9 位短码。 */
  async upsertBatch(entries: UpsertBatchItem[]): Promise<string[]> {
    const now = Date.now();
    this.ctx.storage.sql.exec(
      "DELETE FROM short_codes WHERE updated_at_ms < ?",
      now - STALE_PRUNE_MS,
    );

    const results: string[] = [];
    for (const entry of entries) {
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
           code9, owner_key, room_id, secret_hash, peer_id, nickname, scheme, label, target,
           pair_code, fingerprint_short, meta_json, updated_at_ms
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_key) DO UPDATE SET
           code9 = excluded.code9,
           room_id = excluded.room_id,
           secret_hash = excluded.secret_hash,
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
        entry.secretHash,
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
      results.push(chosenCode);
    }

    return results;
  }

  /** 根据 9 位数字短码解析目标连接方式（若所属房间启用了口令，则强制校验口令）。 */
  private recordCodeFailure(callerKey: string, now: number): boolean {
    if (!callerKey) return false;
    const windowMs = 5 * 60_000;
    const rows = this.ctx.storage.sql
      .exec<{ failures: number; window_start_ms: number }>(
        "SELECT failures, window_start_ms FROM code_attempts WHERE caller_key = ?",
        callerKey,
      )
      .toArray();
    const prev = rows[0];
    const failures =
      prev && now - prev.window_start_ms <= windowMs ? prev.failures + 1 : 1;
    const windowStart =
      prev && now - prev.window_start_ms <= windowMs ? prev.window_start_ms : now;
    const blockedUntil = failures >= 8 ? now + windowMs : 0;
    this.ctx.storage.sql.exec(
      `INSERT INTO code_attempts (caller_key, failures, window_start_ms, blocked_until_ms)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(caller_key) DO UPDATE SET
         failures = excluded.failures,
         window_start_ms = excluded.window_start_ms,
         blocked_until_ms = excluded.blocked_until_ms`,
      callerKey,
      failures,
      windowStart,
      blockedUntil,
    );
    return blockedUntil > 0;
  }

  async resolveCode(
    rawCode: string,
    roomSecret?: string,
    callerKey?: string,
  ): Promise<
    | { ok: true; entry: ShortCodeResolution }
    | { ok: false; status: number; error: string }
  > {
    const now = Date.now();
    const safeCaller = sanitizeText(callerKey, 80);
    if (safeCaller) {
      const blocked = this.ctx.storage.sql
        .exec<{ blocked_until_ms: number }>(
          "SELECT blocked_until_ms FROM code_attempts WHERE caller_key = ?",
          safeCaller,
        )
        .toArray()[0]?.blocked_until_ms;
      if (blocked && blocked > now) {
        return { ok: false, status: 429, error: "尝试次数过多，请稍后再试" };
      }
    }

    const code9 = normalizeCode9(rawCode);
    if (!code9) {
      return { ok: false, status: 400, error: "短码格式无效（应为 9 位数字）" };
    }
    const rows = this.ctx.storage.sql
      .exec<{
        code9: string;
        room_id: string;
        secret_hash: string;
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
    if (!row) {
      if (this.recordCodeFailure(safeCaller, now)) {
        return { ok: false, status: 429, error: "尝试次数过多，请稍后再试" };
      }
      return { ok: false, status: 404, error: "未找到该 9 位短码或已过期" };
    }
    if (now - row.updated_at_ms > STALE_PRUNE_MS) {
      this.ctx.storage.sql.exec("DELETE FROM short_codes WHERE code9 = ?", code9);
      return { ok: false, status: 404, error: "该 9 位短码已过期" };
    }

    if (row.secret_hash) {
      const provided = (roomSecret ?? "").trim();
      if (!provided) {
        return {
          ok: false,
          status: 403,
          error: "该短码所属房间已启用口令保护，请在安全项中填写房间口令后再查",
        };
      }
      const hash = await sha256Hex(provided);
      if (!constantTimeEquals(row.secret_hash, hash)) {
        if (this.recordCodeFailure(safeCaller, now)) {
          return { ok: false, status: 429, error: "尝试次数过多，请稍后再试" };
        }
        return { ok: false, status: 403, error: "房间口令不正确，拒绝解析该 9 位短码" };
      }
    }

    if (safeCaller) {
      this.ctx.storage.sql.exec("DELETE FROM code_attempts WHERE caller_key = ?", safeCaller);
    }

    let meta: Record<string, string> = {};
    try {
      meta = JSON.parse(row.meta_json) as Record<string, string>;
    } catch {
      meta = {};
    }
    return {
      ok: true,
      entry: {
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
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Durable Object 2：单房间通信录（每个房间号独立隔离 + sessionSecret 防伪造）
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
          endpoints_hash TEXT NOT NULL DEFAULT '',
          codes_refreshed_at_ms INTEGER NOT NULL DEFAULT 0,
          session_secret TEXT NOT NULL DEFAULT '',
          last_seen_ms INTEGER NOT NULL,
          explicit_offline INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS webrtc_signals (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          from_peer TEXT NOT NULL,
          to_peer TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL,
          created_at_ms INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_webrtc_signals_to ON webrtc_signals(to_peer, seq);
      `);
      ensureColumn(this.ctx.storage.sql, "members", "endpoints_hash", "TEXT NOT NULL DEFAULT ''");
      ensureColumn(
        this.ctx.storage.sql,
        "members",
        "codes_refreshed_at_ms",
        "INTEGER NOT NULL DEFAULT 0",
      );
      ensureColumn(this.ctx.storage.sql, "members", "session_secret", "TEXT NOT NULL DEFAULT ''");
    });
  }

  private async verifyRoomSecret(
    roomSecret?: string,
  ): Promise<{ ok: boolean; secretHash: string }> {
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
        return { ok: true, secretHash: hash };
      }
      return { ok: true, secretHash: "" };
    }
    if (!provided) return { ok: false, secretHash: existing };
    const hash = await sha256Hex(provided);
    return { ok: constantTimeEquals(existing, hash), secretHash: existing };
  }

  async syncMember(
    roomId: string,
    body: SyncRequestBody,
  ): Promise<
    | {
        ok: true;
        roomId: string;
        serverTimeMs: number;
        selfPeerId: string;
        sessionSecret: string;
        members: RoomMemberRecord[];
      }
    | { ok: false; status: number; error: string }
  > {
    const { ok: secretOk, secretHash } = await this.verifyRoomSecret(body.roomSecret);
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
    const normalizedInputs: {
      scheme: WaystationScheme;
      label: string;
      target: string;
      preferredCode9?: string | null;
      meta: Record<string, string>;
    }[] = [];

    for (const ep of rawEndpoints) {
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
      normalizedInputs.push({
        scheme: ep.scheme,
        label,
        target,
        preferredCode9: ep.preferredCode9,
        meta,
      });
    }

    const now = Date.now();
    const endpointsHash = await sha256Hex(
      JSON.stringify({ nickname, pairCode, secretHash, normalizedInputs }),
    );

    const existingMember = this.ctx.storage.sql
      .exec<{
        endpoints_json: string;
        endpoints_hash: string;
        codes_refreshed_at_ms: number;
        session_secret: string;
      }>(
        "SELECT endpoints_json, endpoints_hash, codes_refreshed_at_ms, session_secret FROM members WHERE peer_id = ?",
        peerId,
      )
      .toArray()[0];

    const sessionSecret = existingMember?.session_secret || randomSessionSecret();

    let published: PublishedEndpoint[] = [];
    let codesRefreshedAt = existingMember?.codes_refreshed_at_ms ?? 0;

    const canReuseCodes =
      Boolean(existingMember) &&
      existingMember.endpoints_hash === endpointsHash &&
      now - codesRefreshedAt < CODE_REFRESH_INTERVAL_MS;

    if (canReuseCodes) {
      try {
        published = JSON.parse(existingMember.endpoints_json) as PublishedEndpoint[];
      } catch {
        published = [];
      }
    } else if (normalizedInputs.length > 0) {
      const batch: UpsertBatchItem[] = normalizedInputs.map((ep, idx) => ({
        ownerKey: `${roomId}::${peerId}::${ep.scheme}::${idx}`,
        preferredCode9: ep.preferredCode9,
        roomId,
        secretHash,
        peerId,
        nickname,
        scheme: ep.scheme,
        label: ep.label,
        target: ep.target,
        pairCode,
        fingerprintShort,
        meta: ep.meta,
      }));
      const indexStub = this.env.SHORT_CODE_INDEX.getByName("global");
      const codes = await indexStub.upsertBatch(batch);
      published = normalizedInputs.map((ep, idx) => ({
        scheme: ep.scheme,
        label: ep.label,
        target: ep.target,
        shortCode9: codes[idx],
        meta: ep.meta,
      }));
      codesRefreshedAt = now;
    }

    this.ctx.storage.sql.exec(
      `INSERT INTO members (
         peer_id, nickname, os, pair_code, fingerprint_short, endpoints_json,
         endpoints_hash, codes_refreshed_at_ms, session_secret,
         last_seen_ms, explicit_offline
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(peer_id) DO UPDATE SET
         nickname = excluded.nickname,
         os = excluded.os,
         pair_code = excluded.pair_code,
         fingerprint_short = excluded.fingerprint_short,
         endpoints_json = excluded.endpoints_json,
         endpoints_hash = excluded.endpoints_hash,
         codes_refreshed_at_ms = excluded.codes_refreshed_at_ms,
         session_secret = excluded.session_secret,
         last_seen_ms = excluded.last_seen_ms,
         explicit_offline = 0`,
      peerId,
      nickname,
      os,
      pairCode,
      fingerprintShort,
      JSON.stringify(published),
      endpointsHash,
      codesRefreshedAt,
      sessionSecret,
      now,
    );

    const members = this.listMembersInternal(now);
    return {
      ok: true,
      roomId,
      serverTimeMs: now,
      selfPeerId: peerId,
      sessionSecret,
      members,
    };
  }

  async listMembers(
    roomSecret?: string,
  ): Promise<
    | { ok: true; serverTimeMs: number; members: RoomMemberRecord[] }
    | { ok: false; status: number; error: string }
  > {
    const { ok: secretOk } = await this.verifyRoomSecret(roomSecret);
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

  async leaveMember(
    peerId: string,
    sessionSecret?: string,
    roomSecret?: string,
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    const { ok: secretOk } = await this.verifyRoomSecret(roomSecret);
    if (!secretOk) {
      return { ok: false, status: 403, error: "房间口令不正确" };
    }
    const clean = sanitizeText(peerId, 80);
    if (!clean) return { ok: true };

    const row = this.ctx.storage.sql
      .exec<{ session_secret: string }>(
        "SELECT session_secret FROM members WHERE peer_id = ?",
        clean,
      )
      .toArray()[0];
    if (!row) return { ok: true };

    if (row.session_secret) {
      const provided = (sessionSecret ?? "").trim();
      if (!provided || !constantTimeEquals(row.session_secret, provided)) {
        return { ok: false, status: 403, error: "会话凭证无效，拒绝代为离线" };
      }
    }

    this.ctx.storage.sql.exec(
      "UPDATE members SET explicit_offline = 1 WHERE peer_id = ?",
      clean,
    );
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

  /** 投递 WebRTC SDP / ICE 信令消息（用于无公网端口节点与浏览器客户端配对直连）。 */
  async postSignal(body: {
    roomSecret?: string;
    fromPeer?: string;
    toPeer?: string;
    kind?: string;
    payload?: string;
  }): Promise<{ ok: true; seq: number } | { ok: false; status: number; error: string }> {
    const { ok: secretOk } = await this.verifyRoomSecret(body.roomSecret);
    if (!secretOk) {
      return { ok: false, status: 403, error: "房间口令不正确" };
    }
    const fromPeer = sanitizeText(body.fromPeer, 80);
    const toPeer = sanitizeText(body.toPeer, 80);
    const kind = sanitizeText(body.kind, 32);
    const payload = typeof body.payload === "string" ? body.payload.slice(0, 32 * 1024) : "";
    if (!fromPeer || !toPeer || !kind || !payload) {
      return { ok: false, status: 400, error: "信令参数不完整" };
    }
    const now = Date.now();
    this.ctx.storage.sql.exec("DELETE FROM webrtc_signals WHERE created_at_ms < ?", now - 120_000);
    this.ctx.storage.sql.exec(
      "INSERT INTO webrtc_signals (from_peer, to_peer, kind, payload, created_at_ms) VALUES (?, ?, ?, ?, ?)",
      fromPeer,
      toPeer,
      kind,
      payload,
      now,
    );
    const seqRow = this.ctx.storage.sql
      .exec<{ seq: number }>("SELECT last_insert_rowid() AS seq")
      .toArray()[0];
    return { ok: true, seq: seqRow?.seq ?? 0 };
  }

  /** 拉取发往指定 peer 的增量 WebRTC 信令。 */
  async pollSignals(
    toPeer: string,
    sinceSeq: number,
    roomSecret?: string,
  ): Promise<
    | {
        ok: true;
        signals: Array<{ seq: number; fromPeer: string; kind: string; payload: string }>;
      }
    | { ok: false; status: number; error: string }
  > {
    const { ok: secretOk } = await this.verifyRoomSecret(roomSecret);
    if (!secretOk) {
      return { ok: false, status: 403, error: "房间口令不正确" };
    }
    const target = sanitizeText(toPeer, 80);
    if (!target) {
      return { ok: false, status: 400, error: "缺少目标 peerId" };
    }
    const now = Date.now();
    this.ctx.storage.sql.exec("DELETE FROM webrtc_signals WHERE created_at_ms < ?", now - 120_000);
    const rows = this.ctx.storage.sql
      .exec<{ seq: number; from_peer: string; kind: string; payload: string }>(
        "SELECT seq, from_peer, kind, payload FROM webrtc_signals WHERE to_peer = ? AND seq > ? ORDER BY seq ASC LIMIT 32",
        target,
        Math.max(0, sinceSeq | 0),
      )
      .toArray();
    return {
      ok: true,
      signals: rows.map((r) => ({
        seq: r.seq,
        fromPeer: r.from_peer,
        kind: r.kind,
        payload: r.payload,
      })),
    };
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
        version: "0.2.0",
        mode: "cloudflare-do-sqlite",
        authRequired: Boolean(env.WAYSTATION_TOKEN?.trim()),
      });
    }

    if (!checkAccessToken(request, env)) {
      return jsonResponse({ ok: false, error: "访问令牌无效或缺失" }, 401);
    }

    // GET /api/codes/:code9 — 按 9 位短码反查目标连接方式（含房间口令校验 + 防爆破限流）
    const codeMatch = /^\/api\/codes\/([^/]+)$/.exec(path);
    if (request.method === "GET" && codeMatch) {
      const rawCode = decodeURIComponent(codeMatch[1]);
      const roomSecret =
        request.headers.get("X-Room-Secret") ??
        url.searchParams.get("roomSecret") ??
        undefined;
      const callerIp =
        request.headers.get("CF-Connecting-IP") ??
        request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
        "";
      const indexStub = env.SHORT_CODE_INDEX.getByName("global");
      const found = await indexStub.resolveCode(rawCode, roomSecret, callerIp);
      if (!found.ok) {
        return jsonResponse({ ok: false, error: found.error }, found.status);
      }
      return jsonResponse({ ok: true, entry: found.entry });
    }

    // /api/rooms/:roomId/(sync|members|leave|signal)
    const roomMatch = /^\/api\/rooms\/([^/]+)\/(sync|members|leave|signal)$/.exec(path);
    if (roomMatch) {
      const roomId = sanitizeRoomId(decodeURIComponent(roomMatch[1]));
      if (!roomId) {
        return jsonResponse(
          { ok: false, error: "房间号格式无效（仅支持字母、数字、中文、-_ .）" },
          400,
        );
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
          const body = await readJsonLimited<{
            peerId?: string;
            sessionSecret?: string;
            roomSecret?: string;
          }>(request);
          const sessionSecret =
            body.sessionSecret ?? request.headers.get("X-Session-Secret") ?? undefined;
          const roomSecret =
            body.roomSecret ?? request.headers.get("X-Room-Secret") ?? undefined;
          const result = await roomStub.leaveMember(
            body.peerId ?? "",
            sessionSecret,
            roomSecret,
          );
          if (!result.ok) {
            return jsonResponse({ ok: false, error: result.error }, result.status);
          }
          return jsonResponse({ ok: true, roomId });
        }

        if (action === "signal" && request.method === "POST") {
          const body = await readJsonLimited<{
            roomSecret?: string;
            fromPeer?: string;
            toPeer?: string;
            kind?: string;
            payload?: string;
          }>(request);
          const roomSecret =
            body.roomSecret ?? request.headers.get("X-Room-Secret") ?? undefined;
          const result = await roomStub.postSignal({ ...body, roomSecret });
          if (!result.ok) {
            return jsonResponse({ ok: false, error: result.error }, result.status);
          }
          return jsonResponse({ ok: true, seq: result.seq });
        }

        if (action === "signal" && request.method === "GET") {
          const toPeer = url.searchParams.get("to") ?? "";
          const sinceSeq = Number(url.searchParams.get("since") ?? "0") || 0;
          const roomSecret =
            request.headers.get("X-Room-Secret") ??
            url.searchParams.get("roomSecret") ??
            undefined;
          const result = await roomStub.pollSignals(toPeer, sinceSeq, roomSecret);
          if (!result.ok) {
            return jsonResponse({ ok: false, error: result.error }, result.status);
          }
          return jsonResponse({ ok: true, signals: result.signals });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "服务端处理异常";
        return jsonResponse({ ok: false, error: msg }, 400);
      }
    }

    return jsonResponse({ ok: false, error: "Not Found" }, 404);
  },
};
