#!/usr/bin/env bash
# Deploys the Sympo sync server (sync/worker) to your Cloudflare account with Wrangler, and makes its setup code.
#
#   tools/sync/deploy.sh                          # workers.dev address only
#   SYNC_DOMAIN=sync.sympoai.com tools/sync/deploy.sh   # plus your own sub-domain (needed in mainland China)
#   NEW_CODE=1 tools/sync/deploy.sh               # replace the setup code (paired devices stay paired)
#
# Needs: Node 18+, and Wrangler signed in to the account (npx wrangler login, once).
# The setup code never goes into the repository or this script's output: it is saved to ~/.sympo-sync (readable only
# by you) and, on a Mac, copied to the clipboard. Free plan is enough: Durable Objects with SQLite storage.
set -euo pipefail
cd "$(dirname "$0")/../../sync/worker"
CODE_FILE="$HOME/.sympo-sync"
[ -d node_modules/wrangler ] || npm ci --no-audit --no-fund
W=./node_modules/.bin/wrangler
export WRANGLER_SEND_METRICS=false

echo "› Deploying sympo-sync…"
if [ -n "${SYNC_DOMAIN:-}" ]; then
  OUT=$($W deploy --domain "$SYNC_DOMAIN" 2>&1) || { echo "$OUT"; echo "✗ Deploy with $SYNC_DOMAIN failed (is that domain's zone in this Cloudflare account?). Trying without it…"; OUT=$($W deploy 2>&1); }
else
  OUT=$($W deploy 2>&1)
fi
echo "$OUT" | grep -v -i "token\|secret" | tail -n 12
URL=$(echo "$OUT" | grep -Eo 'https://[a-zA-Z0-9.-]+\.workers\.dev' | head -n1 || true)

HAVE=$($W secret list 2>/dev/null | grep -c '"SETUP_CODE"' || true)
if [ "$HAVE" = "0" ] || [ -n "${NEW_CODE:-}" ]; then
  ABC=0123456789ABCDEFGHJKMNPQRSTVWXYZ
  RAW=$(node -e 'const a=process.argv[1],r=require("crypto").randomBytes(20);let s="";for(const b of r)s+=a[b&31];console.log(s.match(/.{5}/g).join("-"))' "$ABC")
  printf '%s' "$RAW" | $W secret put SETUP_CODE >/dev/null
  umask 077; { echo "server: ${SYNC_DOMAIN:+https://$SYNC_DOMAIN}${SYNC_DOMAIN:+ }${URL}"; echo "setup code: $RAW"; } > "$CODE_FILE"
  command -v pbcopy >/dev/null && printf '%s' "$RAW" | pbcopy && COPIED=" (also on the clipboard)"
  echo "✓ New setup code saved to $CODE_FILE${COPIED:-}"
else
  echo "✓ Setup code unchanged (it is in $CODE_FILE). NEW_CODE=1 makes a new one."
fi

echo
echo "Server: ${SYNC_DOMAIN:+https://$SYNC_DOMAIN  ·  }${URL:-see the deploy output above}"
CHECK=${SYNC_DOMAIN:+https://$SYNC_DOMAIN}; CHECK=${CHECK:-$URL}
if [ -n "$CHECK" ]; then
  for i in 1 2 3 4 5 6; do
    if curl -fsS "$CHECK/" 2>/dev/null | grep -q sympo-sync; then echo "✓ $CHECK answers"; break; fi
    sleep 5; [ "$i" = 6 ] && echo "… $CHECK doesn't answer yet (a new domain can take a few minutes)."
  done
fi
echo "Next: in Sympo, Settings › Sync across devices: enter the server and the setup code."
