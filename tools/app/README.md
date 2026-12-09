# Sympo on iPhone and iPad (home-screen web app)

Not on the App Store and not public. The app is `Vellum-Lumen.html`, served from its own Cloudflare Pages project behind Cloudflare Access, so only the email addresses you allow can open it. On the phone you add it to the home screen, and it opens full screen like an app, offline too.

## What ships

`node tools/app/build.mjs` writes `tools/app/_site/`:

- `index.html`: `Vellum-Lumen.html` unchanged, plus four lines at the end of `<head>` (manifest, touch icon, home-screen title, worker). The Mac app and the website demo keep using the plain file.
- `manifest.webmanifest`: named from `APP_NAME` in `Vellum-Lumen.html`, so a rename changes the phone too.
- `sw.js`: keeps the page on the device. Each launch tries the network for up to 4 seconds (a 304 when nothing changed), then opens the kept copy. When your Access session has expired, the sign-in page shows instead of an old copy.
- `icons/`: rendered by `render-icons.cjs` from `studio/macos-app/brand/sympo-icon.svg` (full-bleed square, iOS rounds the corners). Run it again and commit if the icon changes.

`functions/_middleware.js` is a second lock behind Access. It fails closed: 503 until settings are baked in, 404 on any address but yours (so `sympo-app.pages.dev` shows nothing), and 403 without a valid Access token (checked against your team's keys, the application's AUD tag and the expiry). Tested in `tests/home-screen-app.cjs`.

## One-time setup (Cloudflare dashboard)

1. **Zero Trust**: open dash.cloudflare.com, then Zero Trust. The first time it asks for a team name (this becomes `yourteam.cloudflareaccess.com`) and a plan: pick Free (up to 50 users; Cloudflare may ask for a card even on Free).
2. **Access application**: Access, then Applications, then Add an application, then Self-hosted.
   - Name `Sympo`, session duration `1 month`.
   - Public hostname: subdomain `app`, domain `sympoai.com`.
   - Policy: action Allow, include Emails, your email address.
   - Login method: One-time PIN (on by default).
   - Save. Then open the app's Overview and copy the **Application Audience (AUD) Tag**.
3. **Settings file** on the Mac: run `tools/app/deploy.sh` once. It writes `~/.config/sympo/app-access.env` and stops. Fill in `ACCESS_TEAM_DOMAIN` (e.g. `yourteam.cloudflareaccess.com`) and `ACCESS_AUD`. This file stays on the Mac and never goes into git.
4. **Deploy**: run `tools/app/deploy.sh` again. The first run creates the Pages project `sympo-app`.
5. **Custom domain**: Workers & Pages, then `sympo-app`, then Custom domains, then add `app.sympoai.com`. Cloudflare adds the DNS record itself because the domain is already on Cloudflare.
6. Run `tools/app/deploy.sh` once more, or just check that it printed `ok` for both locks.

## On the iPhone or iPad

1. Open `https://app.sympoai.com` in **Safari**, enter your email, then the code from the email.
2. Share, then **Add to Home Screen**, then Add.
3. Open it from the home screen. Sign in once more if it asks: the home-screen app keeps its own cookies and storage, separate from Safari.

## Good to know

- **Boards live on each device.** A board made on the iPhone is not on the Mac or the iPad, and a board made in a Safari tab is not in the home-screen app. Removing the home-screen icon deletes that app's boards. Export a board you care about (board menu) until sync exists. Auto backup runs only in the Mac app, so on the phone the board is never sent anywhere.
- **Sync** (separate work): pair from inside the home-screen app, not from Safari, since they keep separate storage. Set `SYMPO_SYNC_SERVER` in the settings file to have the app's Sync sheet prefill the server.
- **AI**: connect a cloud key (OpenRouter, OpenAI or Gemini) in Settings on each device. The local model on the Mac (`127.0.0.1:59631`) can't be reached from the phone.
- **Mac-only features** (backups to `~/Vellum Backups`, Notion import, the local voice service, tables from a web address, the image service) need the Mac app's own server. On the phone they say so instead of failing quietly.
- **Updates**: run `tools/app/deploy.sh` from an up-to-date main. The next launch on the phone picks it up.
