# Sympo website

The public home page for Sympo (working name; it lives in one place, `BRAND` in `site.js`, plus the static English fallback in `index.html`): what it is, how it works, the waitlist and downloads.
It's static HTML, CSS and JS with no build step and no dependencies. It works in English and Chinese, in light and dark, from 320 px wide up.

```
website/
  index.html     page structure and icon sprite (English copy is the no-JS fallback)
  styles.css     tokens mirror design-system/tokens.css, plus the site's type, spacing and light
  site.js        copy for EN/中文, the hero story board, the AI modes scene, waitlist, downloads
  fonts/         Bricolage Grotesque (display) and Inter (body), both OFL, self-hosted
  assets/        the logo
  lab/           parked pieces kept for later polish, not linked from the page
  functions/     api/waitlist.js, the waitlist endpoint as a Cloudflare Pages Function
  _headers       security and cache headers for Cloudflare Pages
```

Preview locally: `cd website && python3 -m http.server 8080`, then open http://localhost:8080 (add `?lang=zh` for Chinese).

## Going live

Everything that isn't real yet lives in `CONFIG` at the top of `site.js`.

1. **Downloads.** Publish a GitHub release with a macOS build and a Windows build, then set `CONFIG.downloads.mac` and `.win` to the asset URLs (`releases/latest/download/<file>` always points at the newest release). Until then everyone joins the waitlist. Once a build is live for the visitor's system (guessed from the browser), the button becomes "Download for macOS" (or Windows); a visitor whose build isn't out yet still gets the waitlist button.
2. **Waitlist.** "Join the waitlist" (the section's one button) opens a small dialog that asks for an email, the preferred system (macOS or Windows, preselected from the browser on a computer) and, in their own words, what it's for. All three are required; joining sends one POST of `{email, os, use, lang}` to `CONFIG.waitlistEndpoint` (`/api/waitlist`). On Cloudflare Pages that's `functions/api/waitlist.js`, which saves each sign-up in the `WAITLIST` KV namespace, one key per email (joining twice keeps the first date). Wherever nothing can take the sign-up (a local preview, or Pages before the KV is bound) the server answers 404/405/501/503 and the dialog says sign-ups open soon and that nothing was sent. It never shows "You're on the list" unless the sign-up was saved. To download the list, set an `ADMIN_TOKEN` secret and run `curl -H "Authorization: Bearer $ADMIN_TOKEN" https://<site>/api/waitlist -o waitlist.csv`, or browse the KV namespace in the Cloudflare dashboard.
3. **Demo.** The in-browser demo is built from this repo by the same workflow and published inside the site at `/demo/` (`tools/demo/place-in-site.cjs` copies `dist/demo` there and scopes its headers, CSP included, to `/demo/*`), so it updates with `main`. `CONFIG.demo` is `"/demo/"`; the old `sympo-demo.pages.dev` redirects there. A "Try the demo" button then appears to the left of "Join the waitlist". Never link an unsigned download here: the system security warning is the wrong first impression.
4. **Hosting (Cloudflare Pages).** The Pages project is connected to this GitHub repo and builds every push to `main` itself: Root directory `website`, Build command `bash ../tools/website/pages-build.sh`, Build output `_site`, env `NODE_VERSION=22`. Functions come from `website/functions`. Without Actions, deploy from your own computer with `tools/website/deploy.sh` (builds the same way, uploads with Wrangler; signs in to Cloudflare in the browser once). `.github/workflows/deploy-website.yml` does the same on demand (Actions → Deploy website → Run workflow). Setup for that workflow:
   - Cloudflare → My Profile → API Tokens → Create Token → Custom token, permission **Account · Cloudflare Pages · Edit**, limited to your account. In the GitHub repo: Settings → Secrets and variables → Actions → Secrets → New repository secret, Name `CLOUDFLARE_API_TOKEN`, Secret = that token. The account ID is in the workflow (it isn't secret).
   - Run the workflow once. It creates the Pages project `sympoai` and publishes; the address (`sympoai.pages.dev`) is in the run log and under Workers & Pages.
   - Storage & Databases → KV → create `vellum-waitlist`. In the `sympoai` Pages project: Settings → Bindings → add KV namespace, variable `WAITLIST`. Optionally add the secret `ADMIN_TOKEN`. Run the workflow again so the binding applies.

   Fonts and assets are self-hosted, so the page doesn't depend on Google Fonts. Don't use the dashboard's drag-and-drop upload: it skips `functions/`, so the waitlist wouldn't work.
5. **Domain and sharing.** The public address is `https://sympoai.com`. It appears in `<head>` (canonical, hreflang, `og:*`, `twitter:*`), `robots.txt`, `sitemap.xml` and `demo/config.json`; change all four together if the domain or brand changes. `assets/og.png` is the 1200×630 share image (the light English hero; reshoot it if the headline changes). In Cloudflare: Pages project `sympoai` → Custom domains → add `sympoai.com` and `www.sympoai.com`, then the zone's Rules → Redirect Rules → "Redirect from WWW to root" so www lands on the bare domain. `sympoai.pages.dev` keeps working; the canonical tag tells search engines which address is the real one. `/lab/` pages are internal and marked noindex.

## Design rules

- **One idea: the board is the pitch.** The page is built from the app's own cards, lines and colours rather than screenshots. Colours mean what they mean in the app: A–D only for directions, green and red only for supports and counters, ink outlines for reasoning, and set-aside ideas sit under a sheet of vellum, readable, with the reason on top.
- **Five sections, nothing said twice.** Hero board, Why (the contrast), How (the zones board), Crew, Get the app. "Get Sympo" in the header is the only call to action above the last section; "Join the waitlist" appears once.
- **One system.** One spacing scale (`--s1`…`--s10`, `--section`), one radius set, one icon stroke (1.6), one segmented control for every "pick one of three", one primary button per card. Sibling buttons share size and label grammar.
- **Few words.** A title and one dry, true sentence per section. Helper text only where it prevents a mistake. Chinese is written, not translated; headings use `word-break: keep-all` with a zero-width space (`​`) marking where a line may break.
- **Light with a reason.** Boards are lit from the top left like paper on a drafting table; the waiting flag glows ("waiting on you"). Everything holds in dark mode.
- **Motion that explains.** The hero plays once when it scrolls into view (pinned and driven by scroll where the board fits on screen). Cards are paper: they lift, tilt as you drag and settle. Touch scrolls instead of dragging. With reduced motion every animation is off and the final state shows at once.
- **Layouts.** The hero board has three layouts (wide reads left to right; tablet and phone read top to bottom).
- **Story (2026-12-06 repositioning).** The hero is one person's thinking, before and after: a solo designer offered a six-month retainer while building their own product. Five beats: their raw words, the real question, three options (the Critic challenges one, with evidence and a fix), the decision with a "Reopen if" sign and a next step, and Day 9, when news hits that sign and the decision flags itself. It is labelled as a made-up story; every move on it must stay something the app does today (board checks, reopen signs, Critic). No feature narration in the captions. Use cases are by what you are stuck on, not by job (Finding direction / Developing an idea / Making a decision / Rethinking a problem), with no demo each. The contrast is against a chat that has memory, never a strawman. Change copy in `T` and `BOARD` in `site.js`, both languages together.
- Chinese text uses `fonts/VellumSansSC-subset.woff2`, Noto Sans SC (SIL OFL) cut down to the characters on the page (about 120 KB). After changing Chinese copy, re-subset it: collect the CJK characters from `site.js` and `index.html` into a text file, then run `pyftsubset NotoSansSC-VF.woff2 --text-file=chars.txt --flavor=woff2 --layout-features="*" --output-file=fonts/VellumSansSC-subset.woff2`. A missed character falls back to the system font. Then bump the `?v=` on its `url()` in `styles.css`, because fonts are cached for a week.
- The English page shows Chinese in one place, "简体中文" in the language menu. Those four characters have their own 2 KB file, `fonts/VellumSansSC-lang.woff2` (`pyftsubset fonts/VellumSansSC-subset.woff2 --text="简体中文" --flavor=woff2 --layout-features="*" --output-file=fonts/VellumSansSC-lang.woff2`), and the big subset's `unicode-range` leaves them out, so English visitors never download the full Chinese font. If the English page ever shows other Chinese characters, add them to both.
- `fonts/BricolageGrotesque-Variable.woff2` keeps the weight and optical-size axes but not width, which nothing uses (`fonttools varLib.instancer … wdth=100`): 78 KB instead of 132 KB. Restore the width axis before using `font-stretch` on headings.
- The deploy minifies `styles.css` and `site.js` (`tools/website/minify.mjs`, whitespace and comments only, run by `.github/workflows/deploy-website.yml`); the repo keeps the readable files. About a quarter smaller after Cloudflare's compression.
- Media below the fold stays off the first load: videos use `preload="none"`, and the finished cut's poster is a `data-poster` that `site.js` turns into `poster` one screen before it scrolls into view. Do the same for any new poster that sits below the fold.
