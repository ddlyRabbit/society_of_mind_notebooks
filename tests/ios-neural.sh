#!/usr/bin/env bash
# On a Mac, after scripts/prepare-native-whisper-ios.sh. Downloads the public speech model (574 MB).
set -euo pipefail
cd "$(dirname "$0")/.."; out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
slice="$PWD/ios/App/NativeWhisper-SPM/whisper.xcframework/$(ls ios/App/NativeWhisper-SPM/whisper.xcframework | grep '^macos')"
url="$(/usr/libexec/PlistBuddy -c 'Print SOMTheWhisperNativeModelURL' ios/App/App/Info.plist)"
curl --fail --silent --show-error --location --retry 3 "$url" -o "$out/speech.ggml"
cp ios/neural/speech.program ios/neural/speech.map "$out/"
swiftc -O -parse-as-library -target arm64-apple-macos14.0 -F "$slice" -framework whisper -Xlinker -rpath -Xlinker "$slice" ios/App/App/NeuralSpeech.swift tests/ios-neural.swift -o "$out/neural"
"$out/neural" "$out/speech.ggml" ios/App/App/selected-speech-selftest.pcm 2> "$out/log" || { tail -30 "$out/log"; exit 1; }
