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
    "text": "gemma-4-e4b",
    "whisperUrl": "<exact current immutable HF pin from Gradle>",
    "receiptSha256": {
      "android-arm64-physical": "<verified physical-device inference evidence digest>",
      "android-x86_64": "<verified actual x86_64 inference evidence digest>"
    }
  }
}
```

### The device run is waived for all releases

**On 28 December 2026 the owner waived the device run for every release after 1.0.0**
("Waive for all releases."). `scripts/android-device-waiver.json` records it. With
`ANDROID_QA_ADMISSION_JSON` empty, the workflow asks for no device evidence, says in its log
that no physical device tested the app, and keeps every other check, as described below for
1.0.0. If the variable is set, its evidence is checked in full. Say in the release notes that
no real phone ran the version. Deleting the file asks for the device run again.

### The first version, 1.0.0

**On 27 December 2026 the owner waived the device run for 1.0.0** ("Don't wait on me
for any tests. I will test all 3 after release, anyway I am the only user right now.").
`scripts/android-1.0.0-device-waiver.json` records it. For version 1.0.0 with code 2 the
workflow then needs no `ANDROID_QA_ADMISSION_JSON`, says in its log that no physical
device tested the app, and keeps every other check: `main` only, the exact checkout, the
signer, the unit tests and lint, the native parts, the signed install on an emulator and
the comparison of the published files. That file covers no later version.

The workflow can name an earlier commit of `main` (input `commit`), so that what was
tested is what is released even when `main` has moved on. What follows is the
short run the owner had chosen first; it still works for another version code.

The owner chose one short run on a real phone in place of the four hours, for this
version only. The record of that run is still required, and so is everything else
above. `activeQaSeconds` is then the real length of the run, and this is added:

```json
"phoneRun": {
  "device": "<phone model>",
  "androidVersion": "<version>",
  "memoryGB": 12,
  "testApkSha256": "<digest of the test build that was installed>",
  "passed": ["install", "handwriting", "meeting", "offline", "drive", "local-ai"]
}
```

Fill it in only from what the owner reported after doing it. The steps are in
`docs/phone-run.md`.

## One Android build

Dispatch `android-direct-release.yml` on main. Choose the next version name and
one code above the highest version code on either channel for a new release.
Leave native meetings on for the full app. With `publish` off the signed public
APK and Play AAB are held in one workflow artifact for 30 days. Both use the
requested version and code. Download and retain the pair together with SHA256SUMS.
The workflow verifies both signatures, package identity, target SDK, native
libraries and matching web assets. Run `python3 tests/android-pair.py` locally
to test the comparison. The two update mechanisms intentionally differ.

If the reviewed release has Meeting AI disabled, use `nativeMeeting:false` and
omit `runtime`. The workflow input must agree. The native path is on by default.
Publication checks the matching review metadata or applicable waiver. This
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
