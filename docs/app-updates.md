# Notebooks application updates

The Library's **App updates** control is available before opening any notebook.
Android performs a foreground-only check approximately once per day; the
user can check manually whenever they like. No download or installation
starts in the background. Updates don't alter the notebook data model.

## Store builds

- Android debug/release builds contain the official Google Play In-App Updates
  library. If Google Play has an eligible newer release, the Install update
  action launches its immediate update flow. This requires the user to
  confirm on the Play UI. If Play's API is unavailable or the account/track
  is ineligible, the app offers the Play listing instead.
- **Only** use `bundleRelease` for Google Play. Its application manifest does not
  request installer permission and its source set excludes direct APK update
  code. Google Play disallows app self-updates outside its update mechanism.
  See [Play in-app updates](https://developer.android.com/guide/playcore/in-app-updates/kotlin-java)
  and [Play installer permission policy](https://support.google.com/googleplay/android-developer/answer/12085295).
- On iOS, the store controls executable installation. Configure the actual
  numeric App Store Connect app ID with the Xcode build setting
  `NOTEBOOKS_APP_STORE_ID`; `Info.plist` includes it as a public identifier.
  The app opens the official listing for an update, with no silent installation.
  Until configured, the app honestly says its listing has not been registered.
- The browser version simply asks the user to refresh, with no download button.

## Direct Android APK (separate, non-Play distribution)

The Learn-like updater is implemented in the **sideload** build type, not
the Play build. It is pinned to the public
[ddlyRabbit/society_of_mind_notebooks](https://github.com/ddlyRabbit/society_of_mind_notebooks)
repository's latest stable GitHub Release. The exact tag and filenames are
`notebooks-android-X.Y.Z`, `Notebooks-X.Y.Z.apk` and
`notebooks-update.json`. A normal install uses anonymous HTTPS, not a PAT.
The app refuses unknown GitHub repository or asset URLs and manually validates
redirects to only `release-assets.githubusercontent.com` and
`objects.githubusercontent.com`. No signed redirect URL is logged.

```sh
npm ci
npx cap sync android
cd android
./gradlew assembleSideload -PnotebooksVersionCode=2 -PnotebooksVersionName=1.0.1
```

The command makes an unsigned artifact until release signing is configured.
No release key is part of the source. Initial APK and all subsequent APKs must
use the same stable release certificate and package ID. Do not ask users to
uninstall to switch channels: uninstallation erases local notes. Play App
Signing may use a different certificate from direct builds. The direct updater
refuses installation if it detects Play installation. If no stable release has
been published, it says so.

Example stable manifest schema (the values are illustrative):

```json
{
  "schema": 1,
  "packageName": "co.societyofmind.notebooks",
  "versionCode": 2,
  "versionName": "1.0.1",
  "size": 123456,
  "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "apkUrl": "https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/notebooks-android-1.0.1/Notebooks-1.0.1.apk",
  "notes": "Optional plain text release notes."
}
```

Prepare the manifest from the actual release-signed APK, using the known public
signing certificate fingerprint, and reviewed release notes:

```sh
python scripts/make-update-manifest.py /path/to/verified-signed.apk \
  --manifest-url https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/notebooks-android-1.0.1/notebooks-update.json \
  --apk-url https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/notebooks-android-1.0.1/Notebooks-1.0.1.apk \
  --signer-sha256 <expected-public-certificate-sha256> \
  --notes "Release notes." > latest.json
```

The generator verifies the APK signature, package name, stable version,
direct-channel installer permission, expected release certificate and actual
SHA-256/size. It **does not publish anything**. 
The manual **Publish signed Notebooks direct APK** workflow is the supported
mechanism. It runs only for an explicit run of the workflow "Release" from main in the
pinned repo; it skips builds if any signing settings are missing. Configure
the dedicated repository secrets `ANDROID_RELEASE_KEYSTORE_B64`,
`ANDROID_RELEASE_KEYSTORE_PASSWORD`, `ANDROID_RELEASE_KEY_ALIAS`,
`ANDROID_RELEASE_KEY_PASSWORD`, and public repository variable
`ANDROID_RELEASE_CERT_SHA256`. This is a stable release certificate, not the
debug or Learn preview key. Never reuse signing material without the owner's
approval. The workflow builds and verifies the direct variant, signs the APK,
generates the manifest from the signed bytes, stages both assets in a draft
release, reads back both assets byte-for-byte, then marks the release stable
and latest. Version codes must exceed the prior stable release; tags may
never be overwritten. No automatic release on push. No signing credentials
are committed or embedded in the APK. Until signing is configured and the
owner explicitly triggers a release, downloadable signed assets don't exist.


The app caps manifest at 16 KiB and APK at 200 MiB, downloads to a bounded
private cache, validates the declared size/hash, checks installed and candidate
package/signing certificates/version code and version name, and revalidates
before opening Android's installer. A partial/unverified download is removed.
The OS then performs its own cryptographic package-install verification.
GitHub release metadata and pinned HTTPS origin provide distribution authenticity; the
APK's signing certificate is the separate code authenticity check. Neither a
matching filename nor a mere SHA-256 supplied by a server is treated as enough.
Signing-certificate rotation is intentionally not accepted by this updater.
The installer permission is requested via Android's per-app settings only
when a user explicitly requests an installation. They return to Notebooks
and tap Install again. There is no silent install.

## Verification stages

- Node tests and the real Chromium dialog fixture cover status/actions,
  non-HTML release notes, explicit download/install, rejection and retry,
  unknown-source permission handoff, Play and iOS store paths.
- `tests/manifest-generator.py` builds/signs a disposable tiny fixture with
  Android SDK tools, verifies the manifest and rejects unsigned/tampered/wrong
  signer/cross-origin inputs. Direct updater additionally pins the actual GitHub repository, tag and asset URLs. Temporary keys are not release credentials.
- CI compiles both Android channels and separately verifies their manifest
  installer permission. iOS CI checks the source build.
- Before release, test a real direct APK update from N to N+1 with signed
  candidate; cancellation, denied permission, same version, lower version,
  wrong signing certificate, wrong hash, interrupted downloads; verify local
  unsynced data is intact. Test Play with eligible test-track accounts and the
  actual Play-distributed signed package; test App Store/TestFlight update
  path on an actual iPhone. These native device checks are not yet complete.
