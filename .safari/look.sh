# look.sh <ios|mac> <from> <name> <query> [<query> ...]: one Mac, several looks one after the other
W=$1; FROM=$2; N=$3; shift 3; OUT=$RUNNER_TEMP/out; mkdir -p $OUT; HERE=$GITHUB_WORKSPACE/.safari
now() { date +%s; }
pic() { sips -s format jpeg -s formatOptions 40 -Z 900 "$1" --out "$1.jpg" >/dev/null 2>&1; echo "@@@ pic $2"; base64 -i "$1.jpg" | fold -w 900; echo "@@@ endpic"; }
if [ $W = ios ]; then
  D=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices;const a=Object.entries(d).filter(([k])=>/iOS/.test(k)).sort(([x],[y])=>y.localeCompare(x,undefined,{numeric:true})).flatMap(([k,v])=>v.map(x=>[k,x]));const p=a.find(([,x])=>/iPhone \d+ Pro$/.test(x.name))||a.find(([,x])=>/iPhone/.test(x.name));console.error(p[0],p[1].name);console.log(p[1].udid)')
  xcrun simctl boot $D; xcrun simctl bootstatus $D | tail -1
  # WebKit's own switch for WebGPU on a virtual machine, which every GitHub Mac is
  for d in -g com.apple.WebKit.GPU com.apple.mobilesafari com.apple.WebKit; do xcrun simctl spawn $D defaults write $d WebKitAllowWebGPUOnVMs -bool YES; defaults write $d WebKitAllowWebGPUOnVMs -bool YES; done
else
  sw_vers | tr '\n' ' '; system_profiler SPDisplaysDataType | grep -iE 'chipset|metal|vendor' ; defaults read /Applications/Safari.app/Contents/Info CFBundleShortVersionString; defaults write com.apple.Safari ShowOverlayStatusBar -bool false; for d in -g com.apple.WebKit.GPU com.apple.Safari com.apple.WebKit; do defaults write $d WebKitAllowWebGPUOnVMs -bool YES; sudo defaults write $d WebKitAllowWebGPUOnVMs -bool YES; done
  mkdir -p ~/Library/Containers/com.apple.Safari/Data/Library/Preferences 2>/dev/null; sysctl kern.hv_vmm_present; open -a Safari; sleep 12
fi
PAGE=game/; [ -n "$SMALL" ] && PAGE=small.html
[ $W = mac ] && swiftc -O $HERE/hang.swift -o $OUT/hang
P=4555; k=0
for Q in "$@"; do k=$((k+1)); P=$((P+1)); M=$N-$k; LOG=$OUT/$M.txt; : > $LOG; : > $LOG.shots
  node $HERE/serve.mjs $P "$FROM" $LOG & SV=$!
  sleep 2
  if [ $W = ios ]; then xcrun simctl openurl $D "http://localhost:$P/frame.html$Q"
  else
    open -a Safari "http://localhost:$P/$PAGE$Q"; sleep 20; [ -s $LOG ] || { screencapture -x $OUT/$M-start.png; pic $OUT/$M-start.png $M-start; open "http://localhost:$P/$PAGE$Q"; }
  fi
  E=$(( $(now) + ${EACH:-480} )); i=0
  while [ $(now) -lt $E ]; do
    L=$(sed -n "$((i+1))p" $LOG.shots); if [ -z "$L" ]; then sleep 0.5; continue; fi
    i=$((i+1)); [ "$L" = END ] && break
    if [ "$L" = HANG ]; then { [ -x $OUT/hang ] || swiftc -O $HERE/hang.swift -o $OUT/hang; $OUT/hang; } 2>&1 | sed 's/^/HANG /' & continue; fi
    if [ "$L" = BACKGROUND ]; then
      [ $W = ios ] && { xcrun simctl launch $D com.apple.Preferences; sleep 9; xcrun simctl launch $D com.apple.mobilesafari; }
      [ $W = mac ] && { open -a TextEdit; sleep 9; open -a Safari; }
      continue
    fi
    if [ $W = ios ]; then xcrun simctl io $D screenshot $OUT/$M-$L.png >/dev/null 2>&1
    else screencapture -x $OUT/$M-$L.png; fi
    pic $OUT/$M-$L.png $M-$L
  done
  if [ $(now) -ge $E ]; then if [ $W = ios ]; then xcrun simctl io $D screenshot $OUT/$M-late.png >/dev/null 2>&1; else screencapture -x $OUT/$M-late.png; fi; pic $OUT/$M-late.png $M-late; fi
  echo "@@@ log $M"; sed -E 's/[0-9]{1,2}:[0-9]{2} ([ap]m)/&/' $LOG | cut -c1-1900 | head -400; echo "@@@ endlog"
  [ $W = mac ] && { osascript -e 'quit app "Safari"' >/dev/null 2>&1 & sleep 6; pkill -x Safari; sleep 3; }
  kill $SV
done
if [ $W = ios ]; then xcrun simctl spawn $D log show --last 40m --style compact --predicate 'process CONTAINS "WebKit.GPU" AND messageType >= 16' 2>/dev/null | tail -40 | cut -c1-400 | sed 's/^/SYS /'
else
  sudo log show --last 40m --style compact --predicate 'process CONTAINS "WebKit" AND (messageType >= 16 OR eventMessage CONTAINS "command buffer" OR eventMessage CONTAINS "ProcessDidTerminate" OR eventMessage CONTAINS "memory limit")' 2>/dev/null | grep -iE 'command buffer|error|crash|metal|webgpu|memory' | grep -vE 'sandbox|CFPref|NSURL|nw_' | awk '{k=$0; sub(/^[^)]*\)/,"",k); if(n[k]++<3)print}' | tail -12 | cut -c1-300 | sed 's/^/SYS /'
  for d in ~/Library/Logs/DiagnosticReports /Library/Logs/DiagnosticReports; do sudo ls -t $d 2>/dev/null | grep -iE 'webkit|safari|jetsam|gpu|mtl' | head -2 | while read -r f; do echo "CRASH $d/$f"; sudo cat "$d/$f" | node $HERE/crash.mjs; done; done
fi
true
