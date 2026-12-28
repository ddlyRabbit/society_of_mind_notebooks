# Notebooks website and web app

Live at https://notebooks.societyofmind.co and https://notebooks.societyofmind.co/app. Branch `website` is the preview, `website-live` is live.

## Where things are

Everything is on `main`, together with the apps. Branch `website` is only the preview and `website-live` only what is live: push `main` to them.

| Path | What it is |
|---|---|
| `site-src/pages/*.mjs` | The pages. Edit the words here. |
| `site-src/send.mjs` | The two moving drawings on the home page: Copy PDF into Gmail, Share to WhatsApp. |
| `site-src/build.mjs` | Builds the pages, headers and sitemap into `site/`. Prices (dollars) are at the top. Stops on a long dash. |
| `site-src/releases.json` | Download links and the switches for what each app can do. Read its first line. |
| `site-src/films.json`, `media.json` | When each step lights up beside a film, the credit for the paper, and picture sizes. |
| `site-src/pages/remarkable.mjs`, `android.mjs`, `linux.mjs`, `meeting-notes.mjs` | Pages for people who search for one thing. Linked from the foot of every page. |
| `site-src/dates.json` | The day each page last changed in what it says, for the site map. The build keeps it. Commit it. |
| `site-src/capture/remarkable-cut.py` | Cuts the long reMarkable recording to the fast film. |
| `site-src/tell-search.mjs` | After going live: tells Bing and others which pages changed. Google reads the site map. |
| `site-src/style.css`, `site.js` | Looks and small behaviours. |
| `site-src/app/build.mjs` | Builds the web app from the app's own `web/` folder, with a list of small edits. Stops if the app's code has changed under an edit. |
| `site-src/app/web-record.js` | Recording in the browser: level, keeping every second, sending to Drive, pointing to the apps. |
| `site-src/app/without-ai/` | Empty stand-ins for every AI file, and for the unused Microsoft Drive file. |
| `functions/_middleware.js` | Swaps dollars for rupees when Cloudflare says the visit is from India. **Rupee prices live here.** Asleep while prices are hidden. |
| `site-src/community/` | The community: `page.js` (the page), `schema.js` (the database tables, made by the server on first use), `settings.js` (Google client and **the versions of the terms and the privacy policy**), and its tests. |
| `functions/api/pass.js` | Renews Google's pass for the web app, so nobody taps every hour. On once `GOOGLE_CLIENT_SECRET` is set. |
| `functions/api/link.js` | Import by link in the web app: fetches one PDF for someone who is signed in. |
| `site-src/app/web-player.js` | The playback bar for a whole meeting. |
| `site-src/FOR-THE-APPS.md` | What the installed apps still need: the two boxes, and the playback bar. |
| `functions/api/community/[[path]].js` | The community's server: Google sign-in check, posts, comments, limits, owner tools. |
| `site-src/pages/terms.mjs`, `privacy-policy.mjs`, `legal.mjs`, `site-src/legal.json` | Terms and privacy policy. `legal.json` holds the facts only Abhinav can give. |
| `site/` | The finished site. It is committed, because Cloudflare doesn't build anything. |

## Build, preview, go live, go back

```
git switch main
node site-src/build.mjs
node site-src/app/build.mjs                      # the web app, from this repo's own web/
node site-src/check/serve.cjs                    # look at it on this computer
git add -A && git commit && git push origin main
git push origin main:website                     # preview
git push origin main:website-live                # live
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
| `website-app` | The web app in Chrome, Firefox and Safari's engine, with a stand-in Google: sign-in, staying signed in, renewal, notes, recording. `node site-src/app/check/pass.mjs` tests the renewal server by itself | `website-app-<browser>-<part>` |
| `website-screens` | Films the real apps. Put `[sync]` or `[phone]` in the commit message for those | `website-shots` |
| `website-draw` | Drawing speed | `website-draw-*` |
| `website-community` | The community's server against a local database, its page in Chrome, Firefox and Safari's engine, and Google's real sign-in button | `website-community-<browser>` |

| Push to | Runs | Results on |
|---|---|---|
| `website-live-check` | Reads the public site like a visitor and compares every file. `[preview]` in the commit message reads the preview | `website-live-result` |

**Passed on 26 December**

- **Pages:** no failures at any size, light or dark. Accessibility 100. Speed 90 on How it works and 100 on the others.
- **Web app, all three engines, computer and phone size:** sign-in with a stand-in Google, notes, and recording. Recording covers: one press starts it, a refused microphone, another notebook open, 17 seconds offline, pause, stop, a closed tab (a second or less lost), a second device, and only this site and Google contacted.
- **Between 15-second pieces of a recording:** gaps of about 0.1 seconds or less in Chrome and Firefox. Safari's engine on a Mac usually stays under 0.15, with single gaps of 0.25 and 0.33 seen.
- **Online meetings:** Chrome only. The button doesn't show where a browser can't do it.
- **Web recordings opened in the installed app:** found through Drive and transcribed. The apps' part of this document has the details.

**Not tested:** a real Google account, a real phone, real Safari on an iPhone, Edge (it runs on Chrome's engine), and the rupee price from a real visit in India. The swap itself is tested with Cloudflare's country label set by hand.

## What Abhinav decided for the site

- **Prices:** free forever without cross-platform sync. Sync is free for three months, then ₹49 or $0.99 a month, or ₹750 or $14.99 once for a perpetual licence. People in India see rupees, everyone else dollars, never both.
- **Payments come later.** The page says so, and there is no buy button. Don't add one that can't work.
- **Web app:** sign-in is required, Google only. No AI in any browser. It records, saves to the person's Drive, and points to the apps for transcripts, summaries and handwriting.
- **Google is the only sign-in** on every platform. Meeting audio syncs by default.
- **The page says plainly** what leaves the device, and that a device which can't summarise can use a computer, or copy and paste into ChatGPT or Claude.
- **Quick, for power users.** Record starts at one press with no consent card, and responsibility for permission goes in the terms. No tour, no first-run questions, no cards where there's an undo. Short text everywhere. Keep it that way.
- **No Qwen, and Gemma 4 for handwriting too.** The models table already says so and marks handwriting as coming with Ubuntu 1.0.2. The app has to follow.
- They find blue uncomfortable, so the site is warm paper and plum.
- Nothing invented: no reviews, user numbers or benchmarks. Sample notes only, never their own.

## When an app comes out

**A new version of an app that is already out needs nothing here.** The site links to addresses that always give the newest release:

`https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/notebooks-downloads/` and then `Notebooks.apk`, `Notebooks-ubuntu-amd64.deb`, `Notebooks-mac-apple-silicon.dmg` or one of the four reMarkable installers.

- **How they are filled:** each app's release starts the workflow "Newest downloads". It takes the newest public release of every app, compares the checksums and copies the files there (`scripts/newest-downloads.py`). It never goes back to an older version. Start it by hand from `main` if a copy is missing.
- **Version, size and checksum on the page** come from `versions.json` beside the files, through `/api/versions`. Without an answer the page leaves them out. A new version shows within about ten minutes.
- **The releases with versions stay.** Installed apps read their updates there, and from `notebooks-apt` and `remarkable-channel`, never from these copies.

| When | Change in `releases.json`, then build both and push |
|---|---|
| iPhone and iPad come out | `state` to `out` and the address |
| Apple has approved the account and the Mac app is signed | `mac.signed` to `true`: the steps with Open Anyway leave the download page |
| What an app can do changes | `facts` |

## The signed source for Ubuntu

`apt` on people's computers asks `/apt/` on this site, and `_redirects` sends it to GitHub: the packages on their own releases, and the signed list on the release `notebooks-apt`.

- **After an Ubuntu release** the workflow "Ubuntu source" starts by itself, signs a list of the three newest public versions, and installs from the live address. It can be started by hand at any time, from `main`.
- **The key:** secret `UBUNTU_SIGNING_KEY` in the environment `notebooks-ubuntu-release`, which only `main` can use. Its public half is `scripts/notebooks-ubuntu.asc`. Abhinav has the only backup. With another key, everyone would have to add the source again, so the workflow refuses one.
- **What it doesn't cover:** a `.deb` opened by hand. Ubuntu checks signatures on sources, not on single files.
- **Test:** `sudo bash tests/ubuntu-source.sh` on a computer without Notebooks. It makes its own key.
- To take the steps off the page, set `ubuntu.source` in `releases.json` to `false`. Leave the `/apt/` lines: computers that have the source use them.

## Still open

1. **The app doesn't match the price yet.** Its code turns a notebook read-only once the paid time ends. The site promises that everything keeps working without sync. Change the app before payments are switched on.
2. **After a change in `web/`, build the web app again** and put it live. If `app/build.mjs` stops with "look at this edit again", the app already has that change, or moved it.
3. **Screenshots show Ubuntu 1.0.1.** The logo and the library text change in 1.0.2. Push `website-screens` with `RELEASE` set to the new version, then run `site-src/capture/films.py` for the films (`meeting-cut.sh` first for the meeting) and `site-src/media.py` for the pictures. `media.py` clears the old pictures first, so give it a full set.
4. **Staying signed in.** The web app stays signed in until someone logs out (`site-src/app/gate.js`). Google's pass, kept in `localStorage` as `som-web-account`, lasts an hour.
   - **With the secret:** in Cloudflare, Pages, `som-notebooks`, Settings, Variables and Secrets, Production: `GOOGLE_CLIENT_SECRET`, the secret of the web client in `site-src/app/settings.json`. `functions/api/pass.js` then renews the pass. The key for that sits sealed in a cookie in the person's browser, not with us. A new secret makes everyone sign in once more. `/api/pass` answers `{"on":true}` when Google accepts it.
   - **Without it,** or when Google says no: the app still opens and works from the copies in the browser, and a bar asks for one tap to sync.
   - Google's consent screen must be "In production". In "Testing" the key ends after 7 days.
   - Logging out doesn't revoke at Google, because that would also cut off the installed apps in the same project.
5. **A phone's browser stops recording when the screen locks.** The page keeps the screen on and says so. Only an installed app can do better.

## Things that will catch you out

- Films and pictures carry a mark from their own bytes in the pages, because browsers and Cloudflare keep them for a day. Run `build.mjs` after changing one.
- One block per address in `_headers`: Cloudflare keeps only the last one. Cloudflare adds its own visitor counter to pages unless told not to. The site promises no tracking, so the pages carry `no-transform`, which stops it. Keep that header, or switch Web Analytics off for this address in Cloudflare.
- `site/_routes.json` lists the addresses the server code runs on: `/`, `/pricing` and `/terms` for prices, `/api/*` for the community and import by link. A price on any other page would stay in dollars.
- **Prices are hidden since 28 December 2026.** `"prices": false` in `releases.json` leaves out the pricing page and every price, and `/pricing` leads home. `true` brings all of it back as it was. While they are hidden no page runs on our server, only `/api/*` does. The terms and the privacy policy lost their price parts that day. Nobody was asked to agree again, because nothing was taken from anyone.
- The web app's security header allows only this site and Google. A new outside address needs a line in `site-src/build.mjs`.
- The recorder writes AAC where the browser can, then WebM. Plain MP4 comes last on purpose: some browsers put Opus inside it, which fewer players open.
- Web recordings carry no `processing` field. An installed app takes them up by itself once the notebook is open there and every piece has arrived.
- `website-live` must keep `site/`, `functions/` and everything `build.mjs` writes. Move the whole commit, never single files.

## Terms, privacy policy and community

**The two boxes**

- One for the terms, one for the privacy policy, both empty, once per Google account and version. Change `TERMS` or `PRIVACY` in `site-src/community/settings.js` when that text changes, and everyone is asked for that one again. Change `from` in `legal.json` with it.
- **Web app:** each yes is a small file in the person's own Drive, `accepted/terms-<version>.json` and `accepted/privacy-<version>.json`, and in that browser. `/app/#withdraw` takes them back.
- **Community:** in the database, table `accepted`.

**The community**

- Anyone reads. Google sign-in to write, checked on the server. A public name, never an email address.
- People edit and delete their own. `Delete my account` takes everything off the site at once. The owner also gets Hide, Lock and Block author.
- **Kept for 180 days, out of sight** (table `kept`): the record of a closed account, and posts or comments the owner removed. The IT Rules 2021, rule 3(1)(g) and (h), ask for that. It is erased by itself on the next visit after the time is up.
- Limits per person: 5 posts an hour, 15 comments in 10 minutes. They're at the top of the server file.
- There is no email when someone posts. Look at the page. **The law gives short times for complaints:** confirm within 24 hours, settle within 7 days, 36 hours for most unlawful content, 2 hours for intimate pictures or impersonation.
- **Cloudflare:** D1 database bound as `DB`, and `OWNER_EMAIL`, in Pages, `som-notebooks`, Settings, for Production, and again for Preview. Bindings take effect on the next deployment. Never put that address in the repo, which is public.
- Switches: `terms` and `community` under `facts` in `releases.json`. `false` removes the pages, the links and the boxes. `"preview"` shows them everywhere except in a build made with `--live`.

**Import by link**

- PDFs only, 100 MB, public https addresses only, checked again after each redirect. Signed-in people only, 20 links in 10 minutes and 150 a day. Nothing is stored or logged, apart from a scrambled count for up to a day.
- An ordinary web page can't be saved this way. The page says that the installed app can.

**Before these dates**

- **Before payments open:** a full postal address in `legal.json`, and how to pay, cancel and get a refund in the terms.
- **By 14 May 2027,** when the main part of the DPDP Act starts: the notice in the languages of the Constitution's Eighth Schedule, and a decision on the one-year record that rule 8(3) of the DPDP Rules asks for.
- **When Android comes out:** the Society of Mind account in the privacy policy.

## The reMarkable film

`site/film/film-remarkable.*` and its still are cut from an animation the owner made, not captured. `media.py` clears both folders, so keep a copy before running it.
