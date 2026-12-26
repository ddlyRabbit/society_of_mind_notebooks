# Cloud provider integration and privacy

**What people see:** Google is the only sign-in, on every platform, and Google Drive the only account to sync with. A local folder can be chosen instead. The OneDrive adapter described below stays in the source, switched off: it has no client ID and no button.

The cloud adapters in `web/src/cloud.js` use the providers' direct APIs. No application server, proxy, database, or cross-account cloud storage is involved. The user can connect Google Drive and OneDrive concurrently. iCloud and other document-provider folders use the OS's selected-folder route instead of a third-party account token; iCloud Drive isn't offered on Android.

## Access modes

| Provider | Limited/default | Explicit full-drive access |
|---|---|---|
| Google Drive | `drive.file` allows files created or explicitly opened by this app. It does **not** grant recursive access to an arbitrary Google folder; use the native Files picker for importing external files. | `drive` allows browsing the user's accessible Drive files. Imported source PDFs are not modified. |
| Microsoft OneDrive (personal) | `Files.ReadWrite.AppFolder offline_access` allows access to this app's folder only. Existing files/folders elsewhere can be imported through the OS picker. | `Files.ReadWrite offline_access` allows browsing the user's files. |
| iCloud Drive | iOS Files folder selection and bookmarked OS authorization. | There is no generic whole-iCloud-Drive OAuth API for this purpose. |

The Microsoft adapter targets personal Microsoft accounts. Work/school account support requires a separate tested consent configuration; some tenant policies and app-folder scopes do not support consumer-style app access.

## Storage, integrity and account boundaries

- Google creates a visible dedicated folder under My Drive with a private app marker. OneDrive uses the registered application's AppRoot. Neither creates annotation files next to an arbitrary source PDF (that could be a shared location).
- Check that the root is owned/unshared (Google) or unshared in the correct personal drive (Microsoft). Reject ambiguous duplicate Google roots, shared roots, and shared private file metadata. The app never creates sharing links or changes ACLs. Users can later share their own provider files externally; the app cannot prevent that. Do not manually share or move the private workspace folder.
- Files are immutable. A logical path (at most 135 UTF-8 bytes) is encoded into a provider-compatible filename and includes the SHA-256 of its contents. Identical retries are harmless; different contents at the same logical path cause an explicit conflict rather than replacement. Downloaded files are digest-verified and checked for the correct parent folder. Source PDFs remain intact.
- `listConnections()` returns provider account IDs, never access credentials. Callers bind each sync destination to the account ID and pass `{accountId}` to private storage methods; attempting to switch to a different account without disconnecting is blocked. Reconnect to the same account after token expiry.
- `listPrivate(provider, prefix, {accountId})` returns entries with path, id, hash and size. `readPrivate(provider,path,{accountId,entry})` can reuse a listed entry and still verifies parent, sharing metadata and digest, avoiding repeated scans when reading hundreds of existing operation chunks.
- `uploadPrivate(provider,path,bytes,{accountId})` verifies account, private folder, immutable identity and provider visibility. Microsoft uses a fail-on-conflict upload session and Drive files above 5 MiB use aligned resumable chunks. Neither overwrites an arbitrary existing item. With a fresh inventory, known-absent paths avoid re-listing on each successful upload; contradictory concurrent writes are preserved separately and detected on the next inventory. Large transfers remain in the durable local journal on failure. Google duplicate names with the same digest are logically deduplicated; contradictory content is a visible sync error. A network failure must leave the operation in the caller's local durable journal.
- Open with the file provider's system picker to grant only the chosen file/folder. For OS folder grants, the app cannot establish whether a folder was shared externally; choose only a private destination for personal originals and annotations.
- Provider files and filenames are visible to the provider/account owner. SHA-256 supplies integrity, not encryption; cloud providers' usual access controls and encryption apply. Keep the provider account protected.
- Device access credentials are in native secure storage, not localStorage; Google SDK handles Google token issuance. Microsoft public client uses authorization code + PKCE + a random verified state and system browser. Access and refresh tokens are never sent to a custom backend. Unsigned Graph download/upload-session URLs do not receive bearer tokens. API calls reject redirects. Google SDK requests only the chosen scope; broader returned permissions are rejected in limited mode. Disconnect removes the local session; Google SDK disconnect/revoke is used where available. For Microsoft, remove provider consent in Microsoft account settings if desired; disconnecting locally does not revoke permissions at the provider or delete cloud files.

## Registration checklist before real-provider release

**Google** ([Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [Android authorization](https://developers.google.com/android/reference/com/google/android/gms/auth/api/identity/AuthorizationClient), [iOS API access](https://developers.google.com/identity/sign-in/ios/api-access))

1. Create a Google Cloud project, enable Google Drive API, configure verified OAuth brand/support/privacy details and consent screen.
2. `googlePhones` in `web/src/config.js` names the phones that offer Google Drive; Android does. Register the Android client with the final package identifier and appropriate debug/release signing SHA-1 fingerprints. Use Google Play Services AuthorizationClient, not a deprecated installed-app Android custom-scheme redirect. Google's SDK uses the native account selection/consent flow.
3. Register the iOS client with the final bundle identifier. Set the public `GIDClientID` and corresponding reversed-client-ID URL scheme in Info.plist; use Google Sign-In SDK and its refresh flow.
4. Register the required scopes. `drive.file` is least privilege; broad `drive` is restricted and requires Google OAuth verification before public production use. The OS picker remains the independent narrow-import option. Review Google branding and restricted-data obligations.
5. Test limited and full consent separately on both physical platforms, revoke and reauthorize, check token refresh after expiry, and validate permissions after selecting a shared source.

**Google on Ubuntu** (`desktop/src/google-drive.cjs`)

1. In the same Google Cloud project as Learn (so both apps see the same private folder), enable the Google Drive API and add the `drive.file` scope to the consent screen. While the consent screen is in testing, add each tester's account.
2. Create an OAuth client of type **Desktop app** and download its JSON file.
3. Save it as `desktop/google-client.json` (ignored by git) before packaging so every install has it. To try it with one install, save it as `google-client.json` in the app's own folder under `~/.config` and start the app again. Without a file the app does not mention Google.

Sign-in opens the system browser and returns to a one-time address on this computer, with PKCE and a random state. The refresh token is encrypted with the system keyring; without a keyring it lasts only until the app closes. The app's network access is limited to the Drive API. `desktop/tests/google-drive.test.cjs` covers this against a local stand-in, not Google itself.

**Microsoft** ([App folder](https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder), [Upload session](https://learn.microsoft.com/en-us/graph/api/driveitem-createuploadsession), [Permissions](https://learn.microsoft.com/en-us/graph/permissions-reference))

1. Register a Microsoft Entra public mobile application for personal Microsoft accounts; configure the mobile redirect URI to exactly match the app's custom scheme and native handler. Enable public client flow; do not generate or embed a client secret.
2. Add delegated Graph permissions `Files.ReadWrite.AppFolder` and optional `Files.ReadWrite`. Request `offline_access` for local refresh. For production, verify consent policies and publisher branding.
3. Set only the public application ID and exact redirect URI in `web/src/config.js` or generate that file during release configuration. In the provisional checkout `microsoftClientId` is purposely empty, so connection fails clearly rather than exposing a secret or pretending to connect.
4. Verify OAuth callback, PKCE, refresh tokens, CORS-free native HTTP, binary multipart/Graph uploads, non-authenticated upload-session requests, download URLs, and account switching on both physical platforms.

### Test boundary

`node --test tests/cloud.test.mjs` exercises mocked provider HTTP boundaries with the real adapter logic, including scope selection, PKCE/state, exact URI matching, provider-specific API shapes, secure token storage calls, no credential on signed Graph URLs, immutable retry/conflict, account mismatch and shared-folder rejection. It does **not** establish live provider registration, physical-device network transport correctness, or actual cloud permissions. Complete those tests with disposable provider accounts and test files before App Store submission. Provider requests explicitly use CapacitorHttp.request in installed apps, with redirect handling disabled, to avoid the WebView interceptor dropping redirect policy or introducing a CORS Origin on native exchanges. Array-buffer responses are reconstructed from the native API's base64 representation. Physical-device tests must still verify binary uploads/downloads and safe practical memory limits; the native bridge buffers large files instead of streaming them directly into the document cache.
