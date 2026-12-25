# Notebook folders and sections

Folders classify notebooks and PDFs within one storage account. Folder IDs remain stable when renamed. Removing a folder returns its documents to Unfiled, without deleting the originals. Individual and bulk moves never transfer documents across accounts. Folder metadata uses immutable, versioned, content-verified events in the private provider's catalog; the local cache follows the same account scope.

Notebook sections may mix handwriting and structured templates. Each section retains regular pages; adding the first template reuses an untouched placeholder page. Existing marks, typed objects, references and page history are not overwritten. Canonical Learn course/day/topic identity remains unchanged. Old clients may ignore the additive section extension; ordinary pages and existing content remain in the notebook. New clients can recover an ordinary section that has records but no surviving page.

Record edits use stable IDs, deletion-wins tombstones and optional revision comparison. The template editor must authorize changes against the same account, selected section and lock state. Embedded Learn exposes the shared template metadata, but recording and speech-model downloads are standalone only. Section names and textual records are locally searchable and navigate to the section page. PDF export appends printable structured records; editable archives retain section records and original verified cached meeting chunks unless the user explicitly opts out. Audio omission is labelled and does not remove notes or transcripts.

The browser tests exercise the actual application entry point with local fixtures. Real cloud-provider authorization and physical-device interactions must be verified separately before release.
