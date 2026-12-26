mkdir -p /tmp/scratch/still-town
bash /tmp/scratch/still-town/prep.sh || exit 1
sed -i "s/^const SLOW_SHARE = 0.15;/const SLOW_SHARE = 0;/" src/core/framePacer.ts; grep -n "SLOW_SHARE =" src/core/framePacer.ts
sed -i "s/^const PACED_COMPILES = 2;/const PACED_COMPILES = 0;/" src/webgpu/game/gamePipeline.ts; grep -n "PACED_COMPILES =" src/webgpu/game/gamePipeline.ts
npx vite build --config vite.curbside.config.ts --minify false > /tmp/scratch/build.txt 2>&1 || { tail -30 /tmp/scratch/build.txt; exit 1; }
grep -n "outDir" vite.curbside.config.ts; D=$(grep -oE "built in.*" /tmp/scratch/build.txt); echo "$D"; ls -d dist*
OUT=$(ls -d dist-curbside dist-demo/curbside 2>/dev/null | head -1); echo "out $OUT"; ls $OUT | head
timeout 1500 node scripts/still-probe.mjs --route=city,sterling --tier=phone --size=1081x499 --dir=$OUT --page=/index.html --timeout=700 --after=40 2>&1 | cut -c1-1500; echo "probe ${PIPESTATUS[0]}"
f=/tmp/scratch/frames-1.jsonx; [ -f $f ] || f=/tmp/scratch/frames-last.jsonx; ls -la /tmp/scratch/*.jsonx
node /tmp/scratch/still-town/steps.mjs $f
