#!/bin/bash
# Starts an Android phone emulator on the GitHub computer, then runs: tests/emulator.sh <android version> <command...>
set -euo pipefail; API=$1; shift; export ANDROID_AVD_HOME=$HOME/.android/avd; mkdir -p "$ANDROID_AVD_HOME"
S=$ANDROID_HOME/cmdline-tools/latest/bin; IMG="system-images;android-$API;google_apis;x86_64"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null; sudo udevadm control --reload-rules; sudo udevadm trigger --name-match=kvm; sleep 1
(yes || true) | "$S/sdkmanager" "$IMG" emulator platform-tools >/tmp/sdk.log 2>&1 || { tail -20 /tmp/sdk.log; exit 1; }
echo no | "$S/avdmanager" create avd -f -n phone -k "$IMG" -d pixel_6 >/dev/null
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
emulator -avd phone -no-window -gpu swiftshader_indirect -no-snapshot -no-boot-anim -camera-back none -memory 4096 -no-metrics >/tmp/emulator.log 2>&1 &
timeout 90 adb wait-for-device || { tail -30 /tmp/emulator.log; exit 1; }
for i in $(seq 150); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ] || { echo "the emulator did not start"; tail -30 /tmp/emulator.log; exit 1; }
for a in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $a 0; done
adb shell svc power stayon false; adb shell settings put system screen_off_timeout 1800000; adb shell wm dismiss-keyguard || true; sleep 8
echo "Android $(adb shell getprop ro.build.version.release) is running"
"$@"
