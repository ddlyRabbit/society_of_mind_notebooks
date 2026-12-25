# Mac app download (follow-on; not yet released)

The web homepage's existing **Install app** opens the browser's PWA installation
flow. The optional **Mac app** action is separate, appears only in eligible
macOS browsers, and opens the verified native download and/or Mac App Store
listing. Both native options are hidden by default. No GitHub or App Store
request is made merely to render the homepage. The action is absent inside
notebooks, embedded Learn, native wrappers, Windows/Linux, and iPad desktop
browser mode. Apple silicon is the first direct artifact; Intel Macs retain
the web-app option.

The native app team has chosen the future exact Mac Catalyst identity:

- bundle: `co.societyofmind.notebooks.mac`
- architecture: `arm64`
- immutable GitHub release tag: `notebooks-macos-X.Y.Z`
- direct artifact: `Notebooks-X.Y.Z.dmg`
- public release metadata: `notebooks-macos-update.json`

The website config in `web/src/macos-release-config.js` starts with all three
fields null. Do not invent a domain, asset URL, Team ID, App Store identifier,
or "verified" metadata.

## Before a real direct download is enabled

The native release owner must obtain the appropriate Developer ID signing and
notarization credentials, and authorize creation of the signed, notarized and
stapled DMG. Use the dedicated native release workflow; the homepage verifier
does not build, sign, notarize, submit, publish, install or launch any app.

After the immutable DMG has been published on the exact expected GitHub
repository/tag, run the local verifier on a real Mac with Gatekeeper enabled:

```
node scripts/verify-macos-download.mjs /path/Notebooks-X.Y.Z.dmg EXPECTED_TEAM_ID > notebooks-macos-update.json
```

It checks the disk image and its signature, validates the notarization staple,
requires notarized Gatekeeper acceptance, mounts read-only to inspect the
single application's bundle/version/build/arm64 executable, validates its
Developer ID signature and Team ID, and finally streams the **actual public
release bytes** to compare byte count and SHA-256 with the verified local DMG.
Only exact first-party release URLs and expected GitHub download-CDN redirects
are accepted. It does not send credentials or print signed redirect URLs.
The verifier refuses to run on Linux or Windows, and it is not a substitute
for actual Gatekeeper/physical-device installation and upgrade checks.

Review the emitted public JSON, insert it as the `direct` field of
`macOSReleaseConfig` and separately pin the reviewed Team ID as
`expectedTeamId`. Never manually fabricate the verification fields. Validate
the current public artifact again before each website deployment; disable the
link if the release is withdrawn. The Mac App Store option is independent:
only set `appStore` after the actual public listing is verified by the owner,
with canonical HTTPS `apps.apple.com` URL, exact Mac bundle, verifiedAt and
verifiedPublic:true. The UI rejects unverified or unexpected metadata.

Reference: Apple [customizing the notarization workflow](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow)
and [resolving notarization issues](https://developer.apple.com/documentation/security/resolving-common-notarization-issues/).
The review and notarization state must reflect the actual package, not a flag
set in the source.

After changing public release configuration, regenerate the exact PWA shell:

```
node scripts/pwa-shell-assets.mjs
node scripts/pwa-shell-assets.mjs --check
```

Tests:

```
node --test tests/macos-download.test.mjs
CHROMIUM_PATH=/path/to/chromium node tests/macos-download-browser.cjs
CHROMIUM_PATH=/path/to/chromium node tests/pwa-install-browser.cjs
```

Browser tests use synthetic proof metadata and platform fixtures, not live
download, physical Mac, signed package, notarization or App Store listing proof.
This is an isolated follow-on; it must not change a frozen release or launch
until the native build/credentials/deployment are separately verified.
