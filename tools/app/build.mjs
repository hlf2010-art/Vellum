#!/usr/bin/env node
/* Builds the Sympo home-screen web app (iPhone, iPad, any browser) into tools/app/_site:
 *   index.html            Vellum-Lumen.html as is, plus the manifest, icon and offline-worker lines in <head>
 *   manifest.webmanifest  name from APP_NAME in Vellum-Lumen.html (one name, swappable), standalone, icons
 *   sw.js                 keeps the page on the device so it opens offline (version = hash of what ships)
 *   icons/                from tools/app/icons (rendered by render-icons.cjs from the brand icon)
 * The Mac app and the demo keep using Vellum-Lumen.html untouched; only this copy gets the web-app lines.
 *   node tools/app/build.mjs [outDir]
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.resolve(process.argv[2] || path.join(HERE, "_site"));
const ICONS = ["apple-touch-icon.png", "icon-192.png", "icon-512.png"];

const html = fs.readFileSync(path.join(ROOT, "Vellum-Lumen.html"), "utf8");
const name = (html.match(/const APP_NAME="([^"]+)"/) || [])[1];
if (!name) throw new Error("APP_NAME not found in Vellum-Lumen.html");
if (!html.includes("</head>")) throw new Error("no </head> in Vellum-Lumen.html");
const attr = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const manifest = {
  id: "./",
  name,
  short_name: name,
  start_url: "./",
  scope: "./",
  display: "standalone",
  orientation: "any",
  background_color: "#ECEDF0",
  theme_color: "#ECEDF0",
  icons: [
    { src: "icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

// The manifest is fetched with credentials so the sign-in cookie goes along (otherwise Access answers with its
// login page and the browser sees no manifest). The worker only registers over https or on this computer.
// Optional: the sync server the Settings sheet should prefill (set SYMPO_SYNC_SERVER when deploying; empty = none).
const sync = String(process.env.SYMPO_SYNC_SERVER || "").trim();
if (sync && !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(sync)) throw new Error("SYMPO_SYNC_SERVER must be a bare https origin");
const head = [
  `<link rel="manifest" href="manifest.webmanifest" crossorigin="use-credentials">`,
  `<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">`,
  `<meta name="apple-mobile-web-app-title" content="${attr(name)}">`,
  `<script>/* home-screen app */if("serviceWorker"in navigator&&(location.protocol==="https:"||/^(127\\.0\\.0\\.1|localhost)$/.test(location.hostname)))addEventListener("load",()=>{navigator.serviceWorker.register("sw.js").catch(()=>{});try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist().catch(()=>{})}catch(e){}})</script>`,
  ...(sync ? [`<script>window.SYMPO_SYNC_SERVER=${JSON.stringify(sync)}</script>`] : []),
].join("\n");
const page = html.replace("</head>", head + "\n</head>");

const manifestText = JSON.stringify(manifest, null, 2) + "\n";
const swSrc = fs.readFileSync(path.join(HERE, "sw.js"), "utf8");
const hash = crypto.createHash("sha256").update(page).update(manifestText).update(swSrc);
for (const f of ICONS) hash.update(fs.readFileSync(path.join(HERE, "icons", f)));
const version = hash.digest("hex").slice(0, 12);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "icons"), { recursive: true });
fs.writeFileSync(path.join(OUT, "index.html"), page);
fs.writeFileSync(path.join(OUT, "manifest.webmanifest"), manifestText);
fs.writeFileSync(path.join(OUT, "sw.js"), swSrc.replace("__VERSION__", version));
for (const f of ICONS) fs.copyFileSync(path.join(HERE, "icons", f), path.join(OUT, "icons", f));
console.log(`[app] built ${name} ${version} -> ${path.relative(process.cwd(), OUT) || OUT}`);
