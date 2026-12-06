#!/usr/bin/env bash
# One command to publish sympoai.com (site + demo at /demo/) from your own computer to the Cloudflare Pages
# project `sympoai`, for when GitHub Actions can't run. Builds exactly like deploy-website.yml (pages-build.sh),
# then uploads with Wrangler; Functions come from website/functions, the KV binding stays on the project.
#   tools/website/deploy.sh            first time, Wrangler opens the browser once to sign in to Cloudflare
# Ships the checked-out commit, so check out an up-to-date main first (it warns if HEAD isn't origin/main).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-d8cb67a08c3ed7d61518210e061b2d86}"
git fetch -q origin main 2>/dev/null || true
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main 2>/dev/null || echo none)" ]; then
  echo "[deploy] note: HEAD $(git rev-parse --short HEAD) is not origin/main; shipping HEAD anyway"
fi
[ -z "$(git status --porcelain -- website demo tools Vellum-Lumen.html)" ] || echo "[deploy] note: uncommitted changes in shipped files will go out too"
bash tools/website/pages-build.sh
SHA="$(git rev-parse HEAD)"
cd website
npx --yes wrangler@4 pages deploy _site --project-name sympoai --branch main --commit-hash "$SHA" --commit-message "${SHA:0:7} (local deploy)" --commit-dirty=true
echo "[deploy] done: https://sympoai.com"
