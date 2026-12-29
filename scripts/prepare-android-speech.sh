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
