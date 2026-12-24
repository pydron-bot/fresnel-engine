npx playwright install-deps chromium > /dev/null 2>&1
npm run build:demo > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
for b in webgpu webgl; do timeout 1500 node scripts/crossing-probe.mjs --route=northridge,testlake,northridge,testlake,northridge --tier=phone --backend=$b || exit 1; done
