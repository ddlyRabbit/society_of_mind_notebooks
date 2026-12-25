# Direct Android release admission (no automatic publication)

Create the GitHub environment `notebooks-android-direct-release`, limit deployments
to main, and configure independent reviewer approval (prevent self-review where
supported). GitHub must enforce the environment protection; naming an environment
by itself does not configure protections. Keep the existing stable release signing
configuration. Configure the public, environment-scoped variable
`ANDROID_QA_ADMISSION_JSON` **only after independent review of the actual full
QA and native evidence**, never from a green/skipped workflow alone. This metadata
is an attestation by the environment approver, not a cryptographic QA signature.
No private key, token, user data, or raw transcript belongs in it.

Required shape (illustrative placeholders, **not** an actual approval):

```json
{
  "schema": 1,
  "repo": "ddlyRabbit/society_of_mind_notebooks",
  "channel": "android-direct",
  "commit": "<exact merged 40-hex SHA>",
  "tree": "<exact merged 40-hex tree>",
  "versionName": "1.0.1",
  "versionCode": 2,
  "signerSha256": "<stable public certificate fingerprint, lower-case>",
  "activeQaSeconds": 14400,
  "evidenceSha256": "<reviewed aggregate QA evidence digest>",
  "nativeChecksPassed": true,
  "nativeMeeting": true,
  "runtime": {
    "speech": "cpu",
    "qwen": "cpu",
    "qwenBuildVerified": true,
    "whisperUrl": "<exact current immutable HF pin from Gradle>",
    "receiptSha256": {
      "android-arm64-physical": "<verified physical-device inference evidence digest>",
      "android-x86_64": "<verified actual x86_64 inference evidence digest>"
    }
  }
}
```

For the current owner-authorized release-first exception only, record the
**actual** active endurance seconds (zero if not started), set
`essentialChecksPassed:true`, and include
`"enduranceDeferral":{"status":"owner-deferred-until-after-release","plannedSeconds":14400,"planSha256":"<reviewed post-release plan digest>"}`.
The exact protected environment review must still verify native/essential
checks, signer, commit/tree/version and actual evidence digest. Do not invent
an endurance receipt. Future releases default to completed 14400-second proof
and require a separate reviewed exception for any later deferral.

If the reviewed release has Meeting AI disabled, use `nativeMeeting:false` and
omit `runtime`. The workflow input must agree. The native path is off by default;
preparation and CPU flags execute only after the matching review metadata. This
does not activate a per-device inference receipt, which still requires the real
device's runtime checks. Review actual model, runtime and dependency packaging
rather than fill a placeholder digest. No proof yet means no release.

Dispatch on main only, with `publish:true`, exact version and reviewed native
flag. Missing signing config or missing/mismatched review metadata is a failure.
The runner verifies the signed package and performs real disposable Android 36
emulator install/launch. If a previous Android release exists, it verifies the
previous APK's manifest, installs it and updates in place without uninstalling;
the package install time must be preserved. It validates actual signed APK bytes,
identity, version, and visible UI. This is not physical-device performance QA.

Never add an unrelated GitHub release as the repository-wide latest release:
Android updater clients still read `/releases/latest`. Android uses stable
`notebooks-android-X.Y.Z` and publishes explicitly as latest after exact asset
read-back. A future Mac publication must use `notebooks-macos-X.Y.Z` and explicit
`--latest=false` both at staging and publish/edit, not merely rely on automatic
GitHub latest selection. No Mac publish workflow, store submission, Apple signing
or paid capacity is introduced here.
