# Handwriting cleanup and local OCR

- Notebooks passes only the selected stroke geometry to Android's on-device Google Digital Ink Recognition SDK. The app does not send PDF pages, typed text, images, provider access tokens or recognition results to the SDK's remote services. The optional language model is installed only after the user chooses to download it; Google documents approximately 20 MB per language and SDK diagnostics/metrics that need disclosure.
- iOS uses Apple's on-device Vision text recognition on a bounded bitmap of selected strokes only (not the PDF underlying the ink). It is image OCR, not a digital-ink recognizer; complex cursive, equations, tables, diagrams and irregular multi-column layouts may be inaccurate. Native availability/language support is checked at runtime. No handwriting OCR is claimed in a browser; manual transcription is offered.
- Model results are suggestions, not silent edits. Users should select a few lines at a time, correct the suggested transcription, and insert it as editable text. Original vector ink remains unchanged unless the user deliberately erases it. Old stroke records have no point timestamps; Android uses ML Kit's timestamp-free input overload and preserves stroke order. Recently moved/partially erased strokes may have an order different from how they were originally written.
- The handwritten font is Caveat, bundled regular and bold weights from the installed font distribution with its original SIL Open Font License 1.1 text. No web font service is used.

Primary platform references:
- [Android Digital Ink Recognition](https://developers.google.com/ml-kit/vision/digital-ink-recognition/android)
- [ML Kit privacy and terms](https://developers.google.com/ml-kit/terms)
- [Google Play data disclosure for ML Kit](https://developers.google.com/ml-kit/android-data-disclosure)
- [Apple Vision local text recognition](https://developer.apple.com/documentation/vision/recognizing-text-in-images)

JS tests exercise geometry, size guards, explicit model install, unsupported/empty results and non-mutation of the original strokes. Native compilation, first model installation, recognition accuracy, offline real-device operation with S Pen/Apple Pencil and store disclosure review are release gates, not yet verified. Include handwritten samples (print, cursive and mixed writing), no-recognition cases, repeated model downloads and airplane mode after installation.
