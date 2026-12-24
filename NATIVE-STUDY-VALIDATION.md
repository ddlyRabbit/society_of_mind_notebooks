# Native Notebooks device capabilities: verification protocol

The native device channel only accepts the canonical main app frame. Camera,
biometric and launcher actions require the user's explicit action and return
bounded, document-scoped results; no raw biometric information, passcode or
scan is sent to a service. Scanner results are local temporary PDFs, at most
30 pages/200 MiB, and the editor asks which local/private user Drive destination
to use. Learn does not import scans into server Books.

Physical-device release checks (not proven by simulated pointer or camera):
- Apple Pencil 2/Pro double tap/squeeze configured in Settings: eraser,
  previous tool, palette; no tool change mid-stroke, stale region or unrelated
  page. Pressure/tilt, palm, finger pan, coalesced input, undo and re-open.
- S Pen primary/inverted eraser events where exposed, pressure and tilt,
  deliberate finger pan/pinch after pen; no unsupported BLE Air Actions claim.
- ML Kit document scanner on a supported Android device (initial Play Services
  module download may be needed); local camera scan, crop/reorder/retake,
  cancel, unavailable fallback to local image picker, 1/30-page bounds, verify
  private PDF can be read and annotated before choosing local/own Drive save.
  On iOS use VisionKit camera and explicit permission; simulator unsupported is
  an honest unavailable result, not a simulated camera success.
- BiometricPrompt/LAContext device credential fallback on configured device;
  cancel/lockout/unsupported never unlock, exact owner/doc/challenge, expiry,
  background relock, no claim of encryption or blocking externally owned files.
- OS launcher Quick Note cold/warm, each trusted one-use request, no forged
  external intent, no unauthorized or automatic permission requests.
- Share annotated PDF and editable .somnb from private temp: Android chooser
  read-only FileProvider URI or Save picker; iOS activity/popover or Save
  Document picker; reopen file, verify cancellation and cleanup. Email/WhatsApp
  appear only if installed. Do not send as part of test.
