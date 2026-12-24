# SoM Notebooks privacy notice — release draft

This application helps you create handwritten notebooks and privately annotate PDFs. It does not require an account with Society of Mind to read or export your own files, operate an annotation server, collect advertising identifiers, sell personal information, or send diagnostic telemetry to a developer-operated endpoint.

## Data and storage
Document files, titles, handwriting, typed text, inserted images, voice notes, saved source references, annotations, page order and local sync records are stored on your device so you can work offline. Connecting a supported storage provider allows the app to keep private copies and sync changes in your own account. Google Drive and Microsoft OneDrive account identifiers are used to prevent one account's files from being synced into a different account. Provider authorization credentials are stored through the device's secure storage. System folder access is limited by permissions granted through its file picker; if you choose a shared system folder, other users with that folder's permissions may have access. Use a private folder for annotation data.

The app does not modify a source PDF. An exported annotated PDF is a separate file which you control. For cloud-synced notebooks, deletion records are synchronized to prevent deleted pages and documents from reappearing; immutable archive files may remain in your provider storage and can be removed there when you no longer need them. Disconnecting a provider stops future synchronization but does not automatically delete existing files from your account.

When you paste a public PDF URL, the app requests the file directly from the origin and follows validated redirects. The originating website may see your device network address, user agent and any relevant request information. The app does not log in to that website or use its cookies to fetch the file. The destination is the device or user-selected private storage.

## Third-party services
If you connect Google Drive, Microsoft OneDrive or an iCloud Drive/Files location, your provider processes authorization and the files you save in your own account under its own terms. You can disconnect storage in the app and revoke access in the provider account's security settings. Network connectivity is needed to import a web PDF or synchronize.

## Optional handwriting recognition
When you tap Clean page, eligible prose on the current page is recognized on the device. Supported browser and Android WebViews use the pinned, MIT-licensed Latin handwriting specialist; an explicit one-time consent allows about 46.6 MB of public model/runtime files to download directly, with credential-free requests and checksums. No private document, pen stroke or recognition output is uploaded for recognition. The model may leave many regions unchanged; uncertain text, equations, diagrams and highlighter marks are preserved, and original strokes can be restored. iOS uses Apple Vision locally. Separate optional Android ML Kit Digital Ink recognition downloads the selected native language model only on request; Google describes model update and performance/diagnostic data in [ML Kit Terms & Privacy](https://developers.google.com/ml-kit/terms) and [Play data disclosure guidance](https://developers.google.com/ml-kit/android-data-disclosure). The handwritten font is bundled locally. Recognition is optional; ordinary pen and typed text are available without a model.

## Microphone and study links
Voice recording requires an explicit tap and microphone access. Recordings are stored locally and, if enabled, in your selected cloud storage. Recording stops on close or timeout; there is no background recording. Source links open in the system browser; the external site handles subsequent requests under its own terms.

## Optional membership
When shared Society of Mind membership is enabled, the app uses verified Society of Mind identity to check access with Learn. Apple or Google handles payments, not the developer. The membership service stores a random account identifier, encrypted store purchase references, product/store identifiers, verification and renewal state, dates, and notification identifiers. A signed short-lived access confirmation may be stored on the device. These records do not contain notebook contents, documents, handwriting, or payment card details. Their purpose is cross-app access, restore, duplicate purchase prevention, trial eligibility, and refund reconciliation; purchase records may be retained pseudonymously after deletion where necessary for verification and fraud prevention. Existing user files, export and final synchronization remain available after membership expires. See the [membership terms](https://learn.societyofmind.co/membership-terms/).

## Your choices
You can use Notebooks offline without connecting an account. You can export PDFs at any time. Removing app data or uninstalling removes local copies, subject to your device's backup configuration; make sure unsynced documents are exported or backed up first. Cloud copies are managed in the connected provider account or selected folder. For iCloud Drive, Android support is not offered.

## Contact and effective date
Before public release, the publisher must set an effective date, a working support/privacy contact or support page, and confirm the final platform privacy disclosures, privacy manifest and data safety questionnaire reflect the shipped binary and the provider SDKs. This draft is not yet a published privacy policy.

## Optional Society of Mind account
The shared Learn/Notebooks identity service receives a provider identifier and limited display metadata, and membership receipt/status when purchased. It is separate from storage provider access; no notebook content travels through it. Delete the shared account in Account settings or at https://learn.societyofmind.co/account/delete/. User-owned cloud provider files are not deleted. Cancel subscriptions in your store separately; required financial records may be retained. Support: https://learn.societyofmind.co/support/.
