#!/usr/bin/env bash
# start|stop a disposable Android 16 emulator on a GitHub runner. Gemma needs
# room: the emulator gets 9 GB, and test builds accept that.
set -euo pipefail
bin="$ANDROID_HOME/cmdline-tools/latest/bin"; [[ -x "$bin/sdkmanager" ]] || bin="$(dirname "$(find -L "$ANDROID_HOME/cmdline-tools" -name sdkmanager | sort -V | tail -1)")"
export PATH="$bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH" ANDROID_AVD_HOME=/tmp/avd
if [[ "$1" == stop ]]; then
  tail -40 /tmp/emulator.log || true; timeout 60 adb logcat -d > /tmp/shots/logcat.txt || true; timeout 20 adb emu kill || true; exit 0
fi
sudo rm -rf /usr/share/dotnet /opt/ghc /usr/local/share/boost /opt/hostedtoolcache/CodeQL & # room for the model
sudo chmod 666 /dev/kvm; mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-36;google_apis;x86_64'
set +o pipefail # yes stops with an error of its own when sdkmanager is done
yes | sdkmanager --sdk_root="$ANDROID_HOME" platform-tools emulator "$image" | tail -3
set -o pipefail; set -x; df -h / /mnt | cat; free -g
echo no | avdmanager create avd -f -n phone -p "$ANDROID_AVD_HOME/phone.avd" -k "$image" > /dev/null
printf 'disk.dataPartition.size=14G\nhw.ramSize=9216\nhw.keyboard=yes\nhw.camera.back=emulated\n' >> "$ANDROID_AVD_HOME/phone.avd/config.ini"
echo "$ANDROID_HOME/platform-tools" >> "$GITHUB_PATH"
nohup emulator -avd phone -port 5554 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -dns-server 8.8.8.8,1.1.1.1 -memory 9216 -cores 4 -skin 1080x2280 -qemu -cpu host > /tmp/emulator.log 2>&1 &
{ set +x; } 2>/dev/null
for _ in $(seq 1 100); do kill -0 $! 2>/dev/null || { echo 'The emulator stopped:'; cat /tmp/emulator.log; exit 1; }; [[ "$(adb -s emulator-5554 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]] && break; sleep 3; done; tail -5 /tmp/emulator.log
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
adb shell settings put global window_animation_scale 0; adb shell wm density 420; adb shell input keyevent 82; adb shell cat /proc/meminfo | head -3; echo "processor: $(adb shell cat /proc/cpuinfo | grep -m1 flags | grep -oE ' (avx|avx2|fma|f16c|bmi2)\b' | sort -u | tr -d '\n')"; adb shell df -h /data | tail -1
# Now and then the emulator starts without a working network.
for i in $(seq 1 40); do adb shell 'nc -w 3 huggingface.co 443 < /dev/null' > /tmp/net.txt 2>&1 && break; [[ $i -lt 40 ]] || { echo 'The emulator has no internet:'; cat /tmp/net.txt; adb shell 'ip addr; getprop | grep dns; ping -c 1 8.8.8.8'; exit 1; }; [[ $((i % 10)) == 0 ]] && { adb shell svc wifi disable; adb shell svc data disable; sleep 2; adb shell svc wifi enable; adb shell svc data enable; }; sleep 2; done; echo "network after $i tries"
# Shared storage opens a little after the phone says it has started.
for i in $(seq 1 20); do adb push /tmp/meeting.wav /sdcard/Download/harbor-cafe-meeting.wav && break; [[ $i -lt 20 ]]; sleep 3; done
adb push /tmp/meeting-two-languages.wav /sdcard/Download/two-languages.wav
