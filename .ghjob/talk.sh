set -o pipefail
F=examples/public/assets/curbside/maps/sterling.json
node -e '
const fs=require("fs"),f="'$F'",m=JSON.parse(fs.readFileSync(f));const lot=m.lots.find(l=>l.sign==="NIGHT BAIT");
m.content.jobs[0].reward=900;m.content.jobs[0].intro[0].text="Three copies. Bring them all.";m.content.races[0].points[1]=[-130,-95];
fs.writeFileSync(f,JSON.stringify(m));'
git diff --stat | tail -1
npx vitest run $(grep -lrE "curbside|director|studio|region|places|cityMap|map" tests --include=*.test.ts) --reporter=dot > /tmp/out.txt 2>&1
grep -E "^ *(FAIL|Test Files|Tests)|AssertionError|Error:" /tmp/out.txt | sed 's/\x1b\[[0-9;]*m//g' | sort | uniq -c | cut -c1-260 | head -70
node examples/replay/extract-regions.mjs; git diff --stat; npx vitest run tests/regionalReplay.test.ts 2>&1 | tail -6
exit 0
