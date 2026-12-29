# SoM Notebooks

A standalone local-first handwriting and PDF annotation application for Android, iOS/iPadOS and web, with a native Apple Silicon macOS developer candidate. It is separate from Society of Mind Learn and uses no Learn database, account, or storage service.

**Open source, under the AGPL.** Read it, improve it, fork it, or run your own. Apps to install are at [notebooks.societyofmind.co](https://notebooks.societyofmind.co/download). Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

## Run your own

- **In a browser, without an account:** serve the `web/` folder with any web server, for example `npx serve web`. Notebooks stay in that browser.
- **Android:** `npm ci`, then `npm run build:android` with the Android SDK, and sign it with your own key.
- **Ubuntu:** in `desktop/`, run `npm ci`, then `node node_modules/electron/install.js`, then `npm start`. The AI engines are built separately with `desktop/scripts/build-native.py`.
- **reMarkable:** see [its README](remarkable/README.md).
- **Google Drive sync:** needs your own free Google client, because ours only works for our addresses and apps. [docs/cloud.md](docs/cloud.md) lists the steps.

## Licence

Copyright © 2026 Society of Mind (https://societyofmind.co)

The code is under the [GNU Affero General Public License, version 3](LICENSE) (`AGPL-3.0-only`). You may use, change, share and sell it. If you pass it on, or let others use a changed version over a network, you give them its code under the same licence. It comes without any warranty. Other parts keep their own licences: `web/vendor`, `web/fonts`, `web/meeting-runtime-notices`, `desktop/notices`, `android/app/src/main/assets/licenses`, and the AI models the apps download. The name Notebooks by Society of Mind and its logo are not part of the licence, so give your version its own.

## Run
`npm ci` installs the pinned Capacitor packages. `npm test` runs core unit and mocked provider tests. Serve the `web/` directory on localhost and open it in Chromium to use the web development build. Native builds require the appropriate SDK (see platform release notes in `docs/`).

`npm run sync` copies the shared web layer to native projects; `npm run build:android` and `npm run build:ios` build their respective development targets when Android SDK/Gradle or Xcode are present. Sign with your own developer account for distribution.

## Features

- Create handwriting notebooks with blank, ruled, grid, or dot paper; add, delete and reorder pages.
- Pressure-aware freehand pen, highlighter, stroke eraser and undo; explicit page pan/fit.
- Open PDFs from device storage, connected provider, or **Import from link**. A public PDF is imported byte-for-byte; permitted HTML pages become a text-focused, locally generated, annotatable PDF with headings, lists, tables, links and source date. Preview the copy before saving it locally or to the chosen private storage. No webpage scripts, cookies, external images, or server conversion. The source is unchanged. Android uses its bounded public-only native transport; iOS and web require permitted CORS for HTML. If a page requires authentication, interactive rendering, unsupported writing systems, or exact visual layout, open it in the system browser using your own permitted access, Print > Save as PDF, then Import PDF.
- Export to a standard PDF without modifying source files. Notebook export rasterizes drawn pages, whereas existing PDF export retains the source page content and overlays ink.
- Local-first IndexedDB journals; immutable per-page ink operations and document/page metadata events. No entire PDF binary changes are uploaded when ink changes.
- Optional Google Drive connection (Android, Ubuntu), limited to the files the app makes; once connected, notebooks and meeting recordings are copied to the person's own Drive. A local folder can be chosen instead. Google is the only sign-in on every platform; adapters for Apple sign-in and OneDrive remain in the source, switched off.
- A connected provider's private app-controlled folder is used for annotations and originals; arbitrary folders selected through the system picker must be explicitly confirmed private by the user. No cloud-copy operation is routed through a developer server.

## Configuration and release

The app does not ship a registered OAuth client or signing credentials. Register Google clients for Android, iOS and desktop, then configure the app as described in docs/cloud.md and native release documentation. Google restricted whole-drive scope may require verification before distribution; folder-only OS picker access is a separate mechanism. Apple Files access does not provide full iCloud storage access on Android.

This source includes platform projects, PWA and release workflow preparation, not an assertion of App Store, Play or Mac signing approval. Physical device, live Google account, real cloud folder and store-review tests are **required** before declaring the application ready to ship.

## Privacy

All user notebooks/PDF originals and annotations are held locally or in user-authorized cloud folders. A device copy stays available for offline editing, and cloud sync is optional. User-controlled provider credentials are stored through native secure storage, never embedded in the source. See docs/privacy.md for draft privacy disclosures.

## Study workspace additions
- Five paper styles (plain, ruled, squared, dotted, isometric); change an existing page without changing its identity.
- Pressure-sensitive fine/ballpoint/fountain/pencil/marker/highlighter; color and thickness, stroke and precision eraser, persistent ink undo/redo, lasso move and resize, line/rectangle/ellipse/arrow.
- Editable typed boxes (font, size, color, style, alignment), images and clipboard screenshots, private voice notes, and searchable typed content.
- Page-specific source links, video timestamps, excerpts, PDF page links and PDF-page capture into notebooks. Use the system browser for source pages/video; no embedded third-party content in the privileged native WebView. Android share intake; iOS Files/image import and paste, native share extension remains a release enhancement.
- Optional on-device handwriting transcription, editable Caveat handwriting typeface, original ink preserved. Android language model installation is explicit; iOS OCR quality must be device-tested.
- Folder filters, tags, pinning, PDF text search, direct page jump, and original-preserving annotated PDF export. Voice notes stay in the notebook; PDF export represents them by a labeled placeholder, not embedded media.

Native builds, real account/device checks and store signing/registration are still required; this repository does not contain signed installable binaries.

## Recording and templates
Flat user-defined folders and mixed named sections include handwriting, Meeting/Voice/Lecture/Interview, Task Tracker and Time Tracker. Meeting sections preserve ordinary editable pages; verified local recording/processing, timestamped transcript, partial-recording handling, summary and action evidence use the original private notebook scope. Recording/speech capabilities are gated on verified platform support and the combined model pack; see [recording](MEETING-RECORDING.md), [status](docs/recording-indicator.md) and [sections/folders](docs/sections-folders.md). Actual account/device/AI verification and signed deployment remain release gates. Browser OneDrive and whole-drive OAuth are not enabled; browser Drive.file/Picker needs exact configured origin.

## App updates
Use Library → App updates. Google Play and iOS use their official update mechanisms; a separate direct Android APK channel checks this repository’s public GitHub Releases and can verify/install signed updates with explicit confirmation. See [App updates](docs/app-updates.md) for channel separation, required release configuration and device verification.
