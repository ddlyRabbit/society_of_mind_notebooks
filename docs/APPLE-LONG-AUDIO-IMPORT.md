# Apple local compressed recording import

The meeting **Import permitted recording** button uses an explicit OS file chooser
on iPhone/iPad and native Mac, with no new microphone permission. A selected regular
audio file (e.g. supported AAC/M4A or MP3) may be up to 90 minutes and 1 GiB;
mono/stereo, 8–192 kHz. Video containers are not requested in the chooser. Formats
unsupported by the installed OS codec fail clearly rather than uploading or silently
switching to browser decoding. Browser limits are unchanged.

AVAudioFile opens only the selected security-scoped local file, and reads at most
15 seconds (plus one boundary frame) at a time. Each bounded source buffer is
averaged/downsampled to mono 16 kHz PCM WAV, verified by the existing JS journal,
SHA-256 hashed, and saved to the originally authorized recording scope with
imported-recording provenance and sample-derived timestamps. No whole-file PCM
buffer, remote URL, source overwrite, or automatic cloud upload. Changes to source
metadata or decoded format stop the import. This produces independent WAV chunks
for accurate local ASR/playback, not a byte-identical archive of the compressed file.
The original remains unchanged; partial completed journal chunks remain recoverable.

Cancel, account/section authority change, iOS background, or Mac session lock/sleep
invalidates the opaque source lease and the next chunk; the JS layer validates
scope before decode and again before commit. File paths and security bookmarks are
not returned or persisted. Only one selected file lease can be open per native host.

Tests: Node uses a synthetic bridge to validate 61 minutes / 244 exact chunks,
timeline, scope, cancellation, malformed data and final close. Native Mac ordinary
smoke generates a real synthetic 61-minute AAC file and decodes it end-to-end,
checks chunk sequence, sample count, audio, scope rejection, close, and unchanged
source checksum. This Mac/iOS SDK path requires native CI verification; a Linux
bridge fixture is not an Apple codec/runtime proof. No real recording or cloud data
is needed for any test.
