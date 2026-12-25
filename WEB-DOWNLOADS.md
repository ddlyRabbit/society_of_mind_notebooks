# Homepage native app downloads

The standalone Notebooks homepage footer lists Windows, Ubuntu, macOS, Android
and iPhone/iPad. No installer is advertised until its public release receipt is
reviewed. Private testing APKs/IPAs/DMGs and unsigned desktop packages must not
be added. iOS can only show a verified public App Store or explicitly public
TestFlight listing. macOS reuses the existing notarized Gatekeeper-verified DMG
or public Mac App Store receipt. Install app (web/PWA) remains separate.

For desktop and Android use `web/src/platform-downloads-config.js`. Each
platform's expected signer fingerprint is independently reviewed and pinned;
configuration contains public metadata only, never keys or credentials. Direct
artifacts have immutable platform-specific tags, deterministic names, exact
package/app ID, architecture, semantic version, build, byte size, SHA-256 and
verification date. The signed update manifest and artifact must be independently
verified before populating a receipt; Windows also requires Authenticode, Ubuntu
requires signed manifest + package identity, Android requires stable APK signer.
A build or test fixture is not proof of availability. Publish Android as the
explicit repository latest only for backward-compatible older Android clients;
desktop releases must use their own stable tags without replacing Android latest.

The footer validates the shape and exact first-party release URL of reviewed
static metadata. It is not a cryptographic installer or independent live proof
of availability. Native launchers must separately verify signed update manifests
and package signatures before installing, with their platform's established
identity. If a verified public release is withdrawn, remove its receipt and
regenerate the standalone shell. No automatic minimum-version policy is changed.
