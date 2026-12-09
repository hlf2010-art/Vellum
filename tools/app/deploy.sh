#!/usr/bin/env bash
# Publish the Sympo home-screen web app to its own Cloudflare Pages project (default `sympo-app`), from your computer.
# The app answers only on APP_HOST behind Cloudflare Access; functions/_middleware.js refuses everything else.
#   tools/app/deploy.sh      first run writes ~/.config/sympo/app-access.env for you to fill in, then stops
# Ships the checked-out commit (it warns if HEAD isn't origin/main). Boards are not uploaded: they stay on each device.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PROJECT="${SYMPO_APP_PROJECT:-sympo-app}"
CONF="${SYMPO_APP_ENV:-$HOME/.config/sympo/app-access.env}"
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-d8cb67a08c3ed7d61518210e061b2d86}"

if [ ! -f "$CONF" ]; then
  mkdir -p "$(dirname "$CONF")"
  cat > "$CONF" <<'TPL'
# Sympo web app: Cloudflare Access settings (kept on this computer only, never committed).
# Zero Trust > Settings > Team name and domain, e.g. yourteam.cloudflareaccess.com
ACCESS_TEAM_DOMAIN=""
# Zero Trust > Access > Applications > your app > Overview > Application Audience (AUD) Tag
ACCESS_AUD=""
# The one address the app answers on (the Access application's domain)
APP_HOST="app.sympoai.com"
# Optional: sync server the app's Settings sheet prefills, e.g. https://sync.sympoai.com (leave empty for none)
SYMPO_SYNC_SERVER=""
TPL
  echo "[app] wrote $CONF. Fill in ACCESS_TEAM_DOMAIN and ACCESS_AUD, then run this again."
  exit 1
fi
# shellcheck disable=SC1090
source "$CONF"
for v in ACCESS_TEAM_DOMAIN ACCESS_AUD APP_HOST; do
  [ -n "${!v:-}" ] || { echo "[app] $v is empty in $CONF"; exit 1; }
done

cd "$ROOT"
git fetch -q origin main 2>/dev/null || true
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main 2>/dev/null || echo none)" ]; then
  echo "[app] note: HEAD $(git rev-parse --short HEAD) is not origin/main; shipping HEAD anyway"
fi
ACCESS_TEAM_DOMAIN="$ACCESS_TEAM_DOMAIN" ACCESS_AUD="$ACCESS_AUD" APP_HOST="$APP_HOST" node -e '
  const v = { teamDomain: process.env.ACCESS_TEAM_DOMAIN, aud: process.env.ACCESS_AUD, host: process.env.APP_HOST };
  require("fs").writeFileSync(process.argv[1], "// Written by deploy.sh from your Access settings. Not in git.\nexport const ACCESS = " + JSON.stringify(v) + ";\n");
' "$HERE/access.config.js"
SYMPO_SYNC_SERVER="${SYMPO_SYNC_SERVER:-}" node "$HERE/build.mjs"

cd "$HERE"
if ! npx --yes wrangler@4 pages project list 2>/dev/null | grep -qw "$PROJECT"; then
  npx --yes wrangler@4 pages project create "$PROJECT" --production-branch main
fi
SHA="$(git rev-parse HEAD)"
npx --yes wrangler@4 pages deploy _site --project-name "$PROJECT" --branch main --commit-hash "$SHA" --commit-message "${SHA:0:7} (app, local deploy)" --commit-dirty=true

# Both locks, checked from outside: the default address must show nothing, the real one must ask you to sign in.
sleep 5
pd="$(curl -s -o /dev/null -w '%{http_code}' "https://$PROJECT.pages.dev/" || echo 000)"
read -r code loc < <(curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "https://$APP_HOST/" || echo "000 -")
[ "$pd" = 404 ] && echo "[app] ok: https://$PROJECT.pages.dev shows nothing (404)" || echo "[app] CHECK: https://$PROJECT.pages.dev answered $pd (expected 404; a new project can take a minute)"
case "$code $loc" in
  30[23]\ *cloudflareaccess.com*) echo "[app] ok: https://$APP_HOST asks for sign-in" ;;
  *) echo "[app] CHECK: https://$APP_HOST answered $code ${loc:-} (expected a redirect to cloudflareaccess.com; is the custom domain added and the Access app saved?)" ;;
esac
echo "[app] done: https://$APP_HOST"
