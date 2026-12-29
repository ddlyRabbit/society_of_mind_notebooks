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
# The graphics engine needs Vulkan's C++ headers and SPIR-V's, which the Android tools do
# not have. Copied apart, so that nothing else of this machine's headers is seen.
rm -rf speech-deps/vulkan
if [ -f /usr/include/vulkan/vulkan.hpp ] && [ -d /usr/share/cmake/SPIRV-Headers ]; then
  mkdir -p speech-deps/vulkan/include speech-deps/vulkan/share/cmake
  cp -r /usr/include/vulkan /usr/include/vk_video /usr/include/spirv speech-deps/vulkan/include/
  cp -r /usr/share/cmake/SPIRV-Headers speech-deps/vulkan/share/cmake/
fi
