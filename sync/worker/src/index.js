/* Sympo board sync.
 *
 * One person's boards, kept so that every device they pair sees the same thing. The server is deliberately simple:
 * it never merges and never edits a board. It keeps whole versions and accepts a new one only when the device that
 * sends it has seen the version it replaces (or built on it). Anything else is refused with 409, and the device merges
 * on its side, where it knows what the person changed, then sends the merged board. So two devices can never
 * overwrite each other without one of them having read the other's work first.
 *
 * Every accepted version is kept (the newest 50 per board), so a bad merge or a delete can always be walked back.
 * A deleted board is marked, not erased: its last version stays.
 *
 * All of it lives in one Durable Object ("owner") with SQLite storage: boards, versions, media, devices, codes.
 * Bodies are stored gzipped, in 1 MiB rows.
 *
 * Auth: every device has its own token (only its SHA-256 is stored). A device is paired with the setup code (the
 * SETUP_CODE secret, set by tools/sync/deploy.sh) or with a one-time code another paired device asks for. Any device
 * can see the paired devices and revoke one. Ten wrong codes in ten minutes lock pairing for ten minutes.
 */
const V = "/v1";
const CHUNK = 1 << 20;
const KEEP_VERSIONS = 50;
const MEDIA_MAX = 50 << 20;
const CODE_TTL = 10 * 60e3;
const FAIL_WINDOW = 10 * 60e3, FAIL_MAX = 10;
const CODE_ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford: no I, L, O, U
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/, REV_RE = /^[A-Za-z0-9_.:-]{1,64}$/, MEDIA_RE = /^[A-Za-z0-9_.:-]{1,120}$/;

const CORS = {
  "Access-Control-Allow-Origin": "*", // tokens, not cookies: no ambient credential for another site to borrow
  "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, x-base, x-rev, x-revs, x-title, x-updated, x-kind, x-body",
  "Access-Control-Expose-Headers": "x-rev, x-kind, x-seq, x-deleted, x-updated",
  "Access-Control-Max-Age": "86400",
};
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });
const err = (status, error, extra) => json({ error, ...extra }, status);

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    if (url.pathname === "/" || url.pathname === V) return json({ ok: true, app: "sympo-sync", v: 1 });
    if (!url.pathname.startsWith(V + "/")) return err(404, "not found");
    if (!env.SETUP_CODE) return err(503, "setup code not set");
    return env.VAULT.get(env.VAULT.idFromName("owner")).fetch(req);
  },
};

const enc = new TextEncoder();
async function sha(s) { const d = await crypto.subtle.digest("SHA-256", enc.encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join(""); }
function b64url(bytes) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
const token = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const shortId = () => b64url(crypto.getRandomValues(new Uint8Array(6)));
function code(n) { const r = crypto.getRandomValues(new Uint8Array(n)); return [...r].map(b => CODE_ABC[b & 31]).join(""); }
const normCode = c => String(c || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
function sameText(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function gzip(bytes) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()); }
const isGzip = b => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
function decTitle(s) { try { return decodeURIComponent(s || "").slice(0, 200); } catch { return ""; } }

export class Vault {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql; this.seenAt = new Map();
    for (const q of [
      "CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, hash TEXT UNIQUE, name TEXT, created INTEGER, seen INTEGER, revoked INTEGER DEFAULT 0)",
      "CREATE TABLE IF NOT EXISTS codes(hash TEXT PRIMARY KEY, expires INTEGER, by TEXT)",
      "CREATE TABLE IF NOT EXISTS boards(id TEXT PRIMARY KEY, rev TEXT, updated INTEGER, title TEXT, deleted INTEGER DEFAULT 0, seq INTEGER, device TEXT)",
      "CREATE INDEX IF NOT EXISTS boards_seq ON boards(seq)",
      "CREATE TABLE IF NOT EXISTS versions(board TEXT, rev TEXT, at INTEGER, device TEXT, size INTEGER, PRIMARY KEY(board, rev))",
      "CREATE TABLE IF NOT EXISTS chunks(key TEXT, i INTEGER, data BLOB, PRIMARY KEY(key, i))",
      "CREATE TABLE IF NOT EXISTS media(key TEXT PRIMARY KEY, type TEXT, kind TEXT, size INTEGER, at INTEGER)",
      "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)",
    ]) this.sql.exec(q);
    try { ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch {}
  }

  one(q, ...a) { return this.sql.exec(q, ...a).toArray()[0] || null; }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  meta(k, d = null) { const r = this.one("SELECT v FROM meta WHERE k=?", k); return r ? JSON.parse(r.v) : d; }
  setMeta(k, v) { this.sql.exec("INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", k, JSON.stringify(v)); }
  nextSeq() { const s = (this.meta("seq", 0) || 0) + 1; this.setMeta("seq", s); return s; }

  putChunks(key, bytes) {
    this.sql.exec("DELETE FROM chunks WHERE key=?", key);
    for (let i = 0, n = 0; i < bytes.length; i += CHUNK, n++) this.sql.exec("INSERT INTO chunks(key,i,data) VALUES(?,?,?)", key, n, bytes.slice(i, i + CHUNK).buffer);
  }
  getChunks(key) {
    const rows = this.all("SELECT data FROM chunks WHERE key=? ORDER BY i", key).map(r => new Uint8Array(r.data));
    const out = new Uint8Array(rows.reduce((s, r) => s + r.length, 0));
    let o = 0; for (const r of rows) { out.set(r, o); o += r.length; }
    return out;
  }

  async auth(req) {
    const h = req.headers.get("authorization") || "";
    let t = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
    if (!t) { const p = (req.headers.get("sec-websocket-protocol") || "").split(",").map(s => s.trim()).find(s => s.startsWith("t.")); if (p) t = p.slice(2); }
    if (!t) return null;
    const d = this.one("SELECT id, name FROM devices WHERE hash=? AND revoked=0", await sha(t));
    if (d) { const now = Date.now(); if (now - (this.seenAt.get(d.id) || 0) > 5 * 60e3) { this.seenAt.set(d.id, now); this.sql.exec("UPDATE devices SET seen=? WHERE id=?", now, d.id); } }
    return d;
  }
  fails() { const now = Date.now(); return (this.meta("fails", []) || []).filter(t => now - t < FAIL_WINDOW); }

  async fetch(req) {
    const url = new URL(req.url), p = url.pathname.slice(V.length).split("/").filter(Boolean).map(decodeURIComponent), m = req.method;
    try {
      if (p[0] === "pair" && !p[1] && m === "POST") return await this.pair(req);
      const dev = await this.auth(req);
      if (!dev) return err(401, "not paired");
      if (p[0] === "live") return this.live(req, dev);
      if (p[0] === "me" && m === "GET") return json({ device: dev, usage: this.usage() });
      if (p[0] === "pair" && p[1] === "new" && m === "POST") return await this.newCode(dev);
      if (p[0] === "devices" && !p[1] && m === "GET") return json({ devices: this.all("SELECT id, name, created, seen FROM devices WHERE revoked=0 ORDER BY created"), me: dev.id });
      if (p[0] === "devices" && p[1] && m === "DELETE") return this.revoke(p[1]);
      if (p[0] === "heads" && m === "GET") return this.heads(Number(url.searchParams.get("since")) || 0);
      if (p[0] === "boards" && p[1]) {
        const id = p[1]; if (!ID_RE.test(id)) return err(400, "bad board id");
        if (!p[2] && m === "GET") return this.getBoard(id);
        if (!p[2] && m === "PUT") return await this.putBoard(req, dev, id);
        if (!p[2] && m === "DELETE") return this.delBoard(id, url.searchParams.get("base") || "", dev);
        if (p[2] === "versions" && !p[3] && m === "GET") return json({ versions: this.all("SELECT rev, at, device, size FROM versions WHERE board=? ORDER BY at DESC", id) });
        if (p[2] === "versions" && p[3] && m === "GET") return this.getVersion(id, p[3]);
      }
      if (p[0] === "media" && p[1] === "has" && m === "POST") return await this.hasMedia(req);
      if (p[0] === "media" && p[1] && !p[2]) {
        const key = p[1]; if (!MEDIA_RE.test(key)) return err(400, "bad media key");
        if (m === "GET") return this.getMedia(key);
        if (m === "PUT") return await this.putMedia(req, key);
      }
      return err(404, "not found");
    } catch (e) {
      return err(500, "server error", { detail: String(e && e.message || e).slice(0, 200) });
    }
  }

  /* ── devices ── */
  async pair(req) {
    if (this.fails().length >= FAIL_MAX) return err(429, "too many wrong codes, try again in 10 minutes");
    let body = {}; try { body = await req.json(); } catch {}
    const c = normCode(body.code), name = String(body.name || "Device").slice(0, 60);
    const master = normCode(this.env.SETUP_CODE);
    let ok = !!c && !!master && sameText(c, master);
    const h = c ? await sha("code:" + c) : "";
    if (!ok && h) { const row = this.one("SELECT hash FROM codes WHERE hash=? AND expires>?", h, Date.now()); if (row) { ok = true; this.sql.exec("DELETE FROM codes WHERE hash=?", h); } }
    if (!ok) { this.setMeta("fails", [...this.fails(), Date.now()]); return err(403, "wrong code"); }
    const t = token(), id = shortId(), now = Date.now();
    this.sql.exec("INSERT INTO devices(id, hash, name, created, seen) VALUES(?,?,?,?,?)", id, await sha(t), name, now, now);
    return json({ token: t, device: { id, name } });
  }
  async newCode(dev) {
    const c = code(8), expires = Date.now() + CODE_TTL;
    this.sql.exec("DELETE FROM codes WHERE expires<?", Date.now());
    this.sql.exec("INSERT INTO codes(hash, expires, by) VALUES(?,?,?)", await sha("code:" + c), expires, dev.id);
    return json({ code: c.slice(0, 4) + "-" + c.slice(4), expires });
  }
  revoke(id) {
    this.sql.exec("UPDATE devices SET revoked=1 WHERE id=?", id);
    for (const ws of this.ctx.getWebSockets(id)) { try { ws.close(4001, "revoked"); } catch {} }
    return json({ ok: true });
  }
  usage() {
    const n = k => this.one(k)?.n || 0;
    return { boards: n("SELECT COUNT(*) n FROM boards WHERE deleted=0"), versions: n("SELECT COUNT(*) n FROM versions"), media: n("SELECT COUNT(*) n FROM media"), bytes: this.sql.databaseSize || 0 };
  }

  /* ── boards ── */
  heads(since) {
    return json({ seq: this.meta("seq", 0) || 0, heads: this.all("SELECT id, rev, updated, title, deleted, seq FROM boards WHERE seq>? ORDER BY seq", since).map(h => ({ ...h, deleted: !!h.deleted })) });
  }
  bodyResponse(gz, extra) {
    return new Response(gz, { headers: { "Content-Type": "application/json", "Content-Encoding": "gzip", "Cache-Control": "no-store", ...CORS, ...extra }, encodeBody: "manual" });
  }
  getBoard(id) {
    const cur = this.one("SELECT rev, deleted, updated FROM boards WHERE id=?", id);
    if (!cur) return err(404, "no such board");
    return this.bodyResponse(this.getChunks("v:" + id + ":" + cur.rev), { "x-rev": cur.rev, "x-deleted": cur.deleted ? "1" : "0", "x-updated": String(cur.updated || 0) });
  }
  getVersion(id, rev) {
    if (!this.one("SELECT rev FROM versions WHERE board=? AND rev=?", id, rev)) return err(404, "no such version");
    return this.bodyResponse(this.getChunks("v:" + id + ":" + rev), { "x-rev": rev });
  }
  async putBoard(req, dev, id) {
    const base = req.headers.get("x-base") || "", rev = req.headers.get("x-rev") || "";
    const revs = (req.headers.get("x-revs") || "").split(",").filter(r => REV_RE.test(r)).slice(-64);
    if (!REV_RE.test(rev)) return err(400, "bad rev");
    const title = decTitle(req.headers.get("x-title")), updated = Number(req.headers.get("x-updated")) || Date.now();
    let body = new Uint8Array(await req.arrayBuffer());
    if (!body.length) return err(400, "empty board");
    if (req.headers.get("x-body") === "gzip") { if (!isGzip(body)) return err(400, "body is not gzip"); }
    else body = await gzip(body);
    /* from here on nothing awaits: the check and the write are one step, so two devices can't both pass the check */
    const cur = this.one("SELECT rev, deleted FROM boards WHERE id=?", id);
    if (cur && cur.rev === rev && !cur.deleted) return json({ rev, seq: this.meta("seq", 0), same: true });
    /* accepted when the board is new here, when the sender saw the stored version (base), or when it built on it
       (the stored version is in its lineage). A deleted board comes back only from a device that saw the delete's
       version: one that had changes the delete would have thrown away. */
    const ok = !cur || cur.rev === base || (!cur.deleted && revs.includes(cur.rev));
    if (!ok) return err(409, "conflict", { rev: cur.rev, deleted: !!cur.deleted });
    this.putChunks("v:" + id + ":" + rev, body);
    this.sql.exec("INSERT OR REPLACE INTO versions(board, rev, at, device, size) VALUES(?,?,?,?,?)", id, rev, Date.now(), dev.id, body.length);
    const seq = this.nextSeq();
    this.sql.exec("INSERT INTO boards(id, rev, updated, title, deleted, seq, device) VALUES(?,?,?,?,0,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev, updated=excluded.updated, title=excluded.title, deleted=0, seq=excluded.seq, device=excluded.device", id, rev, updated, title, seq, dev.id);
    this.prune(id, rev);
    this.broadcast({ t: "seq", seq, id, from: dev.id });
    return json({ rev, seq });
  }
  prune(id, keep) {
    const old = this.all("SELECT rev FROM versions WHERE board=? AND rev<>? ORDER BY at DESC LIMIT -1 OFFSET ?", id, keep, KEEP_VERSIONS - 1);
    for (const { rev } of old) { this.sql.exec("DELETE FROM chunks WHERE key=?", "v:" + id + ":" + rev); this.sql.exec("DELETE FROM versions WHERE board=? AND rev=?", id, rev); }
  }
  delBoard(id, base, dev) {
    const cur = this.one("SELECT rev, deleted FROM boards WHERE id=?", id);
    if (!cur || cur.deleted) return json({ ok: true });
    if (cur.rev !== base) return err(409, "conflict", { rev: cur.rev, deleted: false });
    const seq = this.nextSeq();
    this.sql.exec("UPDATE boards SET deleted=1, seq=?, device=? WHERE id=?", seq, dev.id, id);
    this.broadcast({ t: "seq", seq, id, from: dev.id });
    return json({ ok: true, seq });
  }

  /* ── media: write once, keyed by the app's own media key ── */
  async hasMedia(req) {
    let keys = []; try { keys = (await req.json()).keys || []; } catch {}
    keys = keys.filter(k => typeof k === "string" && MEDIA_RE.test(k)).slice(0, 500);
    const have = keys.filter(k => this.one("SELECT key FROM media WHERE key=?", k));
    return json({ have });
  }
  async putMedia(req, key) {
    if (this.one("SELECT key FROM media WHERE key=?", key)) return json({ ok: true, had: true });
    const len = Number(req.headers.get("content-length") || 0);
    if (len > MEDIA_MAX) return err(413, "file too large to sync");
    const body = new Uint8Array(await req.arrayBuffer());
    if (body.length > MEDIA_MAX) return err(413, "file too large to sync");
    if (this.one("SELECT key FROM media WHERE key=?", key)) return json({ ok: true, had: true });
    const type = (req.headers.get("content-type") || "application/octet-stream").slice(0, 100), kind = req.headers.get("x-kind") === "text" ? "text" : "blob";
    this.putChunks("m:" + key, body);
    this.sql.exec("INSERT INTO media(key, type, kind, size, at) VALUES(?,?,?,?,?)", key, type, kind, body.length, Date.now());
    return json({ ok: true });
  }
  getMedia(key) {
    const m = this.one("SELECT type, kind FROM media WHERE key=?", key);
    if (!m) return err(404, "no such media");
    return new Response(this.getChunks("m:" + key), { headers: { "Content-Type": m.type, "x-kind": m.kind, "Cache-Control": "private, max-age=31536000, immutable", ...CORS } });
  }

  /* ── live: a hibernating socket that only says "something changed" ── */
  live(req, dev) {
    if (req.headers.get("upgrade") !== "websocket") return err(426, "websocket only");
    const pair = new WebSocketPair(), [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [dev.id]);
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": "sympo.v1" } });
  }
  broadcast(msg) { const s = JSON.stringify(msg); for (const ws of this.ctx.getWebSockets()) { try { ws.send(s); } catch {} } }
  webSocketMessage() {}
  webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code); } catch {} }
  webSocketError() {}
}
