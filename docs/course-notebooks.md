# Shared course notebooks

Learn embeds this same pinned web editor from its own origin. The host supplies a course context and optional full sections array through an origin- and source-checked message. The editor calls its own fixed local host-cloud module; credentials are not embedded in the message or URL. Standalone uses the same Library, InkStore, SyncEngine and Drive private file protocol.

Course IDs, day IDs and topic IDs must remain stable across content releases. The notebook ID is `course-` plus the first 128 bits of SHA-256 of UTF-8 `som-course-v1\\0{Google permissionId}\\0{courseId}`. A starter page is `section-` plus the first 128 bits of SHA-256 of `som-course-section-v1\\0{courseId}\\0{dayId}\\0{topicId or empty}`. The identifier sizes respect the existing 135-byte private path limit. Concurrent creation reduces to one document; distinct immutable event IDs preserve each device's work. Bounded course-template events add missing section pages; later manifest edits never overwrite existing headings, annotations or user changes. User-created pages retain their originating course/day/topic context. First section pages cannot be removed; existing ordinary notebooks retain normal page behavior.

Host open message:
```js
{type:'som-notebooks:open',context:{
  courseId, courseTitle, dayId, dayTitle, topicId, topicTitle,
  sourceUrl, conceptIds,
  sections:[{dayId,dayTitle,topicId,topicTitle,sourceUrl,conceptIds}]
}}
```
Optional topic IDs may be omitted for day-level sections. Host receives ready/opened/error and connect requests. Host must clear the editor on sign-out/account change (`som-notebooks:clear`); no token is sent in these messages. The origin must not be shared with untrusted scripts or pages. For authorization, the host presents an explicit user-click Connect Google Drive action and both apps must be registered under the same Google Cloud project and see the same private root. The existing native client IDs and mobile signing fingerprints must be configured before a real cross-device test. No service credentials are included in source.

Every committed ink/object write uses the existing durable IndexedDB transaction and sync outbox. Account-bound notebook IDs and bindings prevent cross-account upload and display. Offline work remains pending until the original verified Drive account reconnects; the app does not automatically send notes from a disconnected account to a newly connected account. A newly created course notebook requires a verified Drive account; normal local notebooks remain supported in standalone. Learn’s embedded library shows ordinary notebooks only if bound to the same current Google Drive account and can create a new ordinary notebook atomically bound to that account. It excludes local-only and other-provider notebooks and PDFs. App deletion is an immutable tombstone, not irreversible cloud file deletion; a deleted template is not silently recreated.

Validation: `node --test tests/course-notebooks.test.mjs` exercises concurrent first opens, all sections, independent pages, local-first ink and typed objects, account isolation, immutable paths, retry and additive reconciliation. `python3 tests/course-notebooks-browser.py` renders the actual shared editor under a same-origin mock Learn host to exercise template creation, navigation, ink persistence and an account switch. The mock fixture does not authenticate with Google; real provider availability, consent and signed devices remain separate release checks.
