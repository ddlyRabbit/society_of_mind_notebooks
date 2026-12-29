#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../android"
rev=96ec4d9823e9d0211944172da35f9f29134af990
digest=4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7
mkdir -p speech-deps
archive="speech-deps/whisper.tar.gz"
if [ ! -f "$archive" ]; then
  curl --fail --location --proto '=https' --proto-redir '=https' --max-time 180 -o "$archive.tmp" "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/$rev"
  mv "$archive.tmp" "$archive"
fi
printf '%s  %s\n' "$digest" "$archive" | sha256sum -c -
# Always rebuild source from the verified archive; no stale modified source.
rm -rf "speech-deps/whisper.cpp-$rev"
tar -xzf "$archive" -C speech-deps
test -f "speech-deps/whisper.cpp-$rev/LICENSE"
python3 ../scripts/whisper-one-listen.py "speech-deps/whisper.cpp-$rev"
# Qualcomm's graphics chips are reached with OpenCL. The phone has the library itself; building needs Khronos' headers,
# and something to link against that has the same names. That stand-in never goes into the app.
opencl_rev=7bb4d0f409b4f8087e1a978f67f508d6fe9f2e7f
opencl_digest=5f79886f95fbca86b16cae5a1a639e0316ab9a5cce7a26cab479310ac7d57f30
headers="speech-deps/opencl-headers.tar.gz"
if [ ! -f "$headers" ]; then
  curl --fail --location --proto '=https' --proto-redir '=https' --max-time 180 -o "$headers.tmp" "https://codeload.github.com/KhronosGroup/OpenCL-Headers/tar.gz/$opencl_rev"
  mv "$headers.tmp" "$headers"
fi
printf '%s  %s\n' "$opencl_digest" "$headers" | sha256sum -c -
rm -rf speech-deps/opencl && mkdir -p speech-deps/opencl
tar -xzf "$headers" -C speech-deps/opencl --strip-components=1
python3 - "speech-deps/whisper.cpp-$rev/ggml/src/ggml-opencl" speech-deps/opencl <<'PY'
import pathlib,re,sys
engine,out=map(pathlib.Path,sys.argv[1:])
known=set(re.findall(r'\b(cl[A-Z]\w+)\s*\(',(out/'CL/cl.h').read_text()))
used={n for f in engine.glob('*.cpp') for n in re.findall(r'\b(cl[A-Z]\w+)\s*\(',f.read_text())}&known
assert len(used)>25,used
(out/'link.c').write_text('/* Names only, to link against. The phone brings the real library. */\n'+''.join(f'void {n}(void){{}}\n' for n in sorted(used)))
# Whoever scrolls or writes comes first on the graphics chip as well: Adreno takes a hint about that.
f=engine/'ggml-opencl.cpp';s=f.read_text()
old='cl_context_properties properties[] = { (intptr_t) CL_CONTEXT_PLATFORM, (intptr_t) default_device->platform->id, 0 };'
assert s.count(old)==1
f.write_text(s.replace(old,'const bool som_behind = getenv("SOM_OPENCL_BEHIND") != nullptr;\n    cl_context_properties properties[] = { (intptr_t) CL_CONTEXT_PLATFORM, (intptr_t) default_device->platform->id, som_behind ? (intptr_t) 0x40C9 /* CL_CONTEXT_PRIORITY_HINT_QCOM */ : 0, (intptr_t) 0x40CC /* low */, 0 };'))
PY
# The graphics engine needs Vulkan's C++ headers and SPIR-V's, which the Android tools do
# not have. Copied apart, so that nothing else of this machine's headers is seen.
rm -rf speech-deps/vulkan
if [ -f /usr/include/vulkan/vulkan.hpp ] && [ -d /usr/share/cmake/SPIRV-Headers ]; then
  mkdir -p speech-deps/vulkan/include speech-deps/vulkan/share/cmake
  cp -r /usr/include/vulkan /usr/include/vk_video /usr/include/spirv speech-deps/vulkan/include/
  cp -r /usr/share/cmake/SPIRV-Headers speech-deps/vulkan/share/cmake/
fi
