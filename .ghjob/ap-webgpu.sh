npx playwright install-deps chromium > /dev/null 2>&1
npm run build:demo > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
npm run -s test:visual -- --only=curbside-northridge-night --backend=webgpu; for m in northridge-night city sterling lowkey testlake; do npm run -s test:visual -- --only=curbside-$m --backend=webgpu --approve; done
for f in scripts/visual/approved/curbside-*-webgpu.webp; do git diff --quiet -- $f || { echo "@@@pic $(basename $f)"; base64 -w 900 $f; echo "@@@endpic"; }; done
git status -s
