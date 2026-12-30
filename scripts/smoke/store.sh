#!/usr/bin/env bash
# Store screenshots (1080x1920, no banner): title, a suitcase half packed, a box packed, the daily box, levels, the car boot.
PKG=com.anuragstpl.packit
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
source "$(dirname "$0")/${STORE_HEAD:-store-head.sh}"

# Replaces the app's save with a ready-made one (a few hours of play) and reopens the app.
seed() {
  local p
  p=$(adb shell run-as "$PKG" find . -name progress.json 2>/dev/null | head -1 | tr -d '\r')
  [ -z "$p" ] && { echo "no save file found"; return; }
  adb shell am force-stop "$PKG"; sleep 1
  adb shell "run-as $PKG sh -c 'cat > $p'" < "$HERE/store-seed.json"
  adb shell run-as "$PKG" cat "$p" | head -c 120; echo
  adb shell am start -W -n "$PKG/.MainActivity" >/dev/null
  sleep 12; calm
  connect
  noads
  nobanner
}

store_setup
js "__g.pack(1, 0, 200)"
seed
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,3500)); return 'ok'})()"
sshot 1-title 1
js "__g.pack(16, 4, 300)"
sshot 2-suitcase 1
js "__g.pack(9, 0, 250)"
sshot 3-packed 0.3
js "__g.pack(0, 3, 300)"
sshot 4-daily 1
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,3500)); [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Levels')).click(); await new Promise(r=>setTimeout(r,1500)); return 'ok'})()"
sshot 5-levels 1
js "__g.pack(38, 6, 300)"
sshot 6-boot 1
finish
