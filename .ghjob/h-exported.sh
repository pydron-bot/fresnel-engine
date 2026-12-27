npm run typecheck || exit 7
export HOW=unedited NO_COLOR=1; cp /tmp/scratch/planted/with/swap.ts swap-maps.ts; npx vite-node swap-maps.ts || exit 9; rm -f swap-maps.ts
npx vitest run --reporter=json --outputFile=/tmp/scratch/r.out > /tmp/scratch/full.out 2>&1; c=$?
node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/r.out"));console.log("tests",r.numTotalTests,"failed",r.numFailedTests);for(const f of r.testResults){if(!f.assertionResults.length&&f.status=="failed")console.log("F",f.name.replace(/.*tests/,"tests"),f.message.slice(0,200));for(const t of f.assertionResults)if(t.status=="failed")console.log("F",f.name.replace(/.*tests/,"tests"),">",t.fullName.slice(0,150),"=>",(t.failureMessages[0]||"").split("\n")[0].slice(0,180))}'
exit $c
