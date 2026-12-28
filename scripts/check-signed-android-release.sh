#!/usr/bin/env bash
# Disposable runner emulator. No signing keys, debug changes, account or model uploads.
set -euo pipefail
: "${APK:?}" "${VERSION_CODE:?}" "${VERSION_NAME:?}" "${RELEASE_CERT:?}" "${RUNNER_TEMP:?}" "${ANDROID_HOME:?}"
[[ "$GITHUB_ACTIONS" == true && -e /dev/kvm ]]
export ANDROID_SERIAL=emulator-5554
export ANDROID_USER_HOME="$RUNNER_TEMP/notebooks-signed-android-user"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME" ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
sdk_bin="$ANDROID_HOME/cmdline-tools/latest/bin"
if [[ ! -x "$sdk_bin/sdkmanager" ]]; then
  sdk_bin="$(dirname "$(find -L "$ANDROID_HOME/cmdline-tools" -type f -name sdkmanager | sort -V | tail -1)")"
fi
export PATH="$sdk_bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
sudo chmod 666 /dev/kvm
timeout -k 5s 5m sdkmanager --sdk_root="$ANDROID_HOME" 'platform-tools' 'emulator' 'system-images;android-36;google_apis;x86_64'
printf 'no\n' | timeout -k 5s 30s avdmanager create avd -f -n signed-ci -p "$ANDROID_AVD_HOME/signed-ci.avd" -k 'system-images;android-36;google_apis;x86_64'
emulator -avd signed-ci -port 5554 -no-window -no-audio -no-boot-anim -no-snapshot -gpu software -memory 4096 -skin 1080x2400 > "$RUNNER_TEMP/signed-emulator.log" 2>&1 &
pid=$!
cleanup() { result=$?; trap - EXIT; set +e; timeout 15s adb emu kill; kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; exit "$result"; }
trap cleanup EXIT
for _ in $(seq 1 80); do
  kill -0 "$pid"
  if [[ "$(timeout 4s adb get-state 2>/dev/null || true)" == device ]] && [[ "$(timeout 10s adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
  sleep 3
done
test "$(timeout 10s adb shell getprop sys.boot_completed | tr -d '\r')" = 1
timeout 10s adb shell input keyevent 82
package=co.societyofmind.notebooks
build_tools="$ANDROID_HOME/build-tools/36.0.0"
verify_signer() {
  local actual
  actual=$("$build_tools/apksigner" verify --print-certs "$1" | sed -n 's/^Signer #[0-9]* certificate SHA-256 digest: //p')
  [[ "${actual,,}" == "${RELEASE_CERT,,}" ]]
}
verify_signer "$APK"
if [[ -n "${PREVIOUS_ANDROID_TAG:-}" ]]; then
  test -s "${PREVIOUS_APK:?}"
  verify_signer "$PREVIOUS_APK"
  timeout 120s adb install "$PREVIOUS_APK" | grep -qx Success
  timeout 30s adb shell am start -W -n "$package/.MainActivity" | grep -q 'Status: ok'
  before="$(timeout 15s adb shell dumpsys package "$package" | sed -n 's/^[[:space:]]*firstInstallTime=//p' | head -1 | tr -d '\r')"
  test -n "$before"
  timeout 120s adb install -r "$APK" | grep -qx Success
  after="$(timeout 15s adb shell dumpsys package "$package" | sed -n 's/^[[:space:]]*firstInstallTime=//p' | head -1 | tr -d '\r')"
  [[ "$before" == "$after" ]]
  echo 'PASS signed in-place upgrade, original install retained'
else
  timeout 120s adb install "$APK" | grep -qx Success
  echo 'PASS first signed install; no prior Android release'
fi
timeout 30s adb shell am start -W -n "$package/.MainActivity" | grep -q 'Status: ok'
dump="$(timeout 15s adb shell dumpsys package "$package" | tr -d '\r')"
grep -Eq "^ *versionCode=$VERSION_CODE( |$)" <<< "$dump"
grep -F "versionName=$VERSION_NAME" <<< "$dump" | grep -Eq "^ *versionName=[0-9]+\.[0-9]+\.[0-9]+$"
actual_path="$(timeout 15s adb shell pm path "$package" | tr -d '\r' | sed -n 's/^package://p' | head -1)"
test -n "$actual_path"
timeout 120s adb pull "$actual_path" "$RUNNER_TEMP/notebooks-installed.apk"
cmp "$APK" "$RUNNER_TEMP/notebooks-installed.apk"
verify_signer "$RUNNER_TEMP/notebooks-installed.apk"
# Ensure the actual foreground WebView presents the app's own controls, not just a successful
# Activity launch or splash; no enabling release debugging. A first start welcomes, then makes the notebooks someone chooses.
ui="$RUNNER_TEMP/notebooks-signed-ui.xml"
look() {
  timeout 20s adb shell uiautomator dump /sdcard/notebooks-signed-ui.xml >/dev/null || true
  timeout 10s adb shell cat /sdcard/notebooks-signed-ui.xml > "$ui" || true
}
shows() { for _ in $(seq 1 24); do look; if grep -Eq "$1" "$ui"; then return 0; fi; sleep 3; done
  echo "Not on the screen: $1. It shows:"; grep -oE '(text|content-desc|package)="[^"]+"' "$ui" | sort | uniq -c | head -40; return 1; }
press() {
  spot="$(grep -oE "<node [^>]*text=\"$1[^>]*>" "$ui" | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p' | tail -1)"
  read -r left top right bottom <<< "$spot"
  timeout 10s adb shell input tap $(((left+right)/2)) $(((top+bottom)/2))
}
shows '"(Your language|Get started|New notebook)"'
if grep -q '"Get started"' "$ui"; then press 'Get started'; shows 'text="Student'; press 'Student'; shows '"Getting started"'
elif grep -q '"Your language"' "$ui"; then press 'English'; fi
shows '"New notebook"'
timeout 10s adb exec-out screencap -p > "$RUNNER_TEMP/notebooks-signed-ui.png"
echo 'PASS installed exact signed APK, version/package/signature and actual Android 36 UI'
