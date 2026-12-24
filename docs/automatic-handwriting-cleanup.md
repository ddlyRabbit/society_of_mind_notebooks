# Automatic current-page handwriting cleanup (follow-up, not released)

Native local-only recognition uses Apple Vision normalized confidence or Google ML Kit Digital Ink candidate scores where available. Unknown/low-confidence regions and equation-like results remain visibly handwritten. Browser OCR is intentionally unavailable until an explicitly licensed local model is independently verified; no ambiguous TrOCR model or model weights are included.

The cleaned view is a backwards-compatible ordinary text object with optional normalized cleanup lines and their exact immutable source stroke IDs. Original vectors are not deleted or modified. A line is rendered as cleaned handwriting only while all referenced source IDs remain live; concurrent erasure reveals surviving original strokes and never resurrects erased ink. Older clients retain the original ink and may additionally show ordinary fallback text. Deterministic source-set IDs and tombstone generations avoid duplicate same-source cleanup. Restore and undo are durable metadata operations. Inline correction of projected text is intentionally unavailable: restore and use ordinary manual transcription instead. No new object-patch keys are emitted, so older clients can continue to synchronize. Restore removes only cleanup projections, never ink.

The Clean page button runs automatic page-wide recognition without requiring manual entry/review. Model download consent is one-time; an unsupported browser/device or unconfident result leaves ink unchanged. Manual transcription remains separately available. No notes are sent to remote inference or model download endpoints.

Synthetic test inputs only; real handwriting/model quality and native runtime tests remain release gates.
