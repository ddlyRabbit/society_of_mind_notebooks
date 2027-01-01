# For whoever builds the installed apps

Two things the website and the web app already do and the installed apps don't yet: the two boxes at sign-in, and a playback bar that works. Written on 26 December 2026.

## 1. The terms and the privacy policy

**What Abhinav asked for:** agreement to each text, in every app. Two separate boxes, both empty, once per account and version.

| | |
|---|---|
| Terms | https://notebooks.societyofmind.co/terms |
| Privacy policy | https://notebooks.societyofmind.co/privacy-policy |
| Versions | `TERMS` and `PRIVACY` in `site-src/community/settings.js`, both `2027-01-02` |
| Working code | `agree()` and `withdraw()` in `site-src/app/gate.js`, the boxes in `site-src/app/door.html` |

**When someone connects Google Drive in an app**

1. After Google's sign-in, list `accepted/` in the app's private Drive folder (`listPrivate('google','accepted/')`).
2. Look for `accepted/terms-<TERMS>.json` and `accepted/privacy-<PRIVACY>.json`. Skip the box for each one that is there. This is how one yes counts on every device.
3. Show the boxes that are left, never ticked beforehand, each with its link:
   - I’m 18 or over and agree to the [terms]
   - I agree to the [privacy policy]. We keep your Google name and email.
   - Above them, and never needed: Email me product news (optional)
4. When all are ticked, go on. No extra button.
5. Save each yes with `uploadPrivate`: `{"document":"terms","version":"2027-01-02","accepted":"<ISO time>"}`, and `"privacy"` the same way. Remember it on the device too, per account.
6. If a version changes later, only that box comes back.

**People who never sign in.** Notebooks works without an account, and there is no Drive to keep the yes in. Show the same two boxes once at the first start and save version and date on the device. If they connect Drive later, upload the same files.

**Withdrawing has to be as easy as agreeing.** Put "Withdraw consent" beside sign-out: delete the two files, forget the local copy, disconnect. Don't delete notes. `withdraw()` shows the order.

**If an app starts to handle new personal data,** change `site-src/pages/privacy-policy.mjs` first, raise `PRIVACY`, and build both. The policy's lines about Android (version check, the scanner) appear by themselves when `facts.android` is on in `releases.json`. The Society of Mind account window on phones isn't in the policy yet: add it before Android comes out with it.

## 3. The website in `main`

The branch `website` isn't merged into `main`, because an Android release was being prepared from there. It adds only `site/`, `site-src/`, `functions/` and `.github/workflows/website-*.yml`, and changes no app file. Merge it when `main` can move.
