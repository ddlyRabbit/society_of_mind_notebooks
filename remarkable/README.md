# Society of Mind Notebooks — reMarkable development port

**Experimental branch; not a released or physically verified app.** This
native Qt Quick port is isolated under `remarkable/`. Desktop, mobile, web,
and existing release workflows are not changed. It uses the official
e-paper Qt stack, not Electron or a tablet browser.

## Portable USB installers

Read [START-HERE.txt](installer/START-HERE.txt) for connection, permissions,
host keys, repair and removal. The Actions artifact **Notebooks-USB-test-kits**
contains four self-contained ZIPs for Apple silicon, Intel Mac, Windows x64
and Ubuntu x64. These unsigned preview kits carry both exact model builds.
Test only with backed-up hardware. They cannot fetch updates or replace a
newer stable installation. The graphical installer opens a local browser wizard on a random
loopback port. No command-line menu or system SSH client is required.
A random per-launch token, exact Host and Origin checks protect local actions.
The embedded SSH client verifies the fixed USB endpoint before authentication,
checks existing known_hosts on first use, asking the tablet for a key of the type
saved there, and pins each confirmed fingerprint in the user config directory.
Any other identity at that address is refused until the person confirms it on a
page of its own. It supports tablet passwords, not SSH key files.
The setup server exits on Finish or after ten idle minutes. Never put tablet passwords
or private keys in GitHub.

The installer checks the machine and VERSION_ID before any write. It stages
only program files in /home/root/.som-app. A transient systemd session stops
xochitl after launch and ExecStopPost requests its return on exit or crash.
Install and repair require at least 15% battery. When sysfs cannot report a
level, the user must confirm the charge manually. The tablet checks before staging.
A drop below 15% during transfer does not interrupt installation. A setup-pending file allows
reconnection and prevents USB launch from substituting for a shortcut test.
**Enable shortcut** registers the required on-device shortcut. The stock interface still
starts normally. Create, open and close a blank **Open Notebooks** notebook
in the stock library first. The helper binds its document ID and listens for
metadata changes through inotify. Open the shortcut and hold two fingers for
one second, then lift within six seconds. A recent lastOpened change and a
fresh two-contact hold and release are both required. The helper uses
EVIOCGMTSLOTS only during confirmation. It never writes stock documents.

Check launch verifies that the helper and the shortcut-started Notebooks
service are active and the stock UI has stopped before clearing setup-pending.
Cancel leaves setup incomplete. Recovery and removal remain accessible.

The separate som-shortcut.service is enabled under /etc/systemd/system when
writable. On read-only systems it uses /run/systemd/system until reboot.
**Disable shortcut** removes the service. **Remove Notebooks** also removes program files. Exit
returns to the built-in interface. **Return to reMarkable** requests the same recovery.
Recheck after firmware changes. Test the timing of lastOpened writes, touch
slots, lock screen, idle power and return from sleep on both models. Verify the
service path, OS identifiers, SSH prompts, display and stock recovery on each
physical model before enabling releases.

### Stable releases

Leave REMARKABLE_RELEASE_ENABLED unset until device acceptance. A maintainer
must generate a persistent 32-byte random signing seed offline, back it up
securely and configure its base64 encoding as the Actions secret
REMARKABLE_SIGNING_SEED. For example, pipe `openssl rand -base64 32` directly
to `gh secret set REMARKABLE_SIGNING_SEED` once from the repository. Never
commit the seed. Rotating this key requires replacing existing USB tools and
tablet launchers. Set the repository variable REMARKABLE_RELEASE_ENABLED to
`true` only after acceptance. The next relevant push to main, or a manual run of
the workflow on main, runs five SDK builds, host regressions, USB tests and native startup smoke tests before
publishing remarkable-v1.0.RUN_NUMBER. A failed or superseded build must
never advance the channel. Check the release and channel separately after
an interrupted publication. Keep GitHub release immutability disabled for
the mutable remarkable-channel prerelease.

Stable installers verify the Ed25519 signature on remarkable-channel/stable.json
and the signed SHA-256 digests of the model and launcher before transfer.
The tablet library's Update action exits the UI, checks the same channel,
and restarts against the selected app. The previous executable remains for
rollback on abnormal exit. USB repair refreshes the launcher. Installer ZIP
digests are also in the signed index. This does not provide Apple notarization
or Windows Authenticode. Validate fresh install, interrupted transfer, offline
launch, updates, rollback, uninstall, reboot, and restoration on real tablets.

## Using the tablet interface

### Screen lock

Tap the lock icon in the library footer to set and confirm a six-digit
Notebooks PIN. It is off by default. Choose a timeout of 1, 5 (default),
15 or 30 minutes, or tap **Lock now**. The current PIN is required to
change the timeout, replace the PIN or turn it off. There is no PIN recovery.
This is a local screen lock. It does not encrypt notes, protect against
administrator access or replace the tablet’s stock PIN.

The verifier and retry count live in the app data directory outside every
synced library. After five wrong attempts the keypad pauses for 30 seconds.
Further failures double the delay up to eight minutes. Relaunching the app
restarts the delay.

On the tablet, the app handles power keys and system sleep notifications,
and checks for a suspended clock before input. It asks login1 to delay
sleep briefly while the display clears when available. An opaque black
frame precedes the white lock screen. Without a PIN, tap **Continue**.
On systems without a pre-sleep notification, the wake check can only
cover the page once the app runs again. Check both tablets with an open
notebook and dialog, power button and automatic suspend, residual ink,
Marker input, relaunch and return to the stock interface before relying
on the lock for privacy.

### Library and editor

The library shows folders beside documents. On narrow screens, tap the folder
icon to switch folders. Search covers notebooks and sections across folders.
Use the sort control to order the results by name, creation date or modification date.

The editor keeps drawing tools in one row. Tap the ink swatch for named colours,
**+** for text, images and meeting sections, or the page control for navigation,
paper style and PDF export. Tap the title (the three dots on narrow screens)
to rename a notebook. The expand icon hides the toolbar. The small arrow in
the top right restores it. The page stays at full width in both modes.

With Pen active, tap it again or tap the ink colour to choose **Pencil**.
Hold the tip upright to write. Lean it over for a wider, softer edge and
press harder for a broader dark core. Switch to the eraser and back to
resume the same tool. Pens without tilt data still respond to pressure.

Each shaded stroke is a single undoable vector. WINK v1 stores the usual
x, y and pressure samples plus an optional `pencilTilt` metadata array.
Each entry is an integer percentage of lean from 0 to 100, independent of
screen rotation. Updated companion apps can display, erase and export it.
Older readers see a regular pressure-sensitive pencil and may lose the
shading if they rewrite the stroke. Tilt is captured on reMarkable and in the
phone and tablet layout of the other apps (`penLean` in `web/src/ink.js`).

Picking a pattern changes the whole notebook, including pages added later.
It preserves the selected page’s dimensions, spacing, margins and tint. Like
the web picker, it replaces an image background with the selected pattern.
It does not change a PDF original.

A typed note is as tall as its words. What does not fit on its page goes on to
the next one, as in the other apps, and a page is added when the next one is in
use. On a PDF, where no page can be added, the app says that the end is not shown.

Swipe left with one finger for the next page, or right for the previous page.
A left swipe on the last editable notebook sheet creates one more sheet with
the current paper style. PDFs stay within their original page count. Drag up
or down for continuous scrolling. Both gestures also work in focus mode.

## Google Drive sign-in

Configure the limited-input Google client below. Tap **Accounts** in the library
footer, then **Sign in**. You can also sync or disconnect here. To sign in,
scan the QR or open the displayed URL on a phone. Enter the displayed code
on Google's page. The QR is generated locally from the returned verification
URL alone. It contains no tokens. The encoder in `qml/qr.mjs` is the MIT
licensed `encode` export of uqr 0.1.3 bundled for ES2017.

After account and private-root verification, the app saves the refresh grant
and namespace with OpenSSL AES-256-GCM. The OAuth client ID is authenticated
with the record. A random key lives in a separate owner-only directory under
the app config location. Both the key and ciphertext are local files outside
the sync journal. Anyone who can read both files can recover the grant.
There is no hardware-backed keystore guarantee. Use only on a trusted device.
The access token stays in memory.

On restart the last verified account cache is available offline. Sync checks
the Google account and private root before transferring files. Temporary
network errors retain the session. Cancel stops a transfer. Disconnect removes
the local grant and restores the local workspace. A revoked grant detected
on refresh requires a new sign-in. A session-only warning indicates a missing
refresh grant or a storage failure.

## Implemented

* Local notebook library, folders, folder creation/rename/move, folder password
  verification, continuous pages with prior paper type, pressure-sensitive
  Learn-style pen, highlighter, stroke eraser, undo, direct colours and global notebook/section search. Locked
  notebook manifests are concealed until unlocked on a supported companion.
* Atomic immutable metadata and WINK ink journals compatible with the existing
  Notebooks app. Compressed immutable page ink batches are uploaded without duplicate operation IDs. The actual production JS reducers are bundled at build time
  into Qt's native JS engine. No separate metadata schema is maintained.
  Notebook/folder locks, trash, page identities, objects and mixed sections
  reduce using the same production code. Corrupt or unsupported data fails
  closed. Canonical privately enrolled Learn PDFs are not exposed by this port.
* Lazy, native PDFium rendering using the PDFium library shipped in the exact
  official SDK. Verified immutable original PDF imports, per-page ink linked
  to the original hash, vector PDF ink export (including rotated pages),
  typed/image layers, and notebook PDF export with meeting transcript/summary.
  Exports never overwrite originals. Rendering and page ink are bounded for
  older tablet memory. The app does not write stock reMarkable notes.
* Direct read-only Linux Marker digitizer adapter with four-point on-device calibration, pressure, optional tilt and eraser events, plus normal Qt-pointer fallback. Input is scoped to the foreground app; no keyboard recording or OS-wide input injection. A real-device calibration and palm-rejection test remain necessary. Native Marker frames bypass Qt duplicate tablet events. New touch contacts are suppressed while the Marker is in proximity; page scrolling is disabled during proximity/contact. The live stroke uses an incrementally growing 128px-tiled raster, dirty-rectangle updates and an append-only settled page cache; no full-stroke reconstruction per point. Original pressure samples and canonical final vector renderer are retained, including PDF export. If preview allocation fails, the exact vector renderer is used instead.
* Meeting sections display combined transcript and the newest summary with
  Key points, Action items and Open questions. The tablet and its PDF exports
  resolve transcript names from the meeting roster. Suggested titles and
  participants fill only untouched fields. Recording and inference take
  place on the connected companion app; no speech models on the e-paper device.
* Limited-input Google Drive device authorization, exact private root/account
  verification, account-specific immutable journal, local adoption with
  recovery staging, folder records, content hash verification, lazy ordinary
  PDF originals and resumable upload sessions. No broad Drive access. Automatic sync runs when the library is visible, avoiding interruption of active writing. A new
  workspace must first be created in the current app on another device.
  The tablet restores its encrypted sign-in on launch.

## Verification and remaining gates

* The official initial build and standalone CI passed **all five** targets
  (rm1, rm2, ferrari, chiappa, tatsu). The expanded native port also compiled
  against all five exact SDKs from a frozen source snapshot.
* Actual host Qt tests passed production WINK and reducer interoperability,
  offline persistence, password-gated folder access, typed/meeting section
  projection, ordinary PDF reading, and rotated PDF vector annotation export
  preserving the original. The offscreen Qt UI opened both a notebook and a
  real PDF and persisted test ink. It also replays touchscreen page turns and vertical drags.
* Native host ink preview regression uses 1,200 pressure samples and 300
  full-page CPU paints on a 1404×1872 canvas with 300 settled prior strokes.
  It checks byte-exact committed rendering, cancellation and marker opacity.
  Set `SOM_MEASURE_TURNS=1` when running `tools/test-host-ui.sh` to time
  40 alternating page turns in each of a notebook and a local two-page PDF.
  This measures release to the first Qt frame signal at 768×1024 offscreen.
  The same switch times 200 simulated pen lifts with 60 samples per stroke.
  This includes validation, durable storage and delivery to the canvas. It
  ends before the display refresh. It also checks the live stroke list
  against a complete replay and repeats that check after undo.
  None of these timings measures physical pen-to-panel latency.
* For a stock-app comparison, use the same tablet, firmware, pen, paper,
  document, brightness and power mode. Alternate app order. Capture both
  the tip and screen at 240 fps or faster. For at least 30 strokes per app,
  count frames from contact to the first visible ink. Separately measure
  finger release to the first new page content and to settled refresh.
  Report median and p95 in milliseconds, camera frame interval, failed turns
  and accidental marks. Repeat with a dense page and a cached multipage PDF.
* The simulated Google provider fixture exercised scoped adoption, account identity and root mismatch, disconnect during upload, lazy PDF download, duplicate-ink batch retry, and preservation of local ink. This is not live authorization.
* These are host and cross-build checks, **not physical-device results**.
  Verify actual panel update cadence, pen mapping/pressure, palm rejection,
  performance, touch and keyboard orientation on each model.
* A real limited-input Google client in the same project, test account, and
  two-device interoperability check are required before production use.
  Live Google sign-in is not yet verified. The client credentials are not
  included in this repository. Check local key protection on each model.
* Native device launcher/installation and a signed, atomic updater require
  verification on real hardware. The temporary session helper is a developer
  testing tool only, not a permanent launcher or consumer installer.
* Do not publish experimental binaries, enable developer mode, change a stock
  service, or install packages on a person's tablet as part of CI.

## Reproducible builds

The SDK matrix targets software **3.29.1.0**, SDK **6.0.112**, five independent
x86_64 Linux host toolchains. Official documentation:
<https://developer.remarkable.com/documentation/sdk>,
<https://developer.remarkable.com/documentation/qt_epaper>,
<https://developer.remarkable.com/links>.

From the repository checkout, with Python 3.11+ and Node 22:

```sh
python3 remarkable/tools/fetch-sdk.py rm2 /tmp/som-sdk-download
python3 remarkable/tools/install-sdk.py rm2 /tmp/som-sdk-download/remarkable-production-image-6.0.112-rm2-public-x86_64-toolchain.sh /tmp/som-rm2-sdk
bash remarkable/tools/sdk-build.sh rm2 /tmp/som-rm2-sdk /tmp/som-rm2-build
python3 remarkable/tools/package-candidate.py rm2 /tmp/som-rm2-build/som-notebooks /tmp/som-candidates
```

Replace rm2 with the exact model in `tools/targets.json` throughout. Each SDK
is checked against a pinned SHA-256 from the official download previously
verified against the server-provided integrity hash. The package contains
the application executable, not a replacement for the tablet's SDK/system
libraries. The build-specific checksum and model proof must match the package manifest. Packages are unsigned development candidates and not interchangeable
across models/firmware. Confirm the PDFium ABI and stock firmware version
during physical QA.

No tablet is modified during the build. For eventual physical QA, use
official SSH/developer-mode instructions, explicitly select the exact hardware
and verify its software version. The temporary-session helper checks candidate
hash and version, then restores the stock app on exit. It does not install a
persistent launcher, flash the device, or change the operating system.
Developer mode on applicable models carries the manufacturer's stated
support/security/warranty implications. On Paper Pro, Paper Pro Move and
Paper Pure, enabling Developer Mode factory-resets the tablet and loses
unsynced documents. Use a spare/already-prepared device, confirm actual
model and Settings software version, and check stock UI/sync recovery. The
reported internal OS version can differ from the published SDK version; the
temporary helper must be validated on physical hardware before distribution.

## Tests

`tools/test-tablet.sh` starts the exact program that is packaged with the
libraries of that model's own software, on an emulated processor
(`qemu-user-static`), and runs the typed note, extra space and screen tests
there. CI does this for every model before packaging. It matters because the
tablet's Qt is built without accessibility: a screen that names `Accessible`
loads on a computer and not on a tablet. The paper screen, the Marker and the
touch panel are not emulated and need a real tablet.

```sh
bash remarkable/tools/test-tablet.sh rm2 /tmp/som-rm2-sdk /tmp/som-rm2-build
```

The host test
script executes real Qt Core/Gui/QML model and PDF tests. The pinned host
PDFium wheel is a test-only dependency, never shipped to the device.

```sh
bash remarkable/tools/test-host-sdk.sh /tmp/som-rm2-sdk /tmp/som-host-tests
bash remarkable/tools/test-host-ui.sh /tmp/som-rm2-sdk /tmp/som-host-tests
```

Builds from `main` carry the Google client from the Actions secret
GOOGLE_TABLET_CLIENT_JSON (type "TVs and Limited Input devices", in the same
Google project as the other Notebooks apps). A `remarkable/device-oauth.json`
in the application data directory on the tablet is used instead when present.
Neither belongs in the repository. No user passwords or tokens are bundled.
