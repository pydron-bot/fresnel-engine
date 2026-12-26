cp /tmp/scratch/sound3d/bench/cost.mjs ./cost-tmp.mjs
npx playwright install --with-deps webkit > /dev/null 2>&1
node cost-tmp.mjs chromium; node cost-tmp.mjs webkit; nproc
