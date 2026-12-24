# Continuous study and Quick Note (draft)

Single-page view remains the default. Document options, and More tools on
compact screens, offer **Continuous pages** and a magnified **Writing window**.
Continuous mode resumes independently per document. It uses one existing
authoritative editable canvas, plus up to eight virtual visible/neighbor
preview slots, with at most two preview tasks. A page becomes writable when
scrolling brings it into focus, or when the learner taps its visible preview.
Preview labels describe the activation step. No pen capture is rebound during
accepted input. A pending geometry change waits for the current stroke to
commit. Original normalized coordinates, page IDs and the durable ink journal
are unchanged. Zoom, horizontal panning, and exact page jump remain available.
The long document's geometry is an array of lightweight dimensions; PDFs
with mixed dimensions refine estimates as pages are loaded, preserving a
stable viewport anchor. Nonactive preview rasters are discarded on scroll or
owner change, and PDF.js page cleanup only runs for nonactive completed preview
work.

Pages navigation provides bounded groups of 40 rows, lazily rendered thumbnails,
bookmarks and editable outline headings. Existing reorder restrictions for
canonical course-template sections remain intact. Bookmarks, page outline
headings, custom paper dimensions and styles use the existing immutable
metadata patch event; old clients ignore optional fields and retain all notes.
Custom paper supports built-in/physical/custom size, orientation, spacing,
margin, background color, and named reusable presets drawn from available
notebooks in the current library. A page's media template may use an explicitly
selected PNG/JPEG or the first page of an explicitly selected PDF (up to 32MiB,
locally rasterized). The locked paper background reuses the existing hashed
image asset model and normal cloud sync. It is rendered before editable objects
and ink, never occupies object-placement capacity, and export uses the
physical page size and existing object/annotation fidelity. Concurrent paper
background choices are last-writer-wins; nonselected immutable asset events
remain history, not visible overlays. Paper changes preserve normalized
positions, so a different aspect ratio may scale existing content. Old clients
may render imported paper as ordinary page images; release compatible clients
together. No uploaded paper is sent to an external inference service.

Writing window magnifies the actual page (no second editor/ink store), offers
line step controls and optional right-edge auto-advance; this is a focused
magnified writing view, not a claim of matching Goodnotes' exact UI.
Pen start and single committed append no longer repaint all old vectors when
the exact prior visible identity and new durable appended stroke are proven.
Concurrent or reordered input still uses full deterministic repaint.

**Quick note** is an explicit library action. It creates a ruled ordinary
notebook and opens it, using a verified connected account when unambiguous,
otherwise local mode or an explicit destination chooser. Embedded Learn uses
only its verified Google Drive account; without it, no note is created.
Native launcher requests come from the installed app's deliberate shortcut
queue, not arbitrary browser URLs. A request receipt and notebook metadata
commit atomically so a repeated native/host request reopens that same note,
without crossing account bindings. Current edits are not interrupted. Native
launcher integration and membership authorization are integrated separately.

Tests: `node --test tests/continuous-pages.test.mjs`, and real Chromium
`tests/continuous-pages-browser.py` (1000-page mixed paper + real pointer),
`tests/continuous-pdf-browser.py` (300 mixed orientation PDF desktop/phone),
`tests/paper-quick-browser.py` (actual image/PDF templates, reuse/export,
explicit offline Quick Note), `tests/embedded-quick-browser.py` (account
isolation and stable request). Native smoke helper is prepared for the
combined QA harness. Actual physical stylus latency, real cloud OAuth, native
installer/shortcut UX and full four-hour integrated testing remain distinct
release gates.
