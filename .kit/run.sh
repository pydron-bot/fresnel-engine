# run.sh <name> <os prefix or ''> <pages>
N=$1; OS=$2; PAGES=$3; H=$(cd "$(dirname "$0")" && pwd); OUT=$RUNNER_TEMP/out; mkdir -p $OUT/shots; LOG=$OUT/log.txt; : > $LOG
pic() { sips -s format jpeg -s formatOptions 45 -Z 760 "$1" --out "$1.jpg" >/dev/null 2>&1; echo "@@@ pic $2"; base64 -i "$1.jpg" | fold -w 900; echo "@@@ endpic"; }
xcodebuild -version | tr '\n' ' '; which xcodegen || brew install xcodegen 2>&1 | tail -1
RT=$(xcrun simctl list runtimes -j | node -e 'const r=JSON.parse(require("fs").readFileSync(0)).runtimes.filter(x=>x.isAvailable&&/iOS/.test(x.name)&&x.version.startsWith(process.argv[1]||"")).sort((a,b)=>b.version.localeCompare(a.version,undefined,{numeric:true}));console.error(r.map(x=>x.name).join(", "));console.log(r.map(x=>x.identifier).join(" "))' "$OS")
xcrun simctl list devicetypes | grep -E "iPhone (15|16|17|18)" | head -20
D=; for R in $RT; do case $R in *iPhone*) continue;; esac; for T in "iPhone 16" "iPhone 15 Pro" "iPhone 17 Pro" "iPhone 17"; do [ -n "$D" ] || { D=$(xcrun simctl create probe "$T" $R 2>/dev/null | grep -oE '[0-9A-F]{8}-[0-9A-F-]{27}' | tail -1); [ -n "$D" ] && echo "$T $R $D"; }; done; done
ROOT=$PWD SIM=$D node $H/serve.mjs 4555 $LOG $OUT/shots "$PAGES" & SV=$!
xcrun simctl boot $D; xcrun simctl bootstatus $D | tail -1
cd $H && xcodegen generate -q; for t in 1 2; do xcodebuild test -project Probe.xcodeproj -scheme Probe -destination "id=$D" -derivedDataPath $RUNNER_TEMP/dd > $OUT/build.txt 2>&1; echo "xcodebuild $? try $t"; grep -q "# the end" $LOG && break; grep "error:" $OUT/build.txt | head -5; done
grep -E "error:|Test Case|passed|failed" $OUT/build.txt | head -30
for f in $(ls -tr $OUT/shots/*.png); do pic $f $(basename $f .png); done
for f in $OUT/shots/*.tree; do [ -f "$f" ] && { echo "@@@ tree $(basename $f)"; grep -E "label:|Sheet|Popover" "$f" | sed 's/^ *//' | cut -c1-200 | head -150; echo; }; done
echo "@@@ log $N"; cat $LOG; echo "@@@ endlog"; kill $SV
