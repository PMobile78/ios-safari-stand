#!/bin/bash
# run.sh <runtime, e.g. iOS-26-5> <device, e.g. "iPhone 17e"> <tests, e.g. "RenameBefore RenameAfter">
# Everything lands in /tmp/stand
set -uo pipefail
RUNTIME="com.apple.CoreSimulator.SimRuntime.$1"
DEVICE="$2"
ONLY=(); for name in $3; do ONLY+=("-only-testing:UITests/KeyboardTests/test$name"); done
OUT=/tmp/stand
rm -rf "$OUT" && mkdir -p "$OUT"

node server.mjs site "$OUT/page.log" 8080 & SERVER=$!

UDID=$(xcrun simctl create stand "$DEVICE" "$RUNTIME") || { xcrun simctl list runtimes devicetypes; exit 1; }
echo "device $UDID"

# The on-screen keyboard, not the Mac's one
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
defaults write com.apple.iphonesimulator DevicePreferences -dict-add "$UDID" '<dict><key>ConnectHardwareKeyboard</key><false/></dict>'

# The build and the first boot take a minute or two each and do not depend on each other
xcodegen generate --quiet
xcodebuild build-for-testing -project Stand.xcodeproj -scheme Stand -destination "id=$UDID" -derivedDataPath dd > "$OUT/build.log" 2>&1 & BUILD=$!
xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b > /dev/null
# No "slide to type" lesson over the keyboard
xcrun simctl spawn "$UDID" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
xcrun simctl openurl "$UDID" "http://localhost:8080/?warmup"
wait $BUILD || { grep -E "error:|BUILD FAILED" "$OUT/build.log"; exit 1; }
xcrun simctl io "$UDID" screenshot "$OUT/00-warmup.png"

xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT/run.mp4" & VIDEO=$!
xcodebuild test-without-building -project Stand.xcodeproj -scheme Stand -destination "id=$UDID" -derivedDataPath dd "${ONLY[@]}" > "$OUT/test.log" 2>&1
STATUS=$?
kill -INT $VIDEO; wait $VIDEO
kill $SERVER
grep -E "STAND|error:|TEST" "$OUT/test.log" | tail -120
ls "$OUT"
exit $STATUS
