cp /tmp/scratch/sound3d/bench/cost2.mjs ./cost-tmp.mjs
timeout 400 npx playwright install --with-deps webkit > /dev/null 2>&1; echo webkit $?
timeout 300 node cost-tmp.mjs chromium
timeout 500 node cost-tmp.mjs webkit
