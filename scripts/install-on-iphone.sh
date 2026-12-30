#!/usr/bin/env bash
# Puts a test copy of the app on your own iPhone and iPad, from your Mac, with a
# free Apple account. Connect the device by cable and run:
#   bash scripts/install-on-iphone.sh
# It changes nothing on the Mac outside this folder, except that Xcode makes the
# free signing certificate it needs. docs/test-on-apple-devices.md has the whole story.
# With --unsigned it only builds, which is what our checks do.
set -euo pipefail
cd "$(dirname "$0")/.."
say(){ printf '\n%s\n' "$*"; }
stop(){ printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }
unsigned=no; [[ "${1:-}" == --unsigned ]] && unsigned=yes
work="$PWD/ios/App/DerivedData/test-copy"; mkdir -p "$work"; log="$work/build.log"

[[ "$(uname -s)" == Darwin ]] || stop 'This runs on a Mac.'
xcode="$(xcodebuild -version 2>/dev/null | sed -n '1s/^Xcode \([0-9]*\).*/\1/p')" || true
[[ -n "$xcode" ]] || stop 'Xcode is missing. Install it from the App Store, open it once, then run: sudo xcode-select -s /Applications/Xcode.app'
(( xcode >= 26 )) || stop "This needs Xcode 26 or later, and this Mac has Xcode $xcode. Update it in the App Store."
missing=''
node_version="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
(( node_version >= 22 )) || missing="$missing node"
command -v cmake >/dev/null || missing="$missing cmake"
command -v python3 >/dev/null || missing="$missing python3"
[[ -z "$missing" ]] || stop "These are missing or too old:$missing. With Homebrew, run: brew install$missing"

team=''; id=co.societyofmind.notebooks.test
if [[ "$unsigned" == no ]]; then
  # The accounts added in Xcode, the free personal one first.
  teams="$(defaults export com.apple.dt.Xcode - 2>/dev/null | python3 -c '
import plistlib,sys
try: top=plistlib.loads(sys.stdin.buffer.read())
except Exception: top={}
found={}
def look(x):
    if isinstance(x,dict):
        if isinstance(x.get("teamID"),str): found[x["teamID"]]=(0 if x.get("isFreeProvisioningTeam") else 1,x.get("teamName") or "")
        for v in x.values(): look(v)
    elif isinstance(x,list):
        for v in x: look(v)
look(top)
for t,(paid,name) in sorted(found.items(),key=lambda r:r[1]): print(t,"free" if not paid else "paid",name)
')" || teams=''
  if [[ -n "${NOTEBOOKS_TEAM:-}" ]]; then team="$NOTEBOOKS_TEAM"
  elif [[ -n "$teams" ]]; then team="$(printf '%s\n' "$teams" | head -1 | cut -d' ' -f1)"; say 'Accounts in Xcode:'; printf '%s\n' "$teams"
  else stop 'No Apple account is in Xcode yet. In Xcode, open Settings, then Accounts, press +, and sign in with your Apple Account. Then run this again.'; fi
  [[ "$team" =~ ^[A-Z0-9]{10}$ ]] || stop "That is not a team ID: $team"
  say "Signing with $team. To use another one: NOTEBOOKS_TEAM=<its ID> bash scripts/install-on-iphone.sh"

  xcrun devicectl list devices --json-output "$work/devices.json" >/dev/null 2>&1 || true
  devices="$(python3 - "$work/devices.json" <<'PY'
import json,sys
try: rows=json.load(open(sys.argv[1]))["result"]["devices"]
except Exception: rows=[]
for d in rows:
    h,p,c=d.get("hardwareProperties",{}),d.get("deviceProperties",{}),d.get("connectionProperties",{})
    if h.get("deviceType") not in("iPhone","iPad") or h.get("reality","physical")!="physical" or c.get("tunnelState")=="unavailable": continue
    print("\t".join([h.get("udid",""),p.get("developerModeStatus","?"),c.get("pairingState","?"),h.get("marketingName",h["deviceType"]),p.get("osVersionNumber","?")]))
PY
)"
  [[ -n "$devices" ]] || stop 'No iPhone or iPad with iOS 17 or later is connected. Connect it by cable, unlock it, tap Trust on it, then run this again.'
  while IFS=$'\t' read -r udid mode pair model os; do
    echo "Found: $model, iOS $os"
    [[ "$pair" == paired ]] || stop "The $model does not trust this Mac yet. Unlock it, tap Trust, enter its passcode, then run this again."
    [[ "$mode" != disabled ]] || stop "Turn on Developer Mode on the $model: Settings, Privacy & Security, Developer Mode. It restarts. Then run this again. If the row is missing, open Xcode's Window menu, then Devices and Simulators, once with the device connected."
  done <<< "$devices"
fi

say 'Preparing the app. The first time, this builds the speech engine and can take a while.'
npm ci --no-audit --no-fund >"$log" 2>&1 || { tail -20 "$log"; stop 'npm could not install what the build needs.'; }
bash scripts/prepare-native-whisper-ios.sh >"$log" 2>&1 || { tail -20 "$log"; stop 'The speech engine did not build.'; }
npx cap sync ios >"$log" 2>&1 || { tail -20 "$log"; stop 'The app could not be prepared.'; }

app="$work/Build/Products/Release-iphoneos/App.app"
build(){ xcodebuild -quiet -project ios/App/Test.xcodeproj -scheme App -configuration Release -derivedDataPath "$work" "CURRENT_PROJECT_VERSION=$(git rev-list --count HEAD)" "$@" build >"$log" 2>&1; }
python3 scripts/ios-test-project.py "$id" yes
if [[ "$unsigned" == yes ]]; then
  build -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO || { grep -E 'error:|FAILED' "$log" | head -20; tail -5 "$log"; stop 'It did not build.'; }
  echo "Built, not signed: $app"; exit 0
fi

memory=yes; done_any=no
while IFS=$'\t' read -r udid mode pair model os; do
  say "Building for the $model..."
  sign=(-destination "id=$udid" -allowProvisioningUpdates -allowProvisioningDeviceRegistration "DEVELOPMENT_TEAM=$team")
  if ! build "${sign[@]}" </dev/null; then
    if [[ "$memory" == yes ]] && grep -qi 'increased.memory' "$log"; then
      say 'This Apple account does not allow the extra memory. Building without it: handwriting and summaries may not start on a device with 8 GB.'
      memory=no; python3 scripts/ios-test-project.py "$id" no
      build "${sign[@]}" </dev/null || { grep -E 'error:' "$log" | sort -u | head -12; stop "It did not build. The whole record is in $log"; }
    elif grep -q 'Failed Registering Bundle Identifier\|cannot be registered\|Application Group with Identifier .* is not available' "$log"; then
      # Another Apple team already holds the plain ID or its group, so this Mac's team gets one of its own.
      id="co.societyofmind.notebooks.test.$(printf %s "$team" | tr '[:upper:]' '[:lower:]')"; python3 scripts/ios-test-project.py "$id" "$memory"
      build "${sign[@]}" </dev/null || { grep -E 'error:' "$log" | sort -u | head -12; stop "It did not build. The whole record is in $log"; }
    else grep -E 'error:' "$log" | sort -u | head -12; stop "It did not build. The whole record is in $log"; fi
  fi
  say "Installing on the $model..."
  xcrun devicectl device install app --device "$udid" "$app" </dev/null >"$work/install.log" 2>&1 || { tail -12 "$work/install.log"; stop "It did not install on the $model. Unlock it and run this again."; }
  done_any=yes
  xcrun devicectl device process launch --device "$udid" "$id" </dev/null >"$work/launch.log" 2>&1 || echo "On the $model, open Settings, General, VPN & Device Management, tap your Apple Account and Trust. Then open Notebooks Test."
done <<< "$devices"
[[ "$done_any" == yes ]] || stop 'Nothing was installed.'
say "Installed: Notebooks Test, from $(git rev-parse --short HEAD)."
[[ "$memory" == yes ]] && echo 'It asks iOS for extra memory, which the Gemma model needs.'
echo 'With a free account it opens for 7 days. Run this again to renew it; your notes stay.'
