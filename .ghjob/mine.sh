set -o pipefail
F=examples/public/assets/curbside/maps/sterling.json
node -e '
const fs=require("fs"),f="'$F'",m=JSON.parse(fs.readFileSync(f));const lot=m.lots.find(l=>l.sign==="NIGHT BAIT");
lot.sign="LANTERN CAFE";lot.h=9;m.props.splice(m.props.findIndex(p=>p.x===-219&&p.z===-106),1);for(const x of [-236,-244])m.props.push({x,z:-107,heading:0,scale:1,kind:"bench"});m.places.spawn.x=-228;
fs.writeFileSync(f,JSON.stringify(m));'
git diff --stat | tail -1
export NO_COLOR=1 FORCE_COLOR=0; npx vitest run $(grep -lrE "curbside|director|cityMap|regional|maps/" tests --include=*.test.ts) --reporter=json --outputFile=/tmp/out.json > /tmp/out.txt 2>&1
node -e "const r=JSON.parse(require(\"fs\").readFileSync(\"/tmp/out.json\"));console.log(r.numPassedTests,\"passed\",r.numFailedTests,\"failed\");for(const f of r.testResults){if(f.message&&!f.assertionResults.length)console.log(\"FILE\",f.name,f.message.slice(0,200));for(const t of f.assertionResults)if(t.status===\"failed\")console.log(\"RED\",f.name.split(\"/tests/\")[1],\"|\",t.fullName.slice(0,140),\"|\",(t.failureMessages[0]||\"\").split(\"\\n\")[0].slice(0,160))}"
node examples/replay/extract-regions.mjs; git diff --stat; npx vitest run tests/regionalReplay.test.ts 2>&1 | tail -6
exit 0
