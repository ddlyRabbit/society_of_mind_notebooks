# Notebooks website and web app

Live at https://notebooks.societyofmind.co and https://notebooks.societyofmind.co/app. Branch `website` is the preview, `website-live` is live.

## Where things are

Everything is in the app repo, on branch `website`. It isn't merged into `main`.

| Path | What it is |
|---|---|
| `site-src/pages/*.mjs` | The nine pages. Edit the words here. |
| `site-src/build.mjs` | Builds the pages, headers and sitemap into `site/`. Prices (dollars) are at the top. Stops on a long dash. |
| `site-src/releases.json` | Download links and the switches for what each app can do. Read its first line. |
| `site-src/films.json`, `media.json` | When each step lights up beside a film, the credit for the paper, and picture sizes. |
| `site-src/style.css`, `site.js` | Looks and small behaviours. |
| `site-src/app/build.mjs` | Builds the web app from the app's own `web/` folder, with a list of small edits. Stops if the app's code has changed under an edit. |
| `site-src/app/web-record.js` | Recording in the browser: level, keeping every second, sending to Drive, pointing to the apps. |
| `site-src/app/without-ai/` | Empty stand-ins for every AI file, and for the unused Microsoft Drive file. |
| `functions/_middleware.js` | Swaps dollars for rupees when Cloudflare says the visit is from India. **Rupee prices live here.** |
| `site-src/community/` | The community: `page.js` (the page), `schema.js` (the database tables, made by the server on first use), `settings.js` (Google client and **the version of the terms**), and its tests. |
| `functions/api/community/[[path]].js` | The community's server: Google sign-in check, posts, comments, limits, owner tools. |
| `site-src/pages/terms.mjs`, `privacy.mjs`, `site-src/legal.json` | Terms and privacy policy. `legal.json` holds the facts only Abhinav can give. The build stops if `ready` is true with one missing. |
| `site/` | The finished site. It is committed, because Cloudflare doesn't build anything. |

## Build, preview, go live, go back

```
git switch website
git worktree add ../app-src <app commit>        # the web app was built from cfdb7d3
node site-src/build.mjs
node site-src/app/build.mjs ../app-src
node site-src/check/serve.cjs                    # look at it on this computer
git add -A && git commit && git push origin website          # preview
git push origin website:website-live                          # live
```

- Always run both builds, pages first. Node 22, no packages.
- The host is Cloudflare Pages, project `som-notebooks`: output folder `site`, no build command, live branch `website-live`. A push is up in about a minute, and the commit shows a "Cloudflare Pages" check.
- **To go back:** in Cloudflare, Pages, `som-notebooks`, Deployments, pick the last good one and choose Rollback. Or push the last good commit to `website-live`. The old "coming soon" page is commit `655f9ce`.
- Push to `website` first and look at the preview. Google sign-in works only on the real address, because only that address is on the Google client's list.

## Tests

Each runs on GitHub when its branch is pushed, and saves what it saw on other branches.

| Push to | Runs | Results on |
|---|---|---|
| `website-check` (and `website`) | Every page at three sizes, light and dark, contrast, links, keyboard, both currencies, speed | `website-check-light`, `-dark`, `-check`, `-speed` |
| `website-app` | The web app in Chrome, Firefox and Safari's engine, with a stand-in Google: sign-in, notes, recording | `website-app-<browser>-web` and `-record` |
| `website-screens` | Films the real apps. Put `[sync]` or `[phone]` in the commit message for those | `website-shots` |
| `website-draw` | Drawing speed | `website-draw-*` |
| `website-community` | The community's server against a local database, its page in Chrome, Firefox and Safari's engine, and Google's real sign-in button | `website-community-<browser>` |

| Push to | Runs | Results on |
|---|---|---|
| `website-live-check` | Reads the public site like a visitor and compares every file. `[preview]` in the commit message reads the preview | `website-live-result` |

**Passed on 26 December**

- **Pages:** no failures at any size, light or dark. Accessibility 100. Speed 91 on the home page and 99 to 100 on the others.
- **Web app, all three engines, computer and phone size:** sign-in with a stand-in Google, notes, and recording. Recording covers: one press starts it, a refused microphone, another notebook open, 17 seconds offline, pause, stop, a closed tab (a second or less lost), a second device, and only this site and Google contacted.
- **Between 15-second pieces of a recording:** gaps of about 0.1 seconds or less in Chrome and Firefox. Safari's engine on a Mac had up to 0.17.
- **Online meetings:** Chrome only. The button doesn't show where a browser can't do it.
- **Web recordings opened in the installed app:** found through Drive and transcribed. The apps' part of this document has the details.

**Not tested:** a real Google account, a real phone, real Safari on an iPhone, Edge (it runs on Chrome's engine), and the rupee price from a real visit in India. The swap itself is tested with Cloudflare's country label set by hand.

## When an app comes out

Change `site-src/releases.json`, build both, push. Nothing else is needed: the pages and the web app's own pointers follow it.

| When | Change |
|---|---|
| Ubuntu 1.0.2 | `ubuntu` version, file, url, sha256, size. Facts: `drive.ubuntu`, `aiSwitch`, `ubuntuGemmaHandwriting` to `true` |
| Android 1.0.0 | `android` the same way, `state` to `out`. Facts: `drive.android`; `androidMeetings` and `androidTested` only after the phone run passes |
| iPhone and iPad | `ios` the same way |
| Mac | Add a `mac` block like the others and look at `download.mjs`, whose Mac card says "coming soon" |

Download each file signed out and compare its checksum before you link it.

## Still open

1. **The app doesn't match the price yet.** Its code turns a notebook read-only once the paid time ends. The site promises that everything keeps working without sync. Change the app before payments are switched on.
2. **Rebuild the web app from `main`** once the app branches are merged. If `app/build.mjs` stops with "look at this edit again", the app already has that change, or moved it.
3. **Screenshots show Ubuntu 1.0.1.** The logo and the library text change in 1.0.2. Push `website-screens` with `RELEASE` set to the new version, then run `site-src/capture/films.py` for the films (`meeting-cut.sh` first for the meeting) and `site-src/media.py` for the pictures. `media.py` clears the old pictures first, so give it a full set.
4. **Signing in again after a reload takes one tap.** Google's browser sign-in lasts about an hour and isn't stored. Doing better needs a small server.
5. **A phone's browser stops recording when the screen locks.** The page keeps the screen on and says so. Only an installed app can do better.

## Things that will catch you out

- Cloudflare adds its own visitor counter to pages unless told not to. The site promises no tracking, so the pages carry `no-transform`, which stops it. Keep that header, or switch Web Analytics off for this address in Cloudflare.
- `site/_routes.json` lists the addresses the server code runs on: `/`, `/pricing` and `/terms` for prices, `/api/*` for the community. A price on any other page would stay in dollars.
- The web app's security header allows only this site and Google. A new outside address needs a line in `site-src/build.mjs`.
- The recorder writes AAC where the browser can, then WebM. Plain MP4 comes last on purpose: some browsers put Opus inside it, which fewer players open.
- Web recordings carry no `processing` field. An installed app takes them up by itself once the notebook is open there and every piece has arrived.
- `website-live` must keep `site/`, `functions/` and everything `build.mjs` writes. Move the whole commit, never single files.

## Terms and community: on the preview, not live

Terms, privacy policy and community. On the preview since 26 December 2026, **not live**. They go live when Abhinav has read the terms and said yes.

**Before going live**

1. Fill every gap in `site-src/legal.json`, set `ready` to `true`, and set `TERMS` in `site-src/community/settings.js` to that day's date.
2. In Cloudflare, make a D1 database called `som-community`. No tables to add, the site makes them.
3. In Pages, `som-notebooks`, Settings, for Production and again for Preview: Bindings, Add, D1 database, variable name `DB`, pick `som-community`. Then Variables and Secrets, Add, `OWNER_EMAIL`, the Google address Abhinav signs in with. Never put that address in the repo, which is public.
4. Build both, push to `website`, then to `website-live`. Bindings only take effect on a new deployment.
5. To try signing in on the preview too, add its address as a JavaScript origin on the Google web client.

**How the tick works**

- One tick accepts the terms and the privacy policy, once per Google account. Change `TERMS` and everyone is asked again.
- **Community:** the version and time are stored in the database with the account.
- **Web app:** they are stored in the person's own Drive, as `accepted/terms-<version>.json` in the app's private folder, and in that browser. We hold no copy, because no server of ours sees web app accounts.
- **Installed apps don't ask yet.** They should ask the same way at the first sign-in and use the same file, so one tick covers every device.

**The community**

- Anyone reads. Google sign-in to write, checked on the server. A public name, never an email address. The database holds a scrambled account number, the name, the terms version and time, posts and comments.
- People edit and delete their own. `Delete my account` removes everything at once. The owner also gets Hide, Lock and Block author. A blocked author can still delete their account.
- Limits per person: 5 posts an hour, 15 comments in 10 minutes. They're at the top of the server file.
- There is no email when someone posts. Look at the page.
- Switches: `terms` and `community` under `facts` in `releases.json`. Off removes the pages, the links and the tick.
