# Sympo sync server

Keeps one person's boards the same on every device they pair: a Cloudflare Worker in front of one Durable Object
(SQLite storage) that holds the boards, their past versions, their pictures and the paired devices. Free plan is
enough (5 GB of Durable Object storage, 100,000 requests a day).

## How it stays safe

- **Local first.** Every device saves to its own storage first, exactly as before, and works offline. Sync carries
  saves to the server a moment later and brings back what other devices saved.
- **The server never merges and never edits a board.** It takes a new version only from a device that has seen the
  version it replaces (or built on it). Otherwise it answers 409, and the device merges on its side, three-way, from
  the base both sides started from: a card changed on one side keeps that change; a card changed on both keeps both
  where they touch different things; where they touch the same words, the newer edit shows and the other goes into
  that card's history. An edit beats a delete. Nothing is overwritten unseen.
- **Every version is kept** (the newest 50 per board). A deleted board is marked, not erased.
- **Each device has its own token**; the server stores only its SHA-256. Pair with the setup code (a Worker secret)
  or a one-time code from a paired device (10 minutes, one use). Ten wrong codes in ten minutes lock pairing for ten
  minutes. Any device can remove another.
- Pictures and files sync once each (write-once, up to 50 MB a file). The samples don't sync; each device has its own.

## Deploy (once)

```bash
npx wrangler login                                  # once, in a browser
SYNC_DOMAIN=sync.sympoai.com tools/sync/deploy.sh   # from the repo root
```

The script deploys, makes a setup code, saves it to `~/.sympo-sync` (only you can read it) and copies it to the
clipboard on a Mac. It never prints the code. `SYNC_DOMAIN` adds your own sub-domain: use it, because
`*.workers.dev` addresses generally don't load in mainland China. Leave it out to use the workers.dev address only.
`NEW_CODE=1` replaces the setup code; devices already paired stay paired.

## Pair a device

In Sympo: **Settings › Sync across devices**. Enter the server and the setup code on the first device. On the next
ones, either the setup code again, or **Add a device** on a paired one for a one-time code. On iPhone and iPad, pair
inside the home-screen app itself: Safari and a home-screen app keep separate storage.

## API (v1)

All requests but `POST /v1/pair` need `Authorization: Bearer <device token>`.

| | |
|---|---|
| `POST /v1/pair` `{code, name}` | → `{token, device}` |
| `POST /v1/pair/new` | → `{code, expires}` one-time code |
| `GET /v1/devices`, `DELETE /v1/devices/:id` | list, remove |
| `GET /v1/heads?since=<seq>` | boards changed since `seq` → `{seq, heads:[{id, rev, updated, title, deleted, seq}]}` |
| `GET /v1/boards/:id` | current version (gzip), headers `x-rev`, `x-deleted` |
| `PUT /v1/boards/:id` | body = board JSON (gzip with `x-body: gzip`); headers `x-rev`, `x-base`, `x-revs`, `x-title`, `x-updated` → 200 `{rev, seq}` or 409 `{rev, deleted}` |
| `DELETE /v1/boards/:id?base=<rev>` | 200, or 409 when it changed since `base` |
| `GET /v1/boards/:id/versions`, `GET /v1/boards/:id/versions/:rev` | kept versions |
| `PUT /v1/media/:key`, `GET /v1/media/:key`, `POST /v1/media/has {keys}` | pictures and files |
| `GET /v1/live` (WebSocket, protocols `sympo.v1`, `t.<token>`) | says `{t:"seq", seq}` when anything changes |

## Test

`node tests/sync.cjs` runs the server locally with Wrangler and two browser profiles as two devices.
