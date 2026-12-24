# Private document storage and synchronization

The app works offline without creating an app account. The user's mobile app sandbox stores the document library, cached original PDF bytes, and the append-only annotation journal in IndexedDB. The cloud destination is optional and explicit per document. Credentials are stored by the native provider bridge, not in the document manifest. No app-hosted user-data service or storage database is used.

## Cloud paths and document identity

A notebook gets a stable random document ID and stable random page IDs; reordering pages never changes their annotation identity. A PDF gets its own document ID and SHA-256 content hash. Its annotation key is the document ID plus the original PDF hash; reimporting a changed PDF is a different document. We do not edit originals. The native reader exports a separate annotated PDF on demand.

Cloud storage is an app-created private folder for Google Drive or OneDrive; the user may explicitly select a dedicated unshared folder through the OS picker instead. The OS picker cannot prove that a user's own folder or its ancestors aren't shared; the UI must describe that limitation and require user confirmation. Never save marks into the folder of an arbitrary imported PDF by default. Folder access and app-folder OAuth have different semantics; see the cloud adapter documentation.

Logical immutable cloud paths:

* `p/<documentId>/<originalSHA256>.pdf` – verified original PDF copy, uploaded before new document metadata; originals are downloaded lazily when a remote document opens.
* `m/<documentId>/<eventId>.json` – create, title change, page-add, page-move, page-delete or document-delete metadata event.
* `i/<documentId>/<pageId>/<chunkHashPrefix>.bin` – immutable compressed operations for one page, as encoded by the ink store. Full SHA-256 is also represented by the physical filename and checked at download. Native storage uses safe flat content-addressed filenames.

A local destination binding stores the exact connected provider/account ID or native folder token identity. Binding never silently switches if another account signs into the same provider. New devices discover documents in their connected private app folder, not all files on the drive. Rebinding an existing document to another account is rejected; export a separate copy if desired. Local cache remains available to the device owner after disconnect.

## Sync and consistency

The local metadata and operation journals are durable. Cloud uploads create immutable entries; the engine marks local ink operations synced only after the provider accepts them. Failure and retry preserve pending operations, and re-uploading the same content is idempotent. Metadata events sort deterministically by logical clock and event ID. Page deletion is a tombstone that wins over later page moves; document deletion hides the document from the library (including other devices) without destroying its immutable source bytes/history. If two users delete the last two pages concurrently, the merged notebook may contain no pages; users may add a fresh page.

Each sync inventories all private entries once and compares local state. New metadata and ink entries are downloaded with bounded parallelism and integrity-checked; known entries are skipped. Only pending page operations are uploaded, in chunks of up to 64 operations with a size budget; a cloud PDF whose bytes are not cached is downloaded on demand, not as part of the inventory scan. The UI saves pen strokes immediately and can run sync in the background, with no dependency on cloud connectivity for rendering. A half-published remote document waits for the create event; it does not block all documents. Concurrent file-path conflicts with differing content fail closed. Cloud operations are limited to the account binding captured at the start of the sync; token refresh cannot migrate data between accounts.

This implementation does not yet compact old immutable history. The user's own storage quota applies; deletion uses tombstones, not permanent reclamation. Very large libraries should eventually use a provider-side manifest checkpoint with verified history compaction, but no incremental operation may be removed until durable remote replacement and cross-device conflict safety are implemented and tested.

## URL PDF imports

The mobile bridge fetches a public HTTPS URL on the device, using bounded 1 MiB bridge transfers rather than a giant base64 value. A full PDF byte array is still allocated for rendering and export, and very large PDFs can exceed memory on low-end devices. It validates redirects/network targets, size and PDF signature (native implementation details are documented separately). The web fallback omits credentials and referrer, rejects redirects and IP/private hostnames, streams with a 200 MiB maximum, and works only if the source permits browser CORS. The UI additionally parses the PDF via PDF.js before creating a document. No download proxy. A source that disallows direct fetching is imported after the user saves the PDF locally. The private cloud copy is made after the user chooses a destination.

## Tests

`npm test` includes deterministic event reducers, URL rejects, fake-IndexedDB two-device sync/recovery tests, and optional real browser IndexedDB tests. Set `CHROMIUM_EXECUTABLE` to a Chromium binary and install Playwright to run the browser test. Fixtures verify document propagation, notebook page merges, PDF integrity/lazy download, operation delivery, account isolation, native-folder confirmation/tombstones, one inventory scan and retry persistence. These tests simulate cloud providers; live account OAuth, physical devices, and provider permission behavior must still be verified before public release.
