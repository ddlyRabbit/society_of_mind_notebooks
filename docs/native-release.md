# Native release and provider setup

The app uses Capacitor 8 with a shared local web UI, Android API 36 (min API 24) and iOS 15+. The native WorkspaceNative bridge supplies secure credential storage, system authentication, OS folder grants, bounded public PDF downloading and sharing.

## Build

    npm ci
    npm test
    npx cap sync
    cd android && ./gradlew assembleDebug testDebugUnitTest lintDebug bundleRelease

On macOS with current Xcode, Node 22+, use npm run build:ios. CI compiles simulator + unsigned device iOS targets and builds Android debug and release bundle. These are QA artifacts, not signed App Store submissions. Android uses JDK 21 and API 36; Xcode version may need adjustment to meet then-current App Store submission requirements.

## Configure before signing
- Confirm final bundle/application ID and product name availability in the owner’s Apple/Google developer consoles. Current provisional ID: co.societyofmind.notebooks, store display name: SoM Notebooks. If changed update capacitor config, Android namespace/application ID, Java package paths, Android manifest callback, iOS project bundle ID, Info.plist scheme, native callback constants and cloud config together, then rebuild.
- Enable Google Drive API in a verified Google Cloud project. Create Android OAuth client for the exact application ID and SHA-1 of each signing certificate (debug, upload and Google Play app-signing as needed). Google Play Services performs interactive authorization and token refresh on device; no secret or backend refresh token. Google Play Services unavailable devices must use native Files provider or other storage.
- Create iOS OAuth client for the exact bundle ID. Replace REPLACE_IOS_CLIENT_ID.apps.googleusercontent.com and com.googleusercontent.apps.REPLACE_IOS_CLIENT_ID in Info.plist with actual client ID and reverse scheme. The Google Sign-In SDK uses native Google auth. No client secret. Google Drive broad scope access is restricted and may require Google verification/security assessment; do not claim public availability until verification completed. Less-privileged drive.file is default.
- Configure Microsoft Entra application as mobile/public client, supporting desired personal/work accounts. Register redirect URI co.societyofmind.notebooks://oauth and enable delegated Graph scopes selected by app. Configure public client ID in cloud config. Public client PKCE only, no embedded secret.
- Android folder selection uses persisted SAF tree permission. iOS folder selection uses security scoped native Files bookmark; users can select iCloud Drive/On My iPhone or third-party installed document providers. Native APIs cannot verify folder sharing, so application must require explicit private-folder confirmation. Native bridge cannot allow whole iCloud Drive access. Android system picker may block special directories even with user consent.
- PDF links: Direct HTTPS public addresses only; reject nonstandard ports/local networks, validate magic, stream-limit to 200 MiB per transfer, 1 MiB bridge chunks; small file helpers limit 30 MiB. Plain HTTP is blocked by both native clients to avoid unauthenticated transfers. Android OkHttp connects only to public addresses returned by its filtering DNS resolver; iOS URLSession lacks DNS pinning, so resolution and subsequent socket connection are separate, and a hostile DNS rebinding server cannot be fully ruled out. No server proxy.
- Secure storage: Android hardware-backed Keystore when available, AES-GCM authenticated ciphertext in app-private preferences, backups disabled; iOS Keychain device-only credentials and bookmarks. Cookies/cache disabled for native PDF transfer on iOS, no PDF proxy. Native share uses temporary, app-private export file and read-only system share grant; share files expire/are deleted.
- User content is not uploaded to the app developer. Users choose storage provider and folder, and the app communicates directly to that provider. Provider auth, app data handling, server-side Google/Microsoft log retention and actual third-party SDK disclosures must be reviewed for final privacy labels/Data Safety. Privacy manifests are provided, but not a substitute for App Store Connect declaration review.
- Optional Android handwriting uses ML Kit Digital Ink Recognition (one-time optional language-model download, on-device inference, Google SDK performance/usage metrics); iOS uses on-device Vision OCR. Validate first model install, actual recognition and offline behavior on both physical platforms and review privacy/Data Safety disclosures before release. See `docs/handwriting.md`.
- No app store signing material committed. Make a Google Play upload key and Apple distribution signing in owner-controlled consoles, then configure signing through CI secret storage or local build.
- App Store and Play release metadata, privacy policy URL and support URL, store screenshots and privacy disclosures need confirmed owner information and device screenshots. Do not submit without explicit authorization.

## Manual release acceptance

Real tests are required on physical iPhone/iPad and Android phone/tablet: stylus writing and erasing, rotation/navigation, offline crash/resume, notebook PDF export/share, PDF link import and ordinary file import, Google read/modify and silent refresh, Google full-access and selected-file consent/revoke, OneDrive selected folder and full-access consent/revoke, iCloud Files selected folder persistence, provider conflict and quota errors, connection removal, account switching, annotation sync between devices including erase tombstones and file replacement, malformed PDFs and oversize rejection, backup restoration expectations.

Do not describe this app as store-ready until successful Android and iOS builds, signing, OAuth configuration, and device/provider acceptance are recorded.
