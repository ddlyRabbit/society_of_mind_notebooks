#!/usr/bin/env bash
# Disposable GitHub API36 emulator only. Same actual native runtime harness
# for independent short and sustained checks on one runner.
set -euo pipefail
test -e /dev/kvm
sudo chmod 666 /dev/kvm
ulimit -c 0
(cd android && ./gradlew --stop)
test "${SOM_NATIVE_SOAK_MINUTES:-}" = 0 || test "${SOM_NATIVE_SOAK_MINUTES:-}" = 45
export ANDROID_USER_HOME="$RUNNER_TEMP/notebooks-android-user-$SOM_NATIVE_SOAK_MINUTES"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
sdk_bin="$ANDROID_HOME/cmdline-tools/latest/bin"
if [[ ! -x "$sdk_bin/sdkmanager" ]]; then
  sdkmanager_path="$(find -L "$ANDROID_HOME/cmdline-tools" -type f -name sdkmanager | sort -V | tail -1)"
  sdk_bin="$(dirname "$sdkmanager_path")"
fi
export PATH="$sdk_bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
timeout -k 5s 5m "$sdk_bin/sdkmanager" --sdk_root="$ANDROID_HOME" 'platform-tools' 'emulator' 'system-images;android-36;google_apis;x86_64'
printf 'no\n' | timeout -k 5s 30s "$sdk_bin/avdmanager" create avd -f -n notebooks-ci -p "$ANDROID_AVD_HOME/notebooks-ci.avd" -k 'system-images;android-36;google_apis;x86_64'
test -s "$ANDROID_AVD_HOME/notebooks-ci.ini"
export ANDROID_SERIAL=emulator-5554
"$ANDROID_HOME/emulator/emulator" -avd notebooks-ci -port 5554 -no-window -no-audio -no-boot-anim -no-snapshot -gpu software -memory 4096 -skin 1080x2400 > /tmp/notebooks-emulator.log 2>&1 &
emulator_pid=$!
cleanup() {
  result=$?
  trap - EXIT
  set +e
  tail -100 /tmp/notebooks-emulator.log
  timeout -k 3s 15s adb logcat -d > /tmp/notebooks-android-logcat.log
  timeout -k 3s 10s adb emu kill
  kill -TERM "$emulator_pid" 2>/dev/null
  for _ in $(seq 1 10); do if ! kill -0 "$emulator_pid" 2>/dev/null; then break; fi; sleep 1; done
  if kill -0 "$emulator_pid" 2>/dev/null; then kill -KILL "$emulator_pid" 2>/dev/null; fi
  wait "$emulator_pid" 2>/dev/null || true
  exit "$result"
}
trap cleanup EXIT
for _ in $(seq 1 60); do
  kill -0 "$emulator_pid" || { echo "Emulator exited during startup"; exit 1; }
  if [[ "$(timeout -k 2s 4s adb get-state 2>/dev/null || true)" == 'device' ]] && timeout -k 3s 10s adb shell getprop sys.boot_completed | tr -d '\r' | grep -qx 1; then break; fi
  sleep 3
done
test "$(timeout -k 3s 10s adb shell getprop sys.boot_completed | tr -d '\r')" = '1'
timeout -k 3s 10s adb shell input keyevent 82
timeout -k 5s 120s adb install -r "$(find android/app/build/outputs/apk/debug -name '*.apk' -print -quit)"
python -m pip install websocket-client
if [[ "${SOM_QA_LEARN_LINK:-0}" == 1 ]]; then
  timeout -k 5s 120s adb install -r "$(find android/app/build/outputs/apk/androidTest/debug -name '*.apk' -print -quit)"
  timeout -k 5s 120s adb shell am instrument -w -r -e class co.societyofmind.notebooks.LearnHomeLinkDeviceTest co.societyofmind.notebooks.test/androidx.test.runner.AndroidJUnitRunner | tee /tmp/notebooks-learn-home-link-instrumentation.log
  grep -Fq 'OK (2 tests)' /tmp/notebooks-learn-home-link-instrumentation.log
  ! grep -Eq 'FAILURES|INSTRUMENTATION_FAILED|INSTRUMENTATION_ABORTED' /tmp/notebooks-learn-home-link-instrumentation.log
  timeout -k 5s 120s adb install "$RUNNER_TEMP/Learn-0.1.82.apk"
  PYTHONUNBUFFERED=1 timeout -k 5s 3m python tests/android-learn-home-link-actual.py | tee /tmp/notebooks-learn-home-link-actual.log
  grep -Fq 'PASS actual installed Learn launcher from Notebooks home' /tmp/notebooks-learn-home-link-actual.log
  adb uninstall co.societyofmind.learn.preview
  # Keep the original native editor smoke independent on clean disposable data.
  adb shell pm clear co.societyofmind.notebooks
fi
PYTHONUNBUFFERED=1 timeout -k 5s "$((8 + SOM_NATIVE_SOAK_MINUTES + 5))m" python tests/android-native-smoke.py
adb exec-out screencap -p > /tmp/notebooks-android-runtime.png
