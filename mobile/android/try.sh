#!/bin/bash
# On a running emulator: draws every widget state, opens the app and puts the
# widgets on the Home Screen. Pictures and the phone's log land in $1.
out=$1
app=dk.koertilmandoe.app
cd "$(dirname "$0")"
adb install -r -g app/build/outputs/apk/debug/app-debug.apk
adb install -r -g app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell cmd locale set-app-locales $app --user 0 --locales da-DK
adb shell settings put global window_animation_scale 0
# The Home Screen is slow to start here, and its "isn't responding" would cover everything.
adb shell settings put global hide_error_dialogs 1
adb shell am kill-all
sleep 45
adb shell input keyevent HOME
sleep 15
adb logcat -c
result=0
for test in PicturesTest HomeScreenTest; do
  adb shell am instrument -w -e class $app.$test $app.test/androidx.test.runner.AndroidJUnitRunner | tee -a "$out/test.log"
done
grep -qE "FAILURES|Process crashed|INSTRUMENTATION_FAILED" "$out/test.log" && result=1
grep -c "^OK" "$out/test.log" | grep -qx 2 || result=1
adb exec-out screencap -p > "$out/last.png"
adb pull /sdcard/Android/data/$app/files/pictures "$out/" && mv "$out"/pictures/* "$out/" && rmdir "$out/pictures"
adb logcat -d | grep -iE "koertil|AndroidRuntime|WM-|RemoteViews|AppWidget" | tail -500 > "$out/phone.log"
exit $result
