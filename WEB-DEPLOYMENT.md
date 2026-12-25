# Standalone web deployment

Deploy only the `web/` directory as static assets on the verified first-party
HTTPS origin. No native build or release occurs for this web-only branch.
The proposed host is `notebooks.societyofmind.co`; do not advertise it or enable
the reciprocal Learn link until the public HTTPS response and actual shell/PWA
are verified. Cloudflare Pages handles `web/_headers`; verify headers, a clean
offline shell, and MSAL redirect bypass in actual staging.

Google and Microsoft browser providers are intentionally disabled by default.
Register the exact actual origin with the existing approved Google Cloud client
and Microsoft SPA redirect, then configure public identifiers in
`web/src/web-cloud-config.js`. Never expose a secret or refresh token. Google
drive.file and Microsoft AppFolder are least-privilege defaults; broad scopes
remain off until explicit user consent and applicable provider verification.
A local workspace and export are available without cloud registration.

Meeting AI remains unavailable in ordinary web builds until actual compatible
hardware and per-device verified install of the two selected local models.
Existing meeting records remain readable and exportable. No model weights,
private data, credentials, or native installers are part of the web deployment.
Web-only release checks do not substitute for native validation or the
user-deferred four-hour endurance test after release.
