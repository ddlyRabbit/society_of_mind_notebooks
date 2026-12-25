# Android selected-folder portability and scoped audio cleanup

The Android bridge uses the same portable marker and immutable audio object
protocol as the Apple native Files adapter. The opaque encrypted Android SAF
token is still the local filesystem authorization, **not** the shared account
identity. The stable selected-root marker is exactly
`.som-notebooks-workspace-v1.json`, UTF-8 canonical
`{"schema":1,"id":"<lowercase UUID>"}`, whose workspace identity is the
lowercase SHA-256 of UTF-8 `som-native-folder-v1:<uuid>`.

* `resolveFolderIdentity({token,create:false})` returns portable identity,
  legacy, or missing; the explicit creation action must be user approved.
  A root containing `somws~` objects without a marker is legacy, never
  automatically migrated/adopted as a new portable account. A marker
  conflict copy, malformed bytes or incomplete provider listing is refused.
* Android's documented [Storage Access Framework](https://developer.android.com/reference/android/provider/DocumentsContract)
  `createDocument` can rename a requested filename on collision; it is not
  a distributed cloud compare-and-set. The bridge checks that no legacy or
  marker data exists, requires a fresh returned document ID and exact
  filename, writes only that observed fresh document, and verifies unique
  canonical marker bytes again. It refuses conflicts rather than replacing
  an existing marker. Providers that hide the marker or return incomplete
  listings are not supported as portable workspaces. An external sync race
  can create conflicting copies; subsequent operations fail closed.
* Portable generic list/read/write/open-file/transfer-commit accepts expected
  `workspaceId`. It checks marker before and after operations. Root private
  listing uses strict direct child query and refuses provider loading/error
  cursor extras; no false empty inventory. Physical `somws~` immutable
  writes hash the incoming bytes and existing content, never truncate a
  conflicting file, and require exact new filename/content after writing.
  Generic legacy user file operations are preserved; the identity marker
  name itself is reserved and can't be overwritten via ordinary file writes.
* `deletePrivateAudioSession({token,workspaceId,scope,id})` requires the exact
  bound selected root plus one verified immutable tombstone named
  `somws~r~<scope>~<id>~deleted.json~<SHA>`, with canonical UTF-8
  `{"schema":1,"scope":"<64hex>","id":"<uuid>","deleted":true}`.
  It considers only exact direct regular file candidates
  `somws~r~<scope>~<id>~<four-digit index>.bin~<SHA>`, index 0–4095,
  <=2 MiB, and verifies all matching candidate digests before first
  deletion. Duplicate index, conflict copy, invalid size/data or invalid
  tombstone stops the operation. Each removal revalidates root, tombstone,
  direct-child identity and exact candidate digest. Tombstone, notebook
  metadata, transcript, summary, PDFs, unrelated folders and other scopes
  are retained. Repeating completed cleanup returns `deleted:0`. Provider
  errors/peer races keep the tombstone and mark cleanup pending. An external
  provider controls actual deletion/sync; no promise of atomic multi-file
  removal, cloud backup erasure, or instant deletion on disconnected peers.
* Only the already user-selected SAF tree is used. No new Android storage
  permissions, arbitrary file paths, whole-drive traversal, cloud credentials,
  generic deletion method, or migration job. Direct child documents are
  re-enumerated before physical deletion to avoid stale moved URI access.
  This deliberately favors scoped deletion accuracy over large-root
  deletion latency; real cloud provider/large workspace performance needs
  native device testing.

## Evidence

Pure Java fixture `NativeFolderProtocolFixture.verifyAll()` exercised with
actual Temurin JDK 21 and passed canonical shared SHA, repeat token identity,
separate workspace rejection, legacy refusal, malformed/conflicted/partial
list denial, tombstone required, wrong root refusal, exact two-chunk delete,
unrelated note/PDF/other scope/session retention, corrupt/duplicate/oversize/
virtual-object refusal, and idempotent peer/provider retry. It also has a
JUnit wrapper for native CI. The Android-specific `NativeSafTree` adapter
compiled against the official Android SDK API36 r02 `android.jar` and the
official AndroidX DocumentFile 1.1.0 classes. The app bridge/SAF interaction
still requires actual Android CI and disposable provider/emulator/physical
device testing; these host fixtures are not a claim of real cloud behavior.
