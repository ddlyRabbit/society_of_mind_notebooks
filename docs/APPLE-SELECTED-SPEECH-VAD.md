# Apple selected speech and VAD gate

Apple native transcription candidate uses the same reviewed selected-model family
as the common meeting pack: TheWhisper Turbo q5_0 derivative (574,040,862 bytes,
SHA-256 fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3,
CC BY 4.0), not original Turbo, Small or Base as a silent alternate. Legacy native
IDs remain internal diagnostic candidates; the common product selector will not
offer them. Actual platform admission remains disabled by default. The [exact licensed derivative](https://huggingface.co/akabhinav32/thewhisper-large-v3-turbo-ggml-q5_0/resolve/23edfd6d5eaa275b68b95945aac82b7671e000d2/thewhisper-turbo-q5_0.ggml) is publicly hosted and verified; no model weights are added to this repository.

The original Apple Whisper 1.7.5 header has no VAD API. This source now pins the
same whisper.cpp 1.9.6-dev commit 96ec4d9823e9d0211944172da35f9f29134af990
and source archive SHA-256 4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7
used by the evaluated native helper. The build keeps strict iOS15/macOS13.3
deployment floors, legacy Accelerate ABI, no BF16, actual load command checks and
three framework slices. No post-link platform rewriting. It verifies VAD exports.
Native SDK compilation of this upgrade must pass before release.

Exact Silero VAD v6.2.0 GGML MIT helper (885,098 bytes,
SHA-256 2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987)
is pinned at ggml-org/whisper-vad commit c5c26827b67dfd053856f92e824e14fdcc123daf.
Install downloads only public pinned model artifacts after consent, checks exact
sizes and hashes, runs the VAD silence test, and reports aggregate progress. No
audio or user evidence is sent to a server. The VAD helper and selected ASR are
one speech pack totaling 574,925,960 bytes; the combined Meeting AI pack also
requires verified Qwen3.5 2B. The selected speech provider is only advertised if
a reviewed build explicitly sets both `SOMTheWhisperNativeBuildVerified=true`
and `SOMTheWhisperNativeModelURL` to the exact immutable approved Hugging Face
revision URL pinned in native source; byte integrity remains mandatory. These
are not enabled in default builds.
They are release admission settings, never user JS input. Do not set them merely
because an SDK compiles: actual selected native model inference and exact
licensed artifact availability are required.

Shared 512-sample conservative admission rules: primary .5 / negative .35,
120ms minimum speech, 350ms silence. Only reject when no primary voice region
and maximum posterior <.2. Since admission is binary and never clips samples,
the 180ms interval padding cannot remove/alter a source clip. Preserve weak
context, keep complete 15s recording chunks and 30s model context, pad input
as in the evaluated native candidate; only longer legacy clips are bounded
by shared canonical 30s windows. Automatic language, original transcription,
no speaker identity invention: editable Unknown speaker, no visible confidence
fabrication or Qwen reranking.

Evidence: existing exact native GGML VAD research has 15 fixtures whose native
probability count matches ceil(samples/512). Checked exact build substitutions
and Bash syntax; browser bridge tests cover disabled gate, exact pack, combined
receipt, whole 15s with separated voice regions, unknown speaker. Native Mac
developer smoke separately verifies downloaded Silero bytes and actual VAD
silence classification plus weak-context retention. This is not selected-model
Apple inference proof or physical device throughput proof. No production
configuration, credentials, signing, or publishing performed.

Installed native proof is distinct from capability. The candidate probe reports
exact VAD version/hash and runtimeCandidate only, never an installed verification.
Before admitting selected-model transcription, installation must actually run
the exact model on a hash-pinned JFK public-domain presidential speech fixture
and recognize both expected phrases ("ask not what your country can do for you"
and "ask what you can do for your country"), with a real native backend result
and successful VAD. The build currently deliberately lacks this fixture and
both release admission settings. It is **not** active. If root later approves
staging, the fixture is the 352,000-byte raw mono 16k PCM16 payload (no WAV
header) of samples/jfk.wav from pinned whisper.cpp source commit 96ec4d9,
SHA-256 a29462b8ebd467318000e683b9117ade46230d3255ed2024e7db894abd9b38c9
(the original WAV SHA-256 59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e).
Place it only in the explicitly reviewed native app bundle as
selected-speech-selftest.pcm. No fixture or model network requests are made
for this test; installation uses bytes already present locally. A runtime
receipt binds the exact selected model and VAD file metadata, hashes, pinned
engine and fixture; status rechecks hashes and VAD silence. Per-clip admission
checks receipt/metadata while each new ASR context fully rehashes its weights.
The intentionally CPU VAD context does not alter ASR Metal evidence; if actual
Metal initialization/inference fails, retry only the same selected model on CPU.
