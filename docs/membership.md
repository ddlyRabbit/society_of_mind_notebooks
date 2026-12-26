# Shared paid workspace membership — draft, disabled

> **Decided by the owner on 26 December 2026, and not built yet.** Everything is
> free forever on one device. Only sync between devices is paid: free for 3
> months, then INR 49 or USD 0.99 a month, or once for INR 750 or USD 14.99.
> The design below charges for writing, PDFs and handwriting to text instead. It
> has to change to charge for sync alone before payments are switched on.
> Payments are off in every app today.

One Society of Mind account has one entitlement across Learn and SoM Notebooks.
Course discovery, third-party course materials, basic learning and quizzes,
and existing-user reading/export remain free. New workspace creation, private
PDF import/editing, note writing and OCR are the premium feature set. A session
opened while entitled stays writable until closed; existing unsent work can
always sync. This is not DRM for files the user owns. The client refreshes
status, requires an exact verified identity and can validate a signed,
account-bound offline lease lasting at most one hour; backward local clock
changes reject it. No store/payment token is put into browser storage.

## Configure only after review in an isolated test environment
- App Store Connect: Learn co.societyofmind.learn.ios and Notebooks
  co.societyofmind.notebooks each sell equivalent nonconsumable
  som.plus.lifetime and same-level subscription group SKUs
  som.plus.monthly.intro / som.plus.monthly. The former must carry an eligible
  free three-month introductory period; both monthly subscriptions renew
  monthly. Regular SKU has no introductory offer. Disable family sharing
  unless a separate verified account entitlement design is approved.
- Google Play: production Learn co.societyofmind.learn.preview and Notebooks
  co.societyofmind.notebooks. Each has auto-renewing som_plus_monthly base
  plan monthly plus developer-determined trial-3m free offer, followed by
  monthly billing; som_plus_lifetime is a quantity-one nonconsumable.
- Set desired regional price points US USD 0.99 / INR 49 per month and US
  USD 14.99 / INR 750 lifetime (halved by the owner on 26 December 2026). Confirm actual available tiers/taxes/price
  in each store before release. Native offer UI reads the store's localized
  amounts every time, refuses changed quotes and mismatched trial periods.
- Apple server notification v2 HTTPS endpoints:
  https://api.societyofmind.co/membership/v1/notifications/apple/learn
  and /membership/v1/notifications/apple/notebooks. App Store Server API
  issuer/key/private P8, numeric app IDs, Apple PKI roots required.
- Google Android Publisher access scoped to both package IDs, authenticated
  Pub/Sub push for RTDN to
  https://api.societyofmind.co/membership/v1/notifications/google with audience
  matching that exact URL. Grant the Publisher permission to receive current
  purchase status and acknowledge; separate Pub/Sub delivery service account.
- Worker variables/secrets: MEMBERSHIP_ENABLED=1 only after staging; 
  MEMBERSHIP_STORE_ENV=production; MEMBERSHIP_RECEIPT_KEY (32 random
  bytes base64url, secret), MEMBERSHIP_LEASE_PRIVATE_JWK (P-256 ES256
  private JWK secret), MEMBERSHIP_APPLE_KEY_ID, MEMBERSHIP_APPLE_ISSUER_ID,
  MEMBERSHIP_APPLE_PRIVATE_KEY (.p8 secret), MEMBERSHIP_APPLE_ROOTS_BASE64
  (comma-separated trusted DER roots), MEMBERSHIP_APPLE_LEARN_APP_ID,
  MEMBERSHIP_APPLE_NOTEBOOKS_APP_ID, MEMBERSHIP_PLAY_SERVICE_ACCOUNT,
  MEMBERSHIP_PLAY_PRIVATE_KEY (PKCS8 secret), MEMBERSHIP_PLAY_RTDN_SERVICE_ACCOUNT,
  MEMBERSHIP_PLAY_RTDN_AUDIENCE. Never commit credentials.
- Sandbox accepts only separate HTTPS test origin and isolated identity/D1:
  MEMBERSHIP_STORE_ENV=sandbox, MEMBERSHIP_TEST_ONLY=1,
  MEMBERSHIP_TEST_ORIGIN=exact isolated HTTPS origin; separate app
  configuration and clients. No test receipt can grant production access.
- After verified setup, pin the ES256 **public** JWK and set
  membershipRequired=true in membership-key.mjs and upstream Notebooks
  membership-key.js, then repin. These are disabled placeholders now.
  This prevents a first offline start from bypassing the paid feature gate;
  deploy the paid clients and server as a coordinated cutover.
- Native store-tested builds need registered signed app/package records.
  Existing Learn package ID retains the preview suffix for compatibility; only the release (Play) build can open billing. Debug and direct/sideload clients can restore verified service access but cannot purchase. Confirm compatible enrollment of the existing signing certificate before Play registration; never force uninstall. Standalone web has no
  established authorized OAuth origin yet; do not expose bearer credentials
  to arbitrary origins. Learn web retains auth and membership status, with
  no payment links or external checkout steering. Native Notebooks uses
  the shared verified secure account bridge. 
- Shared account linking is explicitly authorized using verified provider
  subjects; never by email match. Canonical membershipAccount UUID is
  stable per verified uid (account_ids table). On account deletion call
  detachMembershipAccount before deleting account_ids; preserve pseudonymous
  purchase records required for refund/verification. Do not cancel a store
  purchase silently. User can manage with the originating store.
- Signing out, reinstalling or deleting the app does not erase a verified lifetime or monthly entitlement; restore with the same signed-in Society of Mind account. Actual account deletion is different: it does not cancel the subscription in Apple or Google. Manage cancellation with the originating store. If an account is deleted and later recreated, transferring an old entitlement requires verified store ownership and a human-reviewed recovery case; do not automatically transfer by email or transaction ID. Do not intentionally strand an existing paying account in the release flow.
- Local trial history plus global checkout lease (including pending
  transactions) prevents in-app simultaneous purchases. Restore verified
  purchases before starting another one. If out-of-app purchases create
  a duplicate, report both and direct the user to original store tools;
  cannot guarantee prevention outside these apps. Trial history is bound to the verified canonical account; store eligibility also applies. A deleted/recreated identity cannot be invisibly linked by retained personal data.
- Store notifications trigger fresh verification immediately. Fallback refresh is bounded (monthly 30 min, near expiry sooner; lifetime up to two hours). A short in-memory OAuth token cache avoids repeated Google token requests, with a five-row scheduled reconciliation limit to protect existing Worker quota jobs.
- No third-party course content may be commercially gated unless commercial
  rights have been verified separately.
- Complete sandbox purchase, pending approval, cross-app/platform restore,
  cancel, renew, refund/revocation, expiry, offline lease expiry and
  privacy/account-deletion QA before enabling. Confirm actual localized
  prices and free trial eligibility in both stores. No actual purchase,
  developer console change or store release has been performed here.

Primary documentation:
- https://developer.apple.com/documentation/storekit/offering-a-subscription-across-multiple-apps
- https://developer.apple.com/app-store/review/guidelines/
- https://developer.apple.com/documentation/appstoreserverapi
- https://developer.apple.com/documentation/appstoreservernotifications/receiving-app-store-server-notifications
- https://github.com/apple/app-store-server-library-node
- https://developer.android.com/google/play/billing/integrate
- https://developer.android.com/google/play/billing/security
- https://developer.android.com/google/play/billing/lifecycle/subscriptions
- https://developer.android.com/google/play/billing/rtdn-reference
