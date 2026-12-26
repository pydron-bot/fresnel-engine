set -x
sudo npx playwright install --with-deps webkit > /tmp/pw.txt 2>&1 || npx playwright install --with-deps webkit
npx playwright install webkit >/dev/null 2>&1
cp /tmp/scratch/sound3d/rev-cost/hrtf.ts /tmp/scratch/sound3d/rev-cost/hrtf.mjs .
ENGINE=webkit timeout 300 node hrtf.mjs
sed -e "s/import { chromium } from 'playwright'/import { webkit as chromium } from 'playwright'/" -e "s/chromium.launch(.*)/chromium.launch()/" scripts/sound-space.mjs > scripts/sound-space-wk.mjs
for k in sides middle passing wall clicks binaural sea echo sixty stopped; do timeout 300 node scripts/sound-space-wk.mjs --only=$k 2>&1 | tail -12; done
