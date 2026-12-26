# Society of Mind Notebooks — reMarkable development port

**Experimental branch; not a released or physically verified app.** This
native Qt Quick port has its own directory. Nothing under desktop, mobile,
web, or the existing release workflows is changed. It deliberately targets
the official e-paper Qt stack rather than Electron/WebView.

## Available in this milestone

* Local notebook library, continuous automatic page growth using the previous
  paper type, plain/ruled/grid/dotted paper, pressure-sensitive Learn-style
  pen, highlighter, eraser, undo, direct colour selection.
* Atomic immutable local metadata and WINK ink journal using the same paths
  and full binary Float64 representation as the production app. The native
  reader accepts compressed gzip WINK chunks; the existing web decoder accepts
  the native writer's uncompressed chunks. No writes to stock reMarkable notes.
* Limited-input Google Drive authorization (device client configuration not
  included). Tokens remain in memory; verifies the exact privately owned
  app-created workspace and account before transferring immutable journal
  records. Ordinary notebook subset only: documents with unsupported lock,
  trash, folder, section, object or course semantics fail closed rather than
  being incorrectly edited or disclosed. A new workspace must first be
  created by the current app on another device. No broad Drive access.
* Exact per-device build configuration for rm1, rm2, ferrari, chiappa, tatsu.

## Required before release or merge

- Replace the initial metadata subset with the full production reducers and
  support folder and notebook lock enforcement, sections, meeting transcript
  and summary, typed content and image objects. Verify private sharing and
  account change with a real test account. Implement resume/refresh behavior
  and signed update identity; the current device session signs in again on
  app restart.
- Add an appropriately licensed native PDF engine (the official SDK does not
  include Qt PDF), lazy render/verified PDF originals, PDF annotation and export.
- Verify real panel update cadence, pen tracking, palm rejection, touch
  rotation, physical stylus pressure and performance on **each** model.
  There is no verified audio input on these tablets. Recording/AI belongs
  on the companion Notebooks phone/desktop; synced transcript/summary is
  the tablet experience, not a new local model download.
- Test live Google authorization and two-device conflict handling; configure
  the OAuth client as a **TVs and Limited Input devices** client in the same
  authorized project, and verify access to the existing private root.
- Do not publish experimental binaries, enable developer mode, change the
  stock service, or install packages on a person's tablet as part of CI.

## Reproducible builds

The published SDK matrix is pinned to software **3.29.1.0**, SDK **6.0.112**,
five independent x86_64 Linux host toolchains. Official documentation:
<https://developer.remarkable.com/documentation/sdk>,
<https://developer.remarkable.com/documentation/qt_epaper>,
<https://developer.remarkable.com/links>.

From the repository checkout, with Python 3.11+:

```sh
python3 remarkable/tools/fetch-sdk.py rm2 /tmp/som-sdk-download
python3 remarkable/tools/install-sdk.py rm2 /tmp/som-sdk-download/remarkable-production-image-6.0.112-rm2-public-x86_64-toolchain.sh /tmp/som-rm2-sdk
bash remarkable/tools/sdk-build.sh rm2 /tmp/som-rm2-sdk /tmp/som-rm2-build
python3 remarkable/tools/package-candidate.py rm2 /tmp/som-rm2-build/som-notebooks /tmp/som-candidates
```

Replace rm2 with the exact model in `tools/targets.json` throughout. Each SDK
is checked against a pinned SHA-256 from the official download previously
verified against the server-provided integrity hash. Packages are unsigned
development candidates and not interchangeable across models/firmware.

No tablet is modified during the build. For eventual physical QA, use
official SSH/developer-mode instructions, explicitly select the exact hardware
and verify its software version. The included temporary-session helper
checks the candidate hash and version, then restores the stock app on exit.
It does not install a persistent launcher, flash the device, or change
the operating system. Developer mode on applicable models carries the
manufacturer's stated support/security/warranty implications.

## Tests

`wire-test` and `workspace-test` are native test executables. Cross-compiling
them does not execute them. Run host builds or correctly configured emulation,
and test on devices before release. The production JS fixture
`tests/interoperability.mjs` generates real compressed WINK data:

```sh
node remarkable/tests/interoperability.mjs generate /tmp/fixture.wink
# run the host-native wire-test with fixture and output as arguments
node remarkable/tests/interoperability.mjs verify /tmp/roundtrip.wink
```

OAuth configuration goes in the application data directory
`remarkable/device-oauth.json`, never in the repository. Device client ID
and public-client secret are supplied by the owner, and no user passwords
or access/refresh tokens are bundled.
