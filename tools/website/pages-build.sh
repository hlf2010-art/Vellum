#!/usr/bin/env bash
# Cloudflare Pages Git build for sympoai.com (the site plus the in-browser demo at /demo/).
# Pages project settings: Root directory = website, Build command = bash ../tools/website/pages-build.sh,
# Build output directory = _site, env NODE_VERSION = 22. Functions are picked up from website/functions.
# Same steps as .github/workflows/deploy-website.yml, so the two can't drift: minify, build the demo (release),
# copy only what visitors should see (lab/, functions/ and the README stay in the repo), then place the demo.
set -euo pipefail
SITE="$(cd "$(dirname "$0")/../../website" && pwd)"
ROOT="$(dirname "$SITE")"
OUT="$SITE/_site"
cd "$ROOT"
npm ci --ignore-scripts
node tools/demo/build.mjs --release
rm -rf "$OUT"; mkdir -p "$OUT"
(cd "$SITE" && tar --exclude=./lab --exclude=./functions --exclude=./README.md --exclude=./_site -cf - . | tar -xf - -C "$OUT")
node tools/website/minify.mjs "$OUT"
node tools/demo/place-in-site.cjs "$OUT"
echo "[pages] built $(find "$OUT" -type f | wc -l) files into website/_site"
