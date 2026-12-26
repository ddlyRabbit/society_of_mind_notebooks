# For whoever builds the installed apps

Two things the website and the web app already do and the installed apps don't yet: the two boxes at sign-in, and a playback bar that works. Written on 26 December 2026.

## 1. The terms and the privacy policy

**What Abhinav asked for:** agreement to each text, in every app. Two separate boxes, both empty, once per account and version.

| | |
|---|---|
| Terms | https://notebooks.societyofmind.co/terms |
| Privacy policy | https://notebooks.societyofmind.co/privacy-policy |
| Versions | `TERMS` and `PRIVACY` in `site-src/community/settings.js`, both `2026-12-27` |
| Working code | `agree()` and `withdraw()` in `site-src/app/gate.js`, the boxes in `site-src/app/door.html` |

**When someone connects Google Drive in an app**

1. After Google's sign-in, list `accepted/` in the app's private Drive folder (`listPrivate('google','accepted/')`).
2. Look for `accepted/terms-<TERMS>.json` and `accepted/privacy-<PRIVACY>.json`. Skip the box for each one that is there. This is how one yes counts on every device.
3. Show the boxes that are left, never ticked beforehand, each with its link:
   - I’m 18 or over and agree to the [terms]
   - I agree to the [privacy policy]
4. When all are ticked, go on. No extra button.
5. Save each yes with `uploadPrivate`: `{"document":"terms","version":"2026-12-27","accepted":"<ISO time>"}`, and `"privacy"` the same way. Remember it on the device too, per account.
6. If a version changes later, only that box comes back.

**People who never sign in.** Notebooks works without an account, and there is no Drive to keep the yes in. Show the same two boxes once at the first start and save version and date on the device. If they connect Drive later, upload the same files.

**Withdrawing has to be as easy as agreeing.** Put "Withdraw consent" beside sign-out: delete the two files, forget the local copy, disconnect. Don't delete notes. `withdraw()` shows the order.

**If an app starts to handle new personal data,** change `site-src/pages/privacy-policy.mjs` first, raise `PRIVACY`, and build both. The policy's lines about Android (version check, the scanner) appear by themselves when `facts.android` is on in `releases.json`. The Society of Mind account window on phones isn't in the policy yet: add it before Android comes out with it.

## 2. The playback bar that stays at 100%

**Cause.** In `web/src/meeting-section.js`, `play()` hands each recorded piece to a plain `<audio controls>`. The pieces a browser writes (WebM on Ubuntu) hold no length, so the duration reads as infinite and the browser's own bar sits at the end. It also starts again with every piece, because each piece is a file of its own.

**Fix, as in the web app.** One bar for the whole meeting, made from the lengths that are already stored. Each piece is decoded to plain sound first, so it can start anywhere.

1. Copy `site-src/app/web-player.js` to `web/src/meeting-player.js`. It needs only `pcmWav` from `./audio.js`.
2. In `web/src/meeting-section.js`, add `import {createPlayer} from './meeting-player.js';`, then make the first three replacements listed under `'src/meeting-section.js'` in `site-src/app/build.mjs`. They are exact text.
3. Copy the last line of `site-src/app/gate.css` (`.meeting-player`, `.meeting-recording.playing`, `.meeting-play`) into `web/src/meeting-section.css`.
4. Once it is in `web/`, delete those three entries and `web-player.js` from the website's build. The build stops and says so if you forget.

**Check on each app:** the bar starts at 0 and shows the full length, dragging starts from there, it runs on from one piece to the next, pauses, stops at the end, and starts again. Browser versions of these checks are in `site-src/app/check/record.mjs`, after "It plays back here". The transcript's time buttons now start at the exact second too.

## 3. The website in `main`

The branch `website` isn't merged into `main`, because an Android release was being prepared from there. It adds only `site/`, `site-src/`, `functions/` and `.github/workflows/website-*.yml`, and changes no app file. Merge it when `main` can move.
