# look.sh <ios|mac> <from> <name> <query> [<query> ...]: one Mac, several looks one after the other
W=$1; FROM=$2; N=$3; shift 3; OUT=$RUNNER_TEMP/out; mkdir -p $OUT; HERE=$GITHUB_WORKSPACE/.safari
now() { date +%s; }
pic() { sips -s format jpeg -s formatOptions 40 -Z 900 "$1" --out "$1.jpg" >/dev/null 2>&1; echo "@@@ pic $2"; base64 -i "$1.jpg" | fold -w 900; echo "@@@ endpic"; }
if [ $W = ios ]; then
  D=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices;const a=Object.entries(d).filter(([k])=>/iOS/.test(k)).sort(([x],[y])=>y.localeCompare(x,undefined,{numeric:true})).flatMap(([k,v])=>v.map(x=>[k,x]));const p=a.find(([,x])=>/iPhone \d+ Pro$/.test(x.name))||a.find(([,x])=>/iPhone/.test(x.name));console.error(p[0],p[1].name);console.log(p[1].udid)')
  xcrun simctl boot $D; xcrun simctl bootstatus $D | tail -1
else
  sw_vers | tr '\n' ' '; sudo safaridriver --enable; safaridriver -p 4600 & DR=$!; sleep 3
fi
P=4555; k=0
for Q in "$@"; do k=$((k+1)); P=$((P+1)); M=$N-$k; LOG=$OUT/$M.txt; : > $LOG; : > $LOG.shots
  node $HERE/serve.mjs $P "$FROM" $LOG & SV=$!
  sleep 2
  if [ $W = ios ]; then xcrun simctl openurl $D "http://localhost:$P/frame.html$Q"
  else
    SID=$(curl -s -X POST localhost:4600/session -H 'content-type: application/json' -d '{"capabilities":{"alwaysMatch":{"browserName":"safari","pageLoadStrategy":"none"}}}' | tee /dev/stderr | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).value.sessionId)')
    B=localhost:4600/session/$SID; J='content-type: application/json'
    curl -s -X POST $B/window/rect -H "$J" -d '{"x":0,"y":0,"width":860,"height":520}' >/dev/null
    curl -s -m 60 -X POST $B/url -H "$J" -d "{\"url\":\"http://localhost:$P/game/$Q\"}"
  fi
  E=$(( $(now) + ${EACH:-480} )); i=0
  while [ $(now) -lt $E ]; do
    L=$(sed -n "$((i+1))p" $LOG.shots); if [ -z "$L" ]; then sleep 0.5; continue; fi
    i=$((i+1)); [ "$L" = END ] && break
    if [ "$L" = BACKGROUND ]; then
      [ $W = ios ] && { xcrun simctl launch $D com.apple.Preferences; sleep 9; xcrun simctl launch $D com.apple.mobilesafari; }
      continue
    fi
    if [ $W = ios ]; then xcrun simctl io $D screenshot $OUT/$M-$L.png >/dev/null 2>&1
    else curl -s -m 60 $B/screenshot | node -e 'process.stdout.write(Buffer.from(JSON.parse(require("fs").readFileSync(0)).value,"base64"))' > $OUT/$M-$L.png; fi
    pic $OUT/$M-$L.png $M-$L
  done
  if [ $(now) -ge $E ]; then [ $W = ios ] && { xcrun simctl io $D screenshot $OUT/$M-late.png >/dev/null 2>&1; pic $OUT/$M-late.png $M-late; }; fi
  echo "@@@ log $M"; sed -E 's/[0-9]{1,2}:[0-9]{2} ([ap]m)/&/' $LOG | cut -c1-900 | head -400; echo "@@@ endlog"
  [ $W = mac ] && curl -s -X DELETE $B >/dev/null
  kill $SV
done
[ $W = mac ] && kill $DR
xcrun simctl spawn ${D:-booted} log show --last 40m --style compact --predicate 'process CONTAINS "WebKit.GPU" OR process == "ReportCrash"' 2>/dev/null | grep -iE 'error|fault|jetsam|crash|webgpu|metal' | tail -40 | cut -c1-300 | sed 's/^/SYS /'
true
