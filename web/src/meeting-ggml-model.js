// One selected exact speech family and format across all platforms.
// Exact public derivative published and independently verified. Production
// browser admission remains disabled pending usable performance/runtime proof.
export const GGML_BROWSER_PACK='web-thewhisper-turbo-q5_0';
export const GGML_SPEECH_MODEL=Object.freeze({name:'thewhisper.ggml',bytes:574040862,sha256:'fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3',url:'https://huggingface.co/akabhinav32/thewhisper-large-v3-turbo-ggml-q5_0/resolve/23edfd6d5eaa275b68b95945aac82b7671e000d2/thewhisper-turbo-q5_0.ggml'});
export const GGML_VAD_MODEL=Object.freeze({name:'silero.bin',bytes:885098,sha256:'2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987',url:'https://huggingface.co/ggml-org/whisper-vad/resolve/c5c26827b67dfd053856f92e824e14fdcc123daf/ggml-silero-v6.2.0.bin',version:'6.2.0'});
export const GGML_ASR_BYTES=GGML_SPEECH_MODEL.bytes+GGML_VAD_MODEL.bytes;
// CPU-only browser admission remains OFF due measured slow processing.
// WebGPU has its own separately reviewed release-proven flag, never enabled
// by an adapter hint or synthetic test. Both variants reuse the exact files.
export const GGML_BROWSER_ENABLED=false;
export const GGML_WEBGPU_RELEASE_VERIFIED=false;
export const GGML_WEBGPU_RUNTIME_ID='whisper.cpp-96ec4d9-emscripten4.0.9-dawn-v20261105.214757-webgpu-jspi-graph-v1';
export const GGML_SUSTAINED_SWITCH_RUNTIME_VERIFIED=false;
export const GGML_SPEAKER_CHANGE_RUNTIME_VERIFIED=false; // compiled exact token metadata and measured browser proof required
export const GGML_ENGINE='thewhisper.cpp turbo q5_0';
export const GGML_RUNTIME_ID='whisper.cpp-96ec4d9-emscripten4.0.9-simd-single-native-engine-flash-v2';
// Exact generated runtime bytes are stamped only from the isolated product
// wrapper build; source build script refuses differing artifacts.
export const GGML_RUNTIME_FILES=Object.freeze({"som-selected-speech.mjs":{"bytes":72741,"sha256":"c3ac438b383a8d955276386489fbaadb990ec4501f1f6792aa6937e744cc28e6"},"som-selected-speech.wasm":{"bytes":1174649,"sha256":"36dc118c5dc127546b4af78673d9125f39f0d1dc2641a9f0fe713a4db7ced88c"}});
export function immutableHFURL(url){try{const u=new URL(url);return u.protocol==='https:'&&u.hostname==='huggingface.co'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/resolve\/[a-f0-9]{40}\/[A-Za-z0-9_.-]+$/.test(u.pathname);}catch{return false;}}

export const GGML_WEBGPU_RUNTIME_FILES=Object.freeze({"som-selected-webgpu.mjs":{"bytes":111276,"sha256":"28c3676bc17d2031714567d0f2a0aeab2874f695e8430a74033d18b5fd955ddb"},"som-selected-webgpu.wasm":{"bytes":3107417,"sha256":"65ac5a8c4c356498878f500868560f76341ce4a03e326e7dcc87243c3759c8dd"}});
