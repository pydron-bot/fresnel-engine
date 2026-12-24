# run.sh <name> <ios prefix> <versions>
N=$1; OS=$2; V=$3; H=$(cd "$(dirname "$0")" && pwd); OUT=$RUNNER_TEMP/out; mkdir -p $OUT/shots; LOG=$OUT/log.txt; : > $LOG
pic() { sips -s format jpeg -s formatOptions 45 -Z 700 "$1" --out "$1.jpg" >/dev/null 2>&1; echo "@@@ pic $2"; base64 -i "$1.jpg" | fold -w 900; echo "@@@ endpic"; }
npm ci >/dev/null 2>&1; git fetch -q --depth=1 origin main; git worktree add -q $PWD/old FETCH_HEAD; cp scripts/curbside-screens/page.ts old/scripts/curbside-screens/page.ts
ROOTS=; for v in ${V//,/ }; do [ $v = old ] && ROOTS+=",old=$PWD/old" || ROOTS+=",new=$PWD"; done
node $H/serve.mjs 4555 $LOG $OUT/shots "${ROOTS#,}" & SV=$!
xcodebuild -version | tr '\n' ' '; which xcodegen || brew install xcodegen 2>&1 | tail -1
RT=$(xcrun simctl list runtimes -j | node -e 'const r=JSON.parse(require("fs").readFileSync(0)).runtimes.filter(x=>x.isAvailable&&/iOS/.test(x.name)&&x.version.startsWith(process.argv[1]||"")).sort((a,b)=>b.version.localeCompare(a.version,undefined,{numeric:true}));console.error(r.map(x=>x.name).join(", "));console.log(r[0].identifier)' "$OS")
D=; for T in "iPhone 16" "iPhone 15 Pro" "iPhone 17"; do D=$(xcrun simctl create probe "$T" $RT) && echo "$T $RT" && break; done
xcrun simctl boot $D; xcrun simctl bootstatus $D | tail -1
curl -s --retry 60 --retry-connrefused --retry-delay 2 --max-time 10 http://127.0.0.1:4555/pages; for i in $(seq 60); do curl -s http://127.0.0.1:4555/pages | grep -q new= && break; sleep 2; done; curl -s -o /dev/null -w "%{http_code}\n" "http://127.0.0.1:4556/scripts/curbside-screens/index.html"
cd $H && xcodegen generate -q && xcodebuild test -project Probe.xcodeproj -scheme Probe -destination "id=$D" -derivedDataPath $RUNNER_TEMP/dd > $OUT/build.txt 2>&1; echo "xcodebuild $?"
grep -E "error:|Test Case|passed|failed|Undefined|exception" $OUT/build.txt | head -30
for f in $(ls -tr $OUT/shots/*.png); do pic $f $(basename $f .png); done
echo "@@@ log $N"; cat $LOG; echo "@@@ endlog"; kill $SV
