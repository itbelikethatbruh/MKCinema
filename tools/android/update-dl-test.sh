#!/bin/bash
# 1.17.10 own update download on an emulator (see .github/workflows/android-update-test.yml, job own-download).
# $APK is a test build that calls itself 1.0.0 and is signed with a throwaway key, so the live update (signed with the
# real key) must download in full, then be refused by the app's signature check. Seeing that refusal on the page
# proves the download itself worked without Android's DownloadManager. Needs a booted emulator, $APK, $OUT.
set -u
mkdir -p "$OUT"; P=com.mkcinema.app
note() { echo "[$(date +%T)] $*" | tee -a "$OUT/steps.txt"; }
# uiautomator dump fails ("could not get idle state") while Home's banner moves; retry, and keep the old dump out
screen() { local i; for i in 1 2 3 4; do adb shell rm -f /sdcard/ui.xml; timeout 25 adb shell uiautomator dump /sdcard/ui.xml 2>/dev/null | grep -q "dumped to" && break; sleep 2; done; timeout 15 adb shell cat /sdcard/ui.xml 2>/dev/null | python3 -c "
import sys, re, html; x = sys.stdin.read(); print(' | '.join(html.unescape(t) for t in re.findall(r'(?:text|content-desc)=\"([^\"]+)\"', x)))"; }
# 12-08: fresh installs open on the first-run screens (language, then any start screens). The update waits until they
# are done, so tap through them. tap "<exact text>" taps the centre of the first node with that text or description.
tap() { timeout 25 adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; local xy; xy=$(timeout 15 adb shell cat /sdcard/ui.xml 2>/dev/null | python3 -c "
import sys, re, html; x = sys.stdin.read(); want = sys.argv[1]
for m in re.finditer(r'<node [^>]*>', x):
    n = m.group(0); t = re.search(r'text=\"([^\"]*)\"', n); d = re.search(r'content-desc=\"([^\"]*)\"', n); b = re.search(r'bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"', n)
    if b and want in (html.unescape(t.group(1)).strip() if t else '', html.unescape(d.group(1)).strip() if d else ''):
        x1, y1, x2, y2 = map(int, b.groups()); print((x1 + x2) // 2, (y1 + y2) // 2); break" "$1"); [ -n "$xy" ] && adb shell input tap $xy && note "tapped $1"; }
adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0
sleep 45
adb install -r "$APK" 2>&1 | tee -a "$OUT/steps.txt"
adb shell appops set $P REQUEST_INSTALL_PACKAGES allow
adb logcat -c; adb logcat -v time > "$OUT/logcat.txt" 2>&1 & LC=$!
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
note "opened the test app (calls itself 1.0.0)"
res=FAIL; seenMB=""; skipped=""; again=""
for i in $(seq 1 60); do
  sleep 5
  # the emulator sometimes kills the app right after it opens (a Google Play services restart takes it down): reopen it
  if [ -z "$(adb shell pidof $P 2>/dev/null | tr -d '\r')" ] && [ "${reopened:-0}" -lt 3 ]; then reopened=$(( ${reopened:-0} + 1 ))
    adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; note "the app was not running: opened it again"; continue; fi
  s=$(screen)
  if echo "$s" | grep -q "Choose your language"; then tap "Continue →" || tap "Continue"; continue; fi
  # other first-run questions (creators on Home, tour, ...): skip them, never touch the update itself
  # (once per screen: Home itself can hold a hidden "Skip", and tapping it again and again only moves Home around)
  if [ "$s" != "$skipped" ] && ! echo "$s" | grep -qE "MB of|update|Update"; then for w in "Skip" "Skip tour" "Not now" "No thanks"; do echo "$s" | grep -qE "(^|\| )$w( \||$)" && tap "$w" && { skipped="$s"; continue 2; }; done; fi
  # first run done: the update check ran under those screens (its message went with them), so open the app again once
  if [ -n "$skipped" ] && [ -z "$again" ] && echo "$s" | grep -q "Library"; then again=1; adb shell am force-stop $P; sleep 2
    adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; note "first run done: opened the app again"; continue; fi
  m=$(echo "$s" | grep -oE "[0-9.]+ MB of [0-9.]+ MB[^|]*" | head -1); [ -n "$m" ] && { seenMB="$m"; note "progress: $m"; }
  if echo "$s" | grep -q "not signed by MKCinema"; then note "page: $(echo "$s" | grep -oE "The update did not finish[^|]*\| [^|]*")"; res=PASS; break; fi
  if echo "$s" | grep -qiE "did not start|Reason:"; then note "page: $s"; break; fi
done
[ "$res" = PASS ] || note "last screen: $(screen | cut -c1-1500)"
adb exec-out screencap -p > "$OUT/end.png"
note "RESULT: $res (progress seen: ${seenMB:-none})"
kill $LC 2>/dev/null
grep -iE "mkcinema|mk-update|AndroidRuntime|FATAL" "$OUT/logcat.txt" | grep -v Accessibility > "$OUT/logcat-app.txt"
[ "$res" = PASS ]
