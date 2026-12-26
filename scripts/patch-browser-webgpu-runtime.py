#!/usr/bin/env python3
"""Patch reviewed exact whisper.cpp and Dawn sources for WASM WebGPU only."""
from pathlib import Path
import sys
src,dawn,engine=map(Path,sys.argv[1:])
def patch(p,pairs):
 t=p.read_text()
 for a,b in pairs:
  if t.count(a)!=1: raise SystemExit(f'Unexpected source shape in {p}: {a[:80]}')
  t=t.replace(a,b)
 p.write_text(t)
patch(src/'CMakeLists.txt',[
 ('set(CMAKE_C_FLAGS   "${CMAKE_C_FLAGS}   -pthread")','set(CMAKE_C_FLAGS   "${CMAKE_C_FLAGS}  ")'),
 ('set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -pthread")','set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS}")')])
# Require actual (not absent/unknown) nonfallback adapter info inside the Dawn
# request, not merely a separate JS probe; require shader-f16 on actual adapter.
patch(dawn/'webgpu/src/library_webgpu.js',[
 ('if (adapter) {\n          WebGPU.Internals.jsObjectInsert(adapterPtr, adapter);',
  'if (adapter && adapter.info && adapter.info.isFallbackAdapter === false && adapter.features.has("shader-f16")) {\n          WebGPU.Internals.jsObjectInsert(adapterPtr, adapter);')])
# Count completed nonempty WebGPU graph work only after queue success. Wrapper
# observes a new completion for actual voiced model inference, not probe/alloc.
p=src/'ggml/src/ggml-webgpu/ggml-webgpu.cpp'
patch(p,[
 ('static ggml_status ggml_backend_webgpu_graph_compute(ggml_backend_t backend, struct ggml_cgraph * cgraph) {',
  'static uint32_t som_webgpu_completed = 0;\nextern "C" uint32_t som_webgpu_completed_graphs() { return som_webgpu_completed; }\n\nstatic ggml_status ggml_backend_webgpu_graph_compute(ggml_backend_t backend, struct ggml_cgraph * cgraph) {'),
 ('uint32_t num_batched_kernels  = 0;\n    uint32_t num_inflight_batches = 0;', 'uint32_t num_batched_kernels  = 0;\n    uint32_t num_inflight_batches = 0;\n    bool som_submitted_graph = false;'),
 ('ggml_backend_webgpu_submit_commands(ctx, batch_commands, num_inflight_batches);\n\n            // reset state', 'ggml_backend_webgpu_submit_commands(ctx, batch_commands, num_inflight_batches);\n            som_submitted_graph = true;\n\n            // reset state'),
 ('ggml_backend_webgpu_submit_commands(ctx, batch_commands, num_inflight_batches);\n        ctx->param_arena.reset();','ggml_backend_webgpu_submit_commands(ctx, batch_commands, num_inflight_batches);\n        som_submitted_graph = true;\n        ctx->param_arena.reset();'),
 ('WEBGPU_CPU_PROFILE_TOTAL_END(graph_compute, ctx->global_ctx);\n    return GGML_STATUS_SUCCESS;', 'if (som_submitted_graph) {\n        ggml_backend_webgpu_wait_queue(ctx->global_ctx);\n        ++som_webgpu_completed;\n    }\n    WEBGPU_CPU_PROFILE_TOTAL_END(graph_compute, ctx->global_ctx);\n    return GGML_STATUS_SUCCESS;')])

patch(engine/'speech-engine.cpp',[
 ('#ifdef SOM_SPEECH_VULKAN\n return true;','#if defined(SOM_SPEECH_VULKAN) || defined(SOM_SPEECH_WEBGPU)\n return true;'),
 ('(gpu_?"vulkan-requested-unverified":"native-cpu")','(gpu_?"webgpu-requested-unverified":"native-cpu")')
])
