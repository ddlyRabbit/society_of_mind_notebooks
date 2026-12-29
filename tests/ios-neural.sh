#!/usr/bin/env bash
# On a Mac, after scripts/prepare-native-whisper-ios.sh. Downloads the public speech model (574 MB).
set -euo pipefail
cd "$(dirname "$0")/.."; out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
slice="$PWD/ios/App/NativeWhisper-SPM/whisper.xcframework/$(ls ios/App/NativeWhisper-SPM/whisper.xcframework | grep '^macos')"
url="$(/usr/libexec/PlistBuddy -c 'Print SOMTheWhisperNativeModelURL' ios/App/App/Info.plist)"
curl --fail --silent --show-error --location --retry 3 "$url" -o "$out/speech.ggml"
cp ios/neural/speech.program ios/neural/speech.map "$out/"
swiftc -O -parse-as-library -target arm64-apple-macos14.0 -F "$slice" -framework whisper -Xlinker -rpath -Xlinker "$slice" ios/App/App/NeuralSpeech.swift tests/ios-neural.swift -o "$out/neural"
# Longer speech from the Mac's own voices, half a minute each, with names, numbers and a second language.
speak(){ say ${3:+-v "$3"} -o "$out/$1.wav" --file-format=WAVE --data-format=LEI16@16000 "$2" && tail -c +4097 "$out/$1.wav" > "$out/$1.pcm"; }
speak meeting "Good morning everyone. Priya will send the revised budget to the board by Thursday the fourteenth of March. We agreed to move the launch from June to September, because the supplier in Rotterdam needs eleven more weeks. Tom asked whether two hundred and fifty units are enough for the first month. Nobody knew, so he will call the three largest customers and report back on Monday."
speak lecture "The mitochondrion produces most of the chemical energy that a cell needs. Its inner membrane is folded, which gives it a much larger surface. Electrons pass along a chain of proteins, and protons are pumped across the membrane. When they flow back through an enzyme called A T P synthase, the cell gains its fuel. This is why muscles, which work hard, hold so many of them."
speak deutsch "Guten Morgen. Wir treffen uns am Dienstag um halb zehn im grossen Saal. Bitte bringen Sie die Unterlagen vom letzten Jahr mit. Danach besprechen wir den Umbau der Schule und die Kosten fuer das neue Dach." "$(say -v '?' | grep de_DE | head -1 | sed 's/  .*//')" || true
"$out/neural" "$out/speech.ggml" ios/App/App/selected-speech-selftest.pcm "$out"/*.pcm 2> "$out/log" || { tail -30 "$out/log"; exit 1; }
