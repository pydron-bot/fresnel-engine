# look.sh <what: ios|mac> <from> <query> <name>
W=$1; FROM=$2; Q=$3; N=$4; OUT=$RUNNER_TEMP/out; mkdir -p $OUT; LOG=$OUT/$N.txt; : > $LOG
node $GITHUB_WORKSPACE/.safari/serve.mjs 4555 "$FROM" $LOG & SV=$!
sleep 2
pic() { sips -s format jpeg -s formatOptions 45 -Z 1000 "$1" --out "$1.jpg" >/dev/null; echo "@@@ pic $2"; base64 -i "$1.jpg" | fold -w 900; echo "@@@ endpic"; }
if [ $W = ios ]; then
  D=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices;const a=Object.entries(d).filter(([k])=>/iOS/.test(k)).sort(([x],[y])=>y.localeCompare(x,undefined,{numeric:true})).flatMap(([k,v])=>v.map(x=>[k,x]));const p=a.find(([,x])=>/iPhone \d+ Pro$/.test(x.name));console.error(p[0],p[1].name);console.log(p[1].udid)')
  time xcrun simctl boot $D; time xcrun simctl bootstatus $D | tail -1
  xcrun simctl openurl $D "http://localhost:4555/frame.html$Q"
  for i in 1 2 3 4 5; do sleep ${STEP:-60}; xcrun simctl io $D screenshot $OUT/$N-$i.png >/dev/null 2>&1; [ $i -ge 3 ] && pic $OUT/$N-$i.png $N-$i; done
else
  sw_vers | tr '\n' ' '; sudo safaridriver --enable; safaridriver -p 4600 & DR=$!; sleep 3
  SID=$(curl -s -X POST localhost:4600/session -H 'content-type: application/json' -d '{"capabilities":{"alwaysMatch":{"browserName":"safari"}}}' | tee /dev/stderr | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).value.sessionId)')
  B=localhost:4600/session/$SID; J='content-type: application/json'
  curl -s -X POST $B/window/rect -H "$J" -d '{"x":0,"y":0,"width":860,"height":520}' >/dev/null
  curl -s -m 200 -X POST $B/url -H "$J" -d "{\"url\":\"http://localhost:4555/game/$Q\"}"
  for i in 1 2 3 4 5; do sleep ${STEP:-60}; curl -s -m 60 $B/screenshot | node -e 'process.stdout.write(Buffer.from(JSON.parse(require("fs").readFileSync(0)).value,"base64"))' > $OUT/$N-$i.png; [ $i -ge 3 ] && pic $OUT/$N-$i.png $N-$i; done
  curl -s -X DELETE $B >/dev/null; kill $DR
fi
echo "@@@ log $N"; sort $LOG | uniq -c | sort -k2 -n | cut -c1-1700 | head -200; echo "@@@ endlog"
kill $SV
