# Browser selected speech engine (isolated, disabled product candidate)

The selected model is the exact shared TheWhisper Turbo q5_0 GGML derivative (574,040,862 bytes) plus Silero v6.2.0 GGML (885,098 bytes). The [exact licensed derivative](https://huggingface.co/akabhinav32/thewhisper-large-v3-turbo-ggml-q5_0/resolve/23edfd6d5eaa275b68b95945aac82b7671e000d2/thewhisper-turbo-q5_0.ggml) is now publicly hosted; **browser admission remains disabled** (`GGML_BROWSER_ENABLED=false`) pending usable performance and runtime proof. No user model picker or alternate ONNX/Smaller model is available through the selected Meeting AI gate. Existing recordings and transcripts remain readable. Qwen3.5 2B remains the other required model. No model weights are in this repository.

## Architecture and proof boundaries

- `wrapper.cpp` is a thin C ABI around the existing native `speech-engine.cpp/h`, exact pinned whisper.cpp source, same decoder/language posterior/VAD/token confidence logic, no translation. Browser-only SIMD single thread uses flash attention to reduce memory, native default remains unchanged; numerical kernels can differ, and no bit-identical cross-platform output is claimed.
- Browser worker mounts verified OPFS File snapshots **read-only** with Emscripten WORKERFS; no full model `arrayBuffer()` or MEMFS copy into JavaScript. The inference library still allocates its own weights and scratch in WASM, so browser memory limits remain real. Streaming file hashes and resumable exact HTTP byte ranges, verified receipt only after actual synthetic speech + quiet/noise selftest, no user recording in model storage.
- Runtime JS bytes are fetched and SHA-checked before executing exactly those bytes as a local Blob module inside the dedicated worker; verified WASM bytes are supplied directly. If the worker CSP forbids this, fail closed. No broad page CSP, COOP/COEP or authentication changes. Cancellation terminates the isolated worker; no audio sent to model services. No model server or paid inference service.
- Genuine local language probe and token/no-speech/repetition metadata are emitted by the native Engine. The shared sustained-switch policy only acts with actual validated runtime capability; `GGML_SUSTAINED_SWITCH_RUNTIME_VERIFIED=false` pending specific browser proof. Unknown speaker labels remain editable; no unsupported diarization claims or visible confidence badges.
- Ordinary single-thread browser inference in earlier diagnostic was extremely slow (hundreds of seconds on even short clips). The browser UI stays disabled until the user approves a genuinely usable acceleration/performance and exact artifact/verification path. No WebGPU/NPU claim.

## Optional source/runtime staging (not native CI)

Run explicitly: `npm run prepare:meeting-ggml-runtime` with Emscripten 4.0.9, CMake, Node, Python3 and curl installed; optional `SOM_WHISPER_SOURCE_ARCHIVE` points to the exact verified whisper.cpp source archive. The script verifies archive SHA, applies only the forced-pthread compiler flag removal for ordinary browser WASM, builds the shared source and stages artifacts only if all exact pinned runtime SHA256 and sizes match. `SOM_GGML_PREBUILT_DIR` can stage already verified compiler outputs, never arbitrary runtime bytes. Generated files live in ignored `web/vendor/meeting-ggml/`; no model weights. A changed compiler/runtime requires a new verified artifact manifest, not a bypass. The existing native postinstall and native QA do not require Emscripten. PWA manifest excludes GGML generated assets unless the explicitly disabled browser capability is later enabled and restaged; Learn embedded notebooks must omit local inference vendor assets.

## Tests

`node --test tests/meeting-ggml.test.mjs tests/meeting-speech-selector.test.mjs tests/meeting-ai-pack.test.mjs tests/meeting-template-gate.test.mjs tests/meeting-sustained-switch.test.mjs` checks exact family selection, disabled browser gate, storage cancellation/resume/hash/receipt, native-output actual metadata validation, both-model gate, and sustained-language rules. Explicit opt-in local browser proof: `CHROMIUM=<chromium> SOM_SELECTED_GGML=<exact selected GGML local path> SOM_SELECTED_VAD=<exact helper path> python tests/meeting-ggml-opfs-probe.py`. Dedicated disposable disk-backed profile, same-origin local test fixture server, real 64MiB cancellation and Range resume, exact digest, actual synthetic speech/quiet/noise selftest, persistent receipt revalidation after reload; no real user audio or external model fetch. Browser-specific hardware or sustained-switch model proof remains a separate gate.

## Isolated browser evidence (not readiness)

First actual OPFS test completed the 64 MiB cancel/resume and streamed verified model staging but the Chromium renderer crashed before the self-test receipt. One permitted retry used a physical-disk profile and browser-only flash-attention kernel. Exact hashed Blob import, read-only WORKERFS model mount, quiet/noise checks and actual synthetic English speech verification passed (446.627 seconds, peak WASM heap 1,367,801,856 bytes, ordinary nonisolated single-thread Chromium). Real HTTP Range resumed at 67,108,864 bytes. The final receipt write failed because a reopened OPFS File snapshot had a different transient `lastModified` fingerprint. **The full end-to-end install/reload gate did not pass.** The corrected receipt logic now always rehashes exact current bytes after self-test and on status/reload, instead of treating transient fingerprint as integrity authority. Focused unit evidence covers changing fingerprints, changed bytes with unchanged stamp, failed model checksum, cancellation and receipt/reload. No third expensive model inference was run; persistent receipt after this fix remains unverified on the actual full browser model. The product browser gate stays explicitly off.

## Guarded WebGPU variant (not released)

Same exact GGML speech + Silero files in the same private OPFS directory; no
alternate weights or browser-wide COOP/COEP/auth changes. The optional developer
build `scripts/prepare-meeting-ggml-webgpu-runtime.sh` uses pinned Emscripten
4.0.9, exact whisper.cpp revision and Dawn package v20261105.214757 SHA recorded
in the script. Build-time patches are exact anchored transformations: remove
upstream forced pthread flags; reject fallback/unknown adapters and missing
shader-f16 in the actual Dawn adapter path; count nonempty successfully completed
native WebGPU graphs only after queue completion. The separate generated module
and WASM are exact hash-verified before executable loading. See Dawn/Emscripten
notices shipped with the public source.

The release flag remains **false**. Static source and compile proof never
imply hardware performance. On a reviewed build, physical adapter + shader-f16
+ JSPI + actual native backend must pass before offering a model download. The
first consented download selftests quiet/noise and exact synthetic speech; a
second warm real decode (including safety checks) must take at most the audio
duration. A fresh engine repeats the self-test before private audio processing.
No implicit CPU fallback; ordinary nonisolated SIMD is too slow and stays off.
If GPU support vanishes, processing fails safely and original recording remains.
Actual hardware GPU inference, sustained-switch and persistent product runtime
proof remain required before a release flag can be changed.
