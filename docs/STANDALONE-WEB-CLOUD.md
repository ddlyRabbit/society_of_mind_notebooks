# Standalone web storage: configuration and release gates

The standalone browser can keep local notebooks without any provider. The new
Google Drive web adapter is **off in the checked-in configuration**. The planned
host is https://notebooks.societyofmind.co; it has not been deployed or
independently verified by this change. Native Android/iOS and embedded Learn
retain their existing authentication and storage paths. The browser does not
load GIS/Picker scripts in an unconfigured origin or in an iframe.

## Google Drive setup (no new secret in Notebooks)

1. In Google Cloud Console identify the actual **Learn Drive** project and its
   existing **Web application** OAuth client. The checked-in public client ID
   matches Learn's drive-session.mjs source. Confirm that it is the same
   client/project that created the private app-marked Drive folder. Do not
   substitute the Blog/Writer Studio login client or secret.
2. Once the standalone HTTPS hostname is actually owned, deployed and verified,
   authorize the exact JavaScript origin https://notebooks.societyofmind.co
   on the existing Google web client. This does not require a client secret in
   the browser or a new redirect URI for the GIS popup token model. Configure
   consent screen, domain/test users or publication status as appropriate.
3. Enable Drive API. The default and recommended mode requests only
   https://www.googleapis.com/auth/drive.file. First explicit Connect or
   reconnect opens account selection; no background consent. Whole-drive
   access (`https://www.googleapis.com/auth/drive`) is a **restricted scope**
   and must remain disabled until the exact public OAuth project/client and
   origin have completed any required Google restricted-scope verification
   and security assessment. Only then set both `wholeDriveEnabled` and
   `wholeDriveVerified` true. This enables a separate, clearly labeled
   opt-in screen, requiring explicit consent before requesting that exact
   scope. The app accepts only the requested single scope, never incremental
   broader grants. Existing mode cannot be upgraded/downgraded while
   connected. Disconnect first; revoke a previously broad project grant
   via Google Account settings only if the owner explicitly chooses, since
   this may affect other clients. No actual broad grant has been made.
4. Optional PDF Picker: enable Google Picker API in that **same project**;
   configure its public project number and browser API key. Restrict the key
   to the exact Notebooks website and https://docs.google.com/* (Picker iframe
   requirement), and to Google Picker API/Drive API as required. Verify the
   OAuth client and project number correspond. The key is a restricted public
   browser identifier, not a user secret. Without both Picker settings,
   Drive sync can still be configured but Picker remains unavailable. Local
   PDF import stays available. Do not copy a service account or API secret.
5. Set web/src/web-cloud-config.js google enabled:true, exact origin, verified
   public clientId, optional pickerProjectNumber and pickerApiKey.
   Regenerate the PWA shell asset manifest in the integrated release.
   Do not silently enable configuration on other origins.

## Hosting and cache controls

GIS token flow requires COOP same-origin-allow-popups. In the standalone host's
carefully scoped CSP allow official GIS script
https://accounts.google.com/gsi/client, frames/connect endpoints
https://accounts.google.com/gsi/, and Drive REST https://www.googleapis.com.
For Picker allow official https://apis.google.com/js/api.js/Picker loader and
https://docs.google.com frame. Verify any additional exact Google
loader/frame/connection sources in a real configured report-only CSP run before
enforcing. No general wildcard or unsafe-eval exception is implied. Retain
frame-ancestors none for standalone, object-src none, existing local-PDF
worker/image/font allowances, and restrictive referrer policy. Do not use
COOP isolation that breaks the authorized popup handshake.

No service-worker cache of OAuth, API requests, bearer headers, user content,
account responses, provider scripts, Picker frames or callback pages. Only the
versioned public app shell should be cached. The tests use route-intercepted
synthetic SDKs/API; **they do not prove the deployed CSP/real OAuth handshake**.

## Session and file semantics

* Google auth is a temporary browser memory session, separate from a Society
  of Mind membership account. Refresh/reopening requires explicit reconnect;
  the local cache of previously connected cloud documents is masked until
  that same Drive is re-authorized. Local-only notebooks remain available.
* Background sync cannot open OAuth popups. Expired/revoked grants leave local
  changes pending; a reconnect validates original Google permissionId and
  immutable private-folder ID and access mode. Reconnect cannot change mode.
  Disconnect invalidates in-flight operations
  and does not revoke the whole project's access or delete files.
* The existing immutable private-folder marker is reused. If the original
  root is missing, shared, or duplicate, do not create a replacement. First
  setup allows creation only after failed discovery and explicit second
  confirmation with the same still-valid account/authorization.
* Both modes keep all sync writes/deletes inside the same verified private
  app folder. Whole-drive mode does not silently scan other files or modify
  selected originals. PDF Picker is invoked explicitly and filters PDF files. The selected file's
  id, true MIME, private ownership, download capability, not trashed, and
  size up to 200 MiB are rechecked directly against selected account.
  Download is streamed, bounded and cancellable, never uses a Picker-supplied
  URL, and authenticated redirects are refused. Original is not modified.
  Local original, initial page manifest and exact account binding commit in
  one IndexedDB transaction; a failed guard rolls back all. A completed private
  copy stays bound to its original account if the browser disconnects
  immediately afterward.

## Shared membership web identity (separate, not enabled)

The existing Learn Worker, not Notebooks static hosting or Writer Studio,
should continue to own user identities, provider verification, store receipts,
and server-side Google secret. The existing /account/me and membership
request API must not be called from an unapproved origin.

For an independent Notebooks host implement and verify an **exact** server
allowlist for the new Notebooks origin and only required account/membership
routes. Use identity-only, server-bound OAuth state/nonce/PKCE with a fixed
allowlisted return destination and no arbitrary redirect. Use the existing
verified Google subject/canonical account identity; never infer linkage from
email or Drive display name. Retain secure HttpOnly host-scoped session
cookies, exact credentialed CORS, explicit Origin/CSRF validation on mutations,
Vary: Origin, no-store identity/billing responses, and no wildcard credentialed
CORS. Browser client receives metadata, not Google secret, refresh credentials,
or bearer session token; read identity by the server-verified account endpoint.
Keep logout ownership, account deletion safeguards and provider link/re-auth
checks. Disconnected storage must not imply sign-out from membership, or vice
versa. Verify same membership entitlement on actual browser, Android, iOS,
and Learn before enabling subscription enforcement here. Do not enable web
purchase or fabricate entitlement from Drive consent.

## OneDrive browser (separate, not enabled)

The existing native custom-scheme public client is not a registered SPA
redirect. The separately implemented, default-disabled browser adapter is documented in [OneDrive setup](STANDALONE-WEB-ONEDRIVE.md). Before enabling it independently register exact HTTPS SPA
redirect URI on the same Microsoft Entra application as intended native app
folder if compatible. Use official MSAL browser authorization-code PKCE with
pinned local dependency; memory-only token cache, explicit user interaction,
no client secret; broader access is a separate default-off explicit opt-in. For personal Microsoft accounts use
delegated Files.ReadWrite.AppFolder (not Files.ReadWrite.All), verify Graph
/me/drive/special/approot account/folder identifiers, then existing immutable
folder protocol. This scope is documented for personal accounts; support for
organizational accounts must not be assumed or broadened silently. Test actual
SPA popup/PKCE/CORS, expiration, cancellation, cross-account isolation, no
token persistence and both upload/download paths before enabling it. No web
iCloud folder access is implied; native iOS Files picker remains supported.

## Verified locally and remaining gates

Run node --test tests/web-google-drive.test.mjs for model/actual provider REST
fixtures including no authorization when config is off, exact limited scope,
explicit first creation and identity, immutable writes/reads, Picker, expiry
and no background popup, late auth/stream cancel, transaction rollback and
exact durable owner binding; optional whole-drive config double-gate, exact
full scope, mode-bound root creation, rejection of mode changes, and late
transfer cancellation across accounts.

Run NODE_PATH=/path/to/playwright/node_modules CHROMIUM_PATH=/path/to/chromium
node tests/web-google-drive-browser.cjs for actual Notebooks page using proposed
HTTPS origin with **all** provider requests intercepted. Desktop light and
mobile dark cover selection cancel, actual PDF parsing with two pages, exact
immutable uploads, disconnect, other account, reload/reconnect, separate local
account bindings, and no OAuth token in storage. Unconfigured web performs no
provider requests. `node tests/web-google-whole-drive-browser.cjs` uses
the actual desktop and touch-mobile storage UI with synthetic provider routes.
It verifies that whole-drive access is not offered however the site is
configured, that only the limited scope is requested and a broader grant is
refused, private owned PDF copies and independent accounts, and no token
persistence.

Still needed before runtime config or claiming public web provider readiness:
actual approved domain and OAuth origin, public identifier verification,
real consent, deployed CSP/COOP/Picker handling, real multi-device same-account
root discovery/sync, expired/revoked grant, Safari/web-app standalone popup
behavior, final combined Android/iOS/web regression QA and store/member setup.

Official references:
* [GIS token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model), [GIS setup/CSP/COOP](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid), [GIS token API](https://developers.google.com/identity/oauth2/web/reference/js-reference)
* [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [Web Picker](https://developers.google.com/workspace/drive/picker/guides/web-picker)
* [MSAL SPA flow](https://learn.microsoft.com/en-us/entra/msal/msal-authentication-flows), [MSAL browser config](https://learn.microsoft.com/en-us/entra/msal/javascript/browser/configuration), [OneDrive app-folder scopes](https://learn.microsoft.com/onedrive/developer/rest-api/concepts/permissions_reference?view=odsp-graph-online)
