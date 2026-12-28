#!/usr/bin/env bash
# Builds the Mac app on this Mac and puts it in Applications as "Notebooks Test", beside
# any other Notebooks and with notes of its own. No Apple account is needed for that.
#   bash scripts/install-mac-test.sh [the Google desktop client's JSON file, for Google Drive]
set -euo pipefail
cd "$(dirname "$0")/../desktop"
say(){ printf '\n%s\n' "$*"; }; stop(){ say "$*"; exit 1; }
client="${1:-}"; log="$(mktemp -t notebooks-mac)"
[[ "$(uname -sm)" == 'Darwin arm64' ]] || stop 'This needs a Mac with Apple silicon (M1 or later).'
missing=''
xcrun --find clang >/dev/null 2>&1 || missing="$missing Xcode"
command -v node >/dev/null && [[ "$(node -p 'parseInt(process.versions.node)')" -ge 22 ]] || missing="$missing node"
command -v cmake >/dev/null || missing="$missing cmake"
command -v python3 >/dev/null || missing="$missing python3"
[[ -z "$missing" ]] || stop "These are missing or too old:$missing. Homebrew has node and cmake; Xcode is in the App Store."
if [[ -n "$client" ]]; then [[ -f "$client" ]] || stop "No file at $client"; cp "$client" google-client.json; node -e "const {cleanClient}=require('./src/google-drive.cjs');cleanClient(require('fs').readFileSync('google-client.json','utf8'))" >/dev/null || { rm google-client.json; stop 'That is not a Google desktop client file.'; }; fi
say 'Preparing. The first time this builds the speech and notes engines, which is the slow part.'
npm ci --no-audit --no-fund >"$log" 2>&1 && node node_modules/electron/install.js >>"$log" 2>&1 || { tail -20 "$log"; stop 'npm could not install what the build needs.'; }
stamp="$(cat native/*.* native/neural/* scripts/build-native.py ../native/qwen-apple/*.cpp ../native/qwen-apple/*.h ../android/app/src/main/cpp/speech/speech-engine.* | shasum -a 256 | cut -c1-64)"
if [[ "$(cat native-bin/built-from 2>/dev/null)" != "$stamp" && "${NOTEBOOKS_ENGINES:-}" != built ]]; then
  python3 scripts/build-native.py --private-tester --jobs "$(sysctl -n hw.perflevel0.logicalcpu 2>/dev/null || echo 4)" >"$log" 2>&1 || { tail -20 "$log"; stop 'The engines did not build.'; }
  printf %s "$stamp" > native-bin/built-from
fi
say 'Making the app...'
rm -rf dist/mac-arm64
npx electron-builder --mac dir --arm64 --publish never -c.productName='Notebooks Test' -c.extraMetadata.productName='Notebooks Test' -c.mac.appId=co.societyofmind.notebooks.mac.test -c.mac.identity=- -c.mac.hardenedRuntime=false >"$log" 2>&1 || { tail -20 "$log"; stop 'The app was not made.'; }
app='dist/mac-arm64/Notebooks Test.app'; codesign --verify --deep --strict "$app"
if [[ "${NOTEBOOKS_ONLY_BUILD:-}" == yes ]]; then echo "Built: desktop/$app"; exit 0; fi
osascript -e 'tell application id "co.societyofmind.notebooks.mac.test" to quit' >/dev/null 2>&1 || true; sleep 1
rm -rf '/Applications/Notebooks Test.app'; cp -R "$app" /Applications/; open -a '/Applications/Notebooks Test.app'
say 'Installed and opened: Notebooks Test. Run this again to update it; your notes stay.'
[[ -f google-client.json ]] || echo 'For Google Drive, run it again with the Google desktop client JSON file after it.'
