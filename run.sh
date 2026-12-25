#!/bin/bash
# run.sh <runtime, e.g. iOS-26-5> <device, e.g. "iPhone 17e"> [scenario ...]: everything lands in /tmp/stand
set -uo pipefail
RUNTIME="com.apple.CoreSimulator.SimRuntime.$1"; DEVICE="$2"; shift 2
OUT=/tmp/stand
rm -rf "$OUT" && mkdir -p "$OUT"

UDID=$(xcrun simctl create stand "$DEVICE" "$RUNTIME") || { xcrun simctl list runtimes devicetypes; exit 1; }
# The on-screen keyboard, not the Mac's one
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
defaults write com.apple.iphonesimulator DevicePreferences -dict-add "$UDID" '<dict><key>ConnectHardwareKeyboard</key><false/></dict>'

date +"%T boot"; xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b > /dev/null; date +"%T booted"
for i in 1 2 3 4 5; do xcrun simctl launch "$UDID" com.apple.mobilesafari && break; sleep 10; done; sleep 10; date +"%T Safari is up"
# No "slide to type" lesson over the keyboard
xcrun simctl spawn "$UDID" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true

# Recording slows the simulator down: only on request
if [ -n "${VIDEO:-}" ]; then xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT/run.mp4" & RECORDER=$!; fi
# "fonts" as the only scenario: the font page, which needs no touches
if [ "${1:-}" = "fonts" ]; then node fonts.mjs "$UDID" "$OUT"; else RUNTIME="$RUNTIME" AXE_HID_STABILIZATION_MS=200 node drive.mjs "$UDID" "$OUT" "$@"; fi
if [ -n "${RECORDER:-}" ]; then kill -INT $RECORDER; wait $RECORDER; fi
date +"%T done"; ls "$OUT"
