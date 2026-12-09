/* Every request to the Sympo web app passes here first. Cloudflare Access already stands in front of the custom
 * domain; this is the second lock, so a missing or mistyped Access setting fails closed instead of open:
 *   - no Access settings baked in yet            -> 503, nothing served
 *   - any other host (e.g. <project>.pages.dev)  -> 404, so the default address never shows the app
 *   - no valid Access token for this application -> 403
 *   - anything the build doesn't ship, or not GET  -> 404
 * The token is the one Access adds to each request it lets through (Cf-Access-Jwt-Assertion header, or the
 * CF_Authorization cookie). It is checked against the team's public keys, this application's AUD tag, and its expiry.
 * Settings come from access.config.js, which tools/app/deploy.sh writes from your own computer (not in the repo). */
import { ACCESS } from "../access.config.js";

const KEY_TTL_MS = 60 * 60 * 1000;
const SHIPPED = /^\/(index\.html|sw\.js|manifest\.webmanifest|icons\/[a-z0-9-]+\.png)?$/;
let keyCache = { team: "", at: 0, keys: [] };

const b64urlBytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0));
const b64urlJSON = s => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));
export const teamHost = t => String(t || "").trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase();

async function teamKeys(team, fresh = false) {
  if (!fresh && keyCache.team === team && Date.now() - keyCache.at < KEY_TTL_MS && keyCache.keys.length) return keyCache.keys;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`, { cf: { cacheTtl: 300 } });
  if (!res.ok) throw new Error("certs " + res.status);
  const { keys = [] } = await res.json();
  keyCache = { team, at: Date.now(), keys };
  return keys;
}

export async function verifyAccessToken(token, { team, aud, now = Date.now() }) {
  team = teamHost(team);
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || !team || !aud) return false;
  let head, body;
  try { head = b64urlJSON(parts[0]); body = b64urlJSON(parts[1]); } catch { return false; }
  if (head.alg !== "RS256" || !head.kid) return false;
  let jwk = (await teamKeys(team)).find(k => k.kid === head.kid);
  if (!jwk) jwk = (await teamKeys(team, true)).find(k => k.kid === head.kid);   // keys rotate
  if (!jwk) return false;
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) return false;
  const sec = Math.floor(now / 1000);
  const auds = Array.isArray(body.aud) ? body.aud : [body.aud];
  if (!auds.includes(aud)) return false;
  if (body.iss !== `https://${team}`) return false;
  if (!(typeof body.exp === "number" && body.exp > sec)) return false;
  if (typeof body.nbf === "number" && body.nbf > sec + 60) return false;
  return true;
}

const page = (status, en, zh) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sympo</title>` +
  `<body style="margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.5 -apple-system,system-ui,sans-serif;background:#0A0B0D;color:#c9cbd0;text-align:center">` +
  `<div><p style="margin:0">${en}</p><p style="margin:4px 0 0;opacity:.7">${zh}</p></div>`,
  { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

function cookie(request, name) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : "";
}

export function makeGuard(cfg) {
  return async function onRequest({ request, next }) {
    const team = teamHost(cfg && cfg.teamDomain), aud = cfg && cfg.aud, host = String(cfg && cfg.host || "").toLowerCase();
    if (!team || !aud || !host) return page(503, "This app isn't set up yet.", "这个应用还没设置好。");
    const url = new URL(request.url);
    if (url.hostname.toLowerCase() !== host) return page(404, "Nothing here.", "这里什么也没有。");
    const token = request.headers.get("Cf-Access-Jwt-Assertion") || cookie(request, "CF_Authorization");
    let ok = false;
    try { ok = await verifyAccessToken(token, { team, aud }); } catch { ok = false; }
    if (!ok) return page(403, "This app is private.", "这是一个私人应用。");
    // Only what the build ships. Anything else (an old /backup or /voice call meant for the Mac's own server) gets a
    // small 404 instead of Pages' fallback, which would answer with the whole 5 MB page.
    if (!["GET", "HEAD"].includes(request.method) || !SHIPPED.test(url.pathname)) return page(404, "Nothing here.", "这里什么也没有。");
    const res = await next();
    const out = new Response(res.body, res);
    const icons = url.pathname.startsWith("/icons/");
    // The page, its worker and its manifest revalidate every time (a 304 when unchanged), so a deploy shows up on the
    // next launch; icons can sit for a day.
    out.headers.set("Cache-Control", icons ? "public, max-age=86400" : "no-cache");
    out.headers.set("X-Content-Type-Options", "nosniff");
    out.headers.set("X-Frame-Options", "SAMEORIGIN");
    out.headers.set("Referrer-Policy", "same-origin");
    out.headers.set("X-Robots-Tag", "noindex");
    return out;
  };
}

export const onRequest = makeGuard(ACCESS);
