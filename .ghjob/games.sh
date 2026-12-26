code=0
run() { local t=$SECONDS; "$@" > /tmp/scratch/one.out 2>&1; local c=$?; tail -n 40 /tmp/scratch/one.out | cut -c1-400; echo "=== exit $c after $((SECONDS-t)) s: $*"; [ $c = 0 ] || code=1; }
run npm run build:demo
run npm run test:curbside:sound
run npm run test:curbside:sound -- --webgl
run npm run test:sound-space
run node scripts/smoke.mjs --only=feature-sound-space
npx playwright install --with-deps webkit > /tmp/pw.out 2>&1
sed -e "s/import { chromium } from 'playwright'/import { webkit as chromium } from 'playwright'/" -e "s/chromium.launch(.*)/chromium.launch()/" scripts/sound-space.mjs > scripts/sound-space-wk.mjs
for k in fades reused thunder sides wall clicks binaural stopped; do run node scripts/sound-space-wk.mjs --only=$k; done
exit $code
