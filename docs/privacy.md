# SoM Notebooks privacy notice — release draft

This application helps you create handwritten notebooks and privately annotate PDFs. It does not require an account with Society of Mind, operate an annotation server, collect advertising identifiers, sell personal information, or send diagnostic telemetry to a developer-operated endpoint.

## Data and storage
Document files, titles, handwriting, typed text, inserted images, voice notes, saved source references, annotations, page order and local sync records are stored on your device so you can work offline. Connecting a supported storage provider allows the app to keep private copies and sync changes in your own account. Google Drive and Microsoft OneDrive account identifiers are used to prevent one account's files from being synced into a different account. Provider authorization credentials are stored through the device's secure storage. System folder access is limited by permissions granted through its file picker; if you choose a shared system folder, other users with that folder's permissions may have access. Use a private folder for annotation data.

The app does not modify a source PDF. An exported annotated PDF is a separate file which you control. For cloud-synced notebooks, deletion records are synchronized to prevent deleted pages and documents from reappearing; immutable archive files may remain in your provider storage and can be removed there when you no longer need them. Disconnecting a provider stops future synchronization but does not automatically delete existing files from your account.

When you paste a public PDF URL, the app requests the file directly from the origin and follows validated redirects. The originating website may see your device network address, user agent and any relevant request information. The app does not log in to that website or use its cookies to fetch the file. The destination is the device or user-selected private storage.

## Third-party services
If you connect Google Drive, Microsoft OneDrive or an iCloud Drive/Files location, your provider processes authorization and the files you save in your own account under its own terms. You can disconnect storage in the app and revoke access in the provider account's security settings. Network connectivity is needed to import a web PDF or synchronize.

## Optional handwriting recognition
When requested, handwriting cleanup recognizes selected strokes on the device and lets you review an editable transcription. Android uses Google ML Kit Digital Ink Recognition and can download an optional language model from Google after you choose to install it. Google says the ML Kit input (the strokes) and recognition output are not transmitted to its servers; the SDK may contact Google for model updates and send performance, usage and diagnostic metrics as described in the [ML Kit Terms & Privacy](https://developers.google.com/ml-kit/terms) and [Play data disclosure guidance](https://developers.google.com/ml-kit/android-data-disclosure). iOS uses Apple Vision image recognition locally. Recognition is optional; you can type your own transcription without installing a model. The handwritten font is bundled locally and does not require requesting a remote font.

## Microphone and study links
Voice recording requires an explicit tap and microphone access. Recordings are stored locally and, if enabled, in your selected cloud storage. Recording stops on close or timeout; there is no background recording. Source links open in the system browser; the external site handles subsequent requests under its own terms.

## Your choices
You can use Notebooks offline without connecting an account. You can export PDFs at any time. Removing app data or uninstalling removes local copies, subject to your device's backup configuration; make sure unsynced documents are exported or backed up first. Cloud copies are managed in the connected provider account or selected folder. For iCloud Drive, Android support is not offered.

## Contact and effective date
Before public release, the publisher must set an effective date, a working support/privacy contact or support page, and confirm the final platform privacy disclosures, privacy manifest and data safety questionnaire reflect the shipped binary and the provider SDKs. This draft is not yet a published privacy policy.

## Optional Society of Mind account
The shared Learn/Notebooks identity service receives a provider identifier and limited display metadata, and membership receipt/status when purchased. It is separate from storage provider access; no notebook content travels through it. Delete the shared account in Account settings or at https://learn.societyofmind.co/account/delete/. User-owned cloud provider files are not deleted. Cancel subscriptions in your store separately; required financial records may be retained. Support: https://learn.societyofmind.co/support/.
