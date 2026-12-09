# In-browser demo

The website's "Try the demo" opens a static build of the app in demo mode. It is built from `Vellum-Lumen.html` on every push, so it follows `main`.

What a visitor gets:

- The demo board: a small team pricing its meeting-notes app, decided five weeks ago (freemium, reopen if a free user costs over $0.50 a month). The same story as the website's hero and the app's own sample (`samplePricing()` builds both).
- One cue: add the new evidence (Week 6, the first bill). It counters the estimate the decision rests on, which hits the reopen condition; watch the crew re-check the decision, then open the decision and keep or reopen it.
- The crew replays one real run, recorded beforehand. The note says "recorded re-check", the decision view says "Crew re-check · recorded", and the crew menu says which model it was and when.
- Everything that needs no model works for real: cards, relations, snapping, the decision view, board checks, Undo.
- Nothing leaves the browser. Boards, settings and files live in memory, and a refresh starts over. The headers (`site/_headers`) only allow requests to the page's own origin.
- No local model setup, no Media Studio, and no download.

## Files

| Path | What it is |
|---|---|
| `config.json` | Page title, the website link for "Join the waitlist" (`site`), media file names, what the build strips |
| `recording.json` | The crew run the demo replays. `real: true` only when written by `tools/demo/record-run.cjs` |
| `media/` | Real media for the demo board, when a story needs any (`media` in `config.json`). The pricing story needs none: its screenshots (the beta feedback inbox, the invoice email) are painted in code, in the board's language |
| `site/` | Copied into the build as is: `terms.html`, `_headers`, `robots.txt` |
| `fonts/` | The app's Chinese font cut in two: `sc-ui.woff2` (the ~900 characters the interface and demo board show) and `sc-rest.woff2` (the rest, for what visitors type). Made by `../tools/demo/slice-sc-font.py`; re-run it after Chinese copy changes or the app's font is re-subset. The build warns when they are out of date and falls back to the one full file |
| `../tools/demo/build.mjs` | The build: `npm run build:demo` (release) or `npm run build:demo:dev` |
| `lazy-functions.json` | The app functions the demo's first screen never runs (written by `../tools/demo/lazy-list.cjs`). The build moves their bodies into a script that loads once the page is up, leaving a same-name stand-in in the page; a stand-in called earlier loads that script on the spot, so behaviour never depends on timing. Re-run the list after big app changes; the test fails if the first screen ever has to load it early |
| `first-frame.json` | The board's frame (lane bands and headers, title, where the opening camera starts) in English and Chinese, written by `../tools/demo/first-frame.cjs`. The page paints it before the app's code has downloaded, then the app draws the same frame and its cards fade in. Re-run after changing the demo board, lane copy or the opening shot; the test fails if it no longer matches |
| `../tools/demo/record-run.cjs` | Records the real run |
| `../tools/demo/serve.cjs` | Serves `dist/demo` locally with the same headers as the host |
| `../tests/demo-mode.cjs` | The demo's test (builds first) |

## Recording the real run

The current `recording.json` is a real run of the pricing story, recorded 2026-12-09 with Gemini 3.5 Flash through Google's OpenAI-compatible endpoint (`API_BASE=https://generativelanguage.googleapis.com/v1beta/openai`). A placeholder (`real` not `true`) is refused by a release build.

On the Mac mini with the local model running (Qwen 3.5 9B):

```bash
npm install
node tools/demo/record-run.cjs
```

Or with any OpenAI-compatible API:

```bash
API_BASE=https://openrouter.ai/api/v1 API_MODEL=qwen/qwen3.5-9b API_KEY=… node tools/demo/record-run.cjs
```

Behind an HTTPS proxy (a cloud session), the recorder sends the browser through `HTTPS_PROXY` too.

It records English and Chinese, keeps the answers exactly as the model gave them, and writes nothing if the app's watchdog rejects an answer. Commit the new `recording.json`. Change the board's cards and the recording no longer matches (the replay is keyed to the cards the crew read): record again after any change to the demo board.

## Deploying on Cloudflare Pages

The demo is served from the website's own domain at https://sympoai.com/demo/. `.github/workflows/deploy-website.yml` builds the release and `tools/demo/place-in-site.cjs` copies `dist/demo` into the site's publish folder at `demo/`, moving the demo's headers (its CSP included) into the site's `_headers` under `/demo/*`, so they never apply to the rest of the site. It runs on every merge to `main` that touches the site, the app or the demo. The release build fails on purpose if `recording.json` isn't a real run, so nothing half-done goes out.

`.github/workflows/deploy-demo.yml` still checks the release build on app and demo changes, and publishes the old Pages project `sympo-demo` as a redirect only: `sympo-demo.pages.dev/*` → `sympoai.com/demo/*` (301), so links already shared keep working.

The website's Try the demo button points at `/demo/` (`CONFIG.demo` in `website/site.js`), and "Join the waitlist" in the demo goes back to the website (`site` in `config.json`). Pages serves from Cloudflare's network, which is generally reachable from mainland China but not guaranteed; if it is slow there, the same `dist/demo` folder can be served from the VPS behind any static server (copy the `_headers` rules into its config).

## What the build strips, and what it can't

`build.mjs` replaces the bodies of the functions that call models and local services with stubs, empties every string that reads like a crew prompt (`RC_RULES`, `ROLE`, the fork, build and Copilot prompts), removes the local and cloud endpoints, drops the other samples' embedded media, splits the fonts into files (the Chinese one in two slices), splits the app's code so the first screen only downloads what it runs (`lazy-functions.json`), paints the board's real frame before the code arrives (`first-frame.json`), and minifies everything with no comments or source maps. It fails a release if any prompt or endpoint is still in the page.

That keeps the demo to what it needs. It does not make it secret: front-end code in a browser can always be read. The crew's prompts, routing and anything server-side are what's worth protecting, and they are not in the demo.
