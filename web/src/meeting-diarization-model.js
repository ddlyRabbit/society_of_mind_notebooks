// Exact immutable public ungated model. No alternate model or server inference.
export const NEMOTRON=Object.freeze({id:'nemotron3-diarization-fp32',revision:'353b6f8ad2cac3580e982d7fbdf0a010786b0406',source:'onnx-community/Nemotron-3-Diarization-ONNX',bytes:398487914,license:'OpenMDW-1.1'});
const url=name=>`https://huggingface.co/${NEMOTRON.source}/resolve/${NEMOTRON.revision}/onnx/${name}`;
export const NEMOTRON_ASSETS=Object.freeze([
 Object.freeze({name:'model.onnx',bytes:303466,sha256:'12a7c98fc1ee6ec98ea728c7ffd9fcf6b245f3c9c1ea9f7c2a7cc47c023e3f9d',url:url('model.onnx')}),
 Object.freeze({name:'model.onnx_data',bytes:398184448,sha256:'c293d9b5930eb9f6172f095ced052c0d1bbdbeb2594a115497583ca209b1dbd6',url:url('model.onnx_data')})
]);
export const NEMOTRON_RUNTIME=Object.freeze({'ort.webgpu.min.mjs':'0e8b345c2fa92adac1a309e0d01fb8ba3aaf1e42140734bbed6f4ffad0bfcfd6','ort-wasm-simd-threaded.jsep.mjs':'08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9','ort-wasm-simd-threaded.jsep.wasm':'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39'});
export const NEMOTRON_RUNTIME_ID='nemotron3-fp32-ort-1.22.0-dev-20250409-89f8206ba4-v1';
// Release remains disabled pending actual runtime/installation/assignment proof.
export const NEMOTRON_BROWSER_ENABLED=false;
