# Optional Android on-device speech backend (development only)

The ordinary speech worker remains the supported fallback. No existing store,
direct APK or release configuration enables the optional native binary. Native
capability is exposed only after the app can load the compiled library, on a
non-low-RAM Android API 26+ device with at least 3 GiB RAM. This is a minimum
capability gate, not a promise of real-time performance. A temporary low-memory
condition denies loading rather than risking the recording.

## Real local native CPU path

* Upstream [whisper.cpp v1.9.6](https://github.com/ggml-org/whisper.cpp/tree/96ec4d9823e9d0211944172da35f9f29134af990) source, MIT; archive SHA256
  `4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7`.
* Optional public [Small multilingual Q5_1 model](https://huggingface.co/ggerganov/whisper.cpp/blob/c521a4b02f422512d734391fdf08bb08c0862f68/ggml-small-q5_1.bin), MIT, 190,085,487 bytes, SHA256
  `ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb`.
  Model download is explicitly invoked, HTTPS only, fixed public source,
  bounded verified private temporary file then atomic move. Re-check integrity
  before first model load; no meeting data, credentials or identifier sent to
  the model host. Model cache is device-wide public weights, not account data.
* C++ Whisper execution (native CPU kernels; Armv8.2 dot-product and half-precision
  kernels when every core has them, otherwise Armv8-A/NEON baseline on Android ARM64) is independent of WebAssembly. One context per active session;
  serial bounded 25-second PCM16 clips; no network access in inference; no
  decoder token/recording text in native logs. Thread cap 6; source audio and
  transcripts remain local. Same existing speaker suggestion logic is
  conservative and editable, not biometric identity or verified diarization.
* Model installation, inference, and status are off the app UI thread. Closing
  the current authorized section/session cancels generation and suppresses late
  native responses; C++ abort checks are best-effort between backend steps, so
  a current native kernel may need to finish before the next session can start.
  Audio remains retained. Browser/embedded iOS cannot invoke this Android-only
  adapter. Existing default browser/Android WASM model is not silently
  downloaded or replaced.
* Native model results are draft text. This is Whisper Small, not Large V3
  Turbo. Do not claim universal language, accent, technical-word accuracy or
  voice identification. Summary remains the existing local evidence-linked
  flow; this optional native backend does not supply a native generative LLM.

### Build a disposable native candidate

Requires Java/Gradle, Android SDK 36, NDK 28.2.13676358 and CMake 3.22.1.
Run from repository root:

```sh
npm ci
npx cap sync android
bash scripts/prepare-android-speech.sh
cd android
./gradlew :app:assembleDebug -PsomNativeSpeech=cpu
```

The prepare script verifies the exact archive before extraction and refuses
unverified content. Upstream dependency is excluded from the repository. MIT
notices for code and model are distributed with the optional native binary.
No runtime executable, model or native dependency is downloaded by a normal
build. A CPU-only APK and x86_64 emulator validate bridge/install lifecycle,
not physical ARM throughput. The optional build has a native 16 KB page
alignment linker flag and NDK r28; actual final APK alignment and installation
must still be checked by the native build gate.

## The graphics chip

The largest part of the speech model, its encoder, runs on the graphics chip through Google's LiteRT, the library that
the app carries for its summaries (`speech-encoder.cpp`). whisper.cpp does the rest on the processor, and calls the
encoder where it would call Core ML on a Mac. Build it with `-PsomNativeSpeech=gpu`.

- **No second download.** The app has the encoder as a program without its weights (`speech-encoder.head`) and a list of
  where they go (`speech-encoder.map`). The phone copies them once from the speech model that it has (`encoder-file.cpp`),
  which takes 665 MB of storage. `scripts/make-speech-encoder.py` writes both files.
- **The screen comes first.** Low priority and few steps at a time. Without that a chip at work freezes the device.
- **It is tried once** for each engine, with the two recordings in the app: right words, and quick. It works in a process
  of its own, so a driver that fails does not close the app. If the device restarted while the chip was tried, it is left
  alone from then on; in daily use, after the second time. With less than 3 GB of memory free the processor is used.

Measured on 29 December 2026 on a Galaxy Tab S8 Ultra (Snapdragon 8 Gen 1, "Light" performance profile), for a piece of up
to 30 seconds: 5.3 s, and 49 to 53 s on the processor. Opening took 4.5 to 11 s. On a computer, 40 clips of FLEURS in English,
Hindi, Spanish, German and Japanese gave the same words as whisper.cpp in 39; 4.8 mistakes for each 100 words, and 4.6.

What was tried before and is gone: whisper.cpp with Vulkan, whose driver crashes on Qualcomm's chips, and with OpenCL, which
heard the right words there but took 51 to 60 s and froze the screen.

## Qualcomm HTP/NPU route: currently gated by runtime license, not included

[Qualcomm Whisper Small](https://huggingface.co/qualcomm/Whisper-Small) and
[Whisper Large V3 Turbo Quantized](https://huggingface.co/qualcomm/Whisper-Large-V3-Turbo-Quantized)
publish precompiled model assets and NPU results for Snapdragon 8 Elite For
Galaxy. Qualcomm's [Android example](https://github.com/qualcomm/qidk/blob/master/GenAI-Solutions/ASR-LLM-TTS/readme_assets/asr_Readme.md)
also describes Snapdragon 8 Elite Mobile HTP v79. A 12 GB OnePlus 13 is a
plausible target, not verified to run the Galaxy-compiled model. The context
is HTP/SoC and runtime version specific; encoder/decoder states, mel front
end, multilingual timestamps, decoding loop and strict no-CPU-fallback
execution must be validated on the real device.

The public ORT/QNN plugin and model sources can have MIT/Apache licenses, but
that is not the proprietary QNN runtime license. The public Maven POM
[`com.qualcomm.qti:qnn-runtime:2.51.0`](https://repo.maven.apache.org/maven2/com/qualcomm/qti/qnn-runtime/2.51.0/qnn-runtime-2.51.0.pom)
links the [Qualcomm AI Model Hub License](https://softwarecenter.qualcomm.com/api/download/software/licenses/ai_model_hub/v1/LICENSE.pdf).
Section 1 permits fee-free incorporation of object code into an application
subject to terms; section 2(c) specifically prohibits use for education and
vocational training. Learn/Notebooks are expressly learning tools, including
lecture transcription. This license is not an acceptable basis for shipping
our app's HTP runtime. The QAIRT runtime and precompiled QNN graph are **not**
installed, packaged, or enabled in this candidate. A different written license
explicitly permitting this use is needed before any deployment. Do not bypass
the restriction by adopting a wrapper; [LiteRT Qualcomm](https://github.com/google-ai-edge/LiteRT/tree/main/litert/vendors/qualcomm)
also depends on QAIRT. NNAPI was [deprecated in Android 15](https://developer.android.com/ndk/guides/neuralnetworks/migration-guide);
fallback can be CPU and is not proof of HTP use.

Even if permissible terms are obtained, pin mutually compatible ORT, QNN EP
and runtime from [official release notes](https://github.com/onnxruntime/onnxruntime-qnn/blob/main/docs/release-notes.md)
and model metadata. Do not infer accelerator use from model card benchmarks,
successful session creation, CPU emulation or device branding. Require QNN
HTP placement/profiling and actual physical inference. The app's private
CPU/Vulkan/WebGPU routes do not rely on Qualcomm proprietary redistributables.

## Evidence obtained (development, not Android hardware)

* Verified the upstream tarball and the actual full 190,085,487-byte model.
* Built the native CPU core on Linux x86_64 using CMake 3.31.6 and GNU C++.
  Actual inference on a 15-second synthetic spoken fixture returned three
  timestamped phrases in 4.93–5.59 seconds including process/model load,
  with silence correctly empty and invalid/closed clips rejected. This is a
  tiny smoke case, not an hour-long measurement, Android compilation,
  OnePlus throughput, native GPU or NPU evidence.
* `node --test tests/meeting-native-android-speech.test.mjs` passes five
  adapter contract tests: capability guard, bounded PCM conversion, explicit
  model install/scoped progress, clip offsets, cancellation/no late result.
  These are synthetic adapter fixtures, not a physical native test.

Android native compilation and exact on-device bridge smoke require the
separate approved CI/physical gates. No dedicated benchmark UI or production
benchmark tool is added.

## Second licensed candidate: Whisper Large V3 Turbo

The same pinned native engine supports the optional
[Large V3 Turbo Q5_0](https://huggingface.co/ggerganov/whisper.cpp/blob/fb5ed9369c26eaf08392504d8446da431e0fffb9/ggml-large-v3-turbo-q5_0.bin)
model: 574,041,195 bytes (~547 MiB), SHA256
`394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2`.
Both weights and code retain MIT notices. It is a separate explicit model
pack, not a default selection or silent upgrade. It requires at least 6 GiB
reported device RAM and 1.5 GiB available before model initialization. The
client only exposes packs returned by the native capability guard. A loaded
context belongs to one pack/session and is released before switching; no
duplicate model contexts are retained by this bridge.

Actual same synthetic 15-second CPU fixture (Linux x86_64, 40 reference words):
Small had two word errors (5%) including mishearing Bob's name; Turbo had
one word error (2.5%) and got Bob correct. Small took 4.93–5.59 seconds
including cold process/model load; Turbo took 22.71 seconds. Both returned
three bounded timestamps and passed empty-silence/invalid/cancel checks.
This very short synthetic sample is useful regression evidence, not real
meeting/generalization accuracy or mobile throughput.

## Public, vendor-neutral Android NNAPI discovery

A separate public system NDK route loads only `libneuralnetworks.so` via
the supported Android loader. On API 29+ it enumerates devices with
`ANeuralNetworks_getDeviceCount`, `ANeuralNetworks_getDevice`, the published
device type/name/feature level queries, and accepts only
`ANEURALNETWORKS_DEVICE_ACCELERATOR`; CPU reference, GPU and unknown
devices are not accepted as NPU candidates. No private vendor libraries,
root, device paths, SELinux changes, or proprietary Qualcomm binary.
For ordinary native debug-build smoke, `AndroidSpeechNative.nnapiStatus`
can run one synthetic float ADD graph with an explicitly selected single
accelerator, `getSupportedOperationsForDevices`, and
`ANeuralNetworksCompilation_createForDevices`, which excludes NNAPI's
framework CPU fallback. Output must equal the expected tensor. No user
recording, no benchmark UI, no real speech model execution. Discovery
alone does not run the fixture; release rejects the debug-only argument.
The OS may expose no accelerator at all, particularly since NNAPI
deprecation at Android 15. The result always distinguishes
`acceleratorCount`, synthetic `operatorSmokePassed`, and
`speechGraphVerified:false`. No speech model is routed to NNAPI until exact
model/operator support, no-CPU device placement, correctness and real
device tests exist. See [Android NDK device assignment and fallback](https://developer.android.com/ndk/guides/neuralnetworks/#device-assignment).
Android compile/actual operator smoke remains pending; the host model test
does not build this Android-only file.

ORT's NNAPI EP can disable NNAPI CPU fallback on API 29+, but ORT CPU
kernels may still handle unsupported operators unless ORT fallback is
also disabled, and a non-CPU NNAPI assignment does not distinguish GPU
from NPU. A strict exact-model verification must use device-specific
support/placement evidence, not only an EP name. Current browser ONNX
Whisper quantized graphs are not verified NNAPI compatible. This is a
capability gate and supported native access path, not a claim of usable
accelerated Whisper/LLM.

## Strategic cross-vendor layer

[Google LiteRT](https://github.com/google-ai-edge/LiteRT) is the future
common hardware-agnostic API. Use `CompiledModel` for TFLite ASR graphs and
LiteRT-LM for language generation, capability detection per artifact,
CPU/GPU fallback and a legally licensed/compatible vendor NPU provider
only when actually supported. Snapdragon, MediaTek, Tensor and Exynos
do not automatically share NPU binaries. Official
[ASR sample](https://github.com/google-ai-edge/litert-samples/tree/main/samples/litert/speech_recognition)
has Whisper Tiny/Moonshine/Qwen3-ASR models, not proof of selected Whisper
Small/Turbo support. The Apache-2.0
[Qwen3.5-2B LiteRT-LM build](https://huggingface.co/litert-community/Qwen3.5-2B)
provides a recent GPU candidate (2.044 GB, requires LiteRT-LM >=0.20),
but no verified NPU or exact OnePlus 13 result. Generative text is
separate from ASR; keep the deterministic evidence-linked extractive
fallback. Do not add a new generative model choice or alternate ASR
without user approval.

If different written QNN terms allow ordinary standalone productivity
transcription, consider a separate provider limited to that verified
permitted workflow, never Learn/lecture/worker-management applications,
and independently confirm exact runtime/model compatibility. Generic
meetings do not inherently decide employment outcomes, but our app's
explicit education and lecture workflows fall within the current
unqualified restriction. No proprietary runtime is accepted or used.
