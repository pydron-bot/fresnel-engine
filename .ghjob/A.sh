S=/tmp/scratch/score-review
cd /home/runner/work/fresnel-engine/fresnel-engine
date > $S/A.txt
npm run typecheck > $S/tsc.txt 2>&1; echo tsc $? >> $S/A.txt
npx vite build --config vite.curbside.config.ts --outDir $S/dist/curbside --emptyOutDir > $S/build.txt 2>&1; echo build $? >> $S/A.txt
(timeout 400 node $S/drive.mjs webgpu > $S/drive1.txt 2>&1) & (timeout 500 node $S/awkward.mjs webgl > $S/awk2.txt 2>&1) &
wait
(timeout 300 node $S/drive.mjs webgl > $S/drive2.txt 2>&1) & (timeout 500 node $S/awkward.mjs webgpu > $S/awk1.txt 2>&1) &
wait
DIST=$S/dist timeout 200 xvfb-run -a node scripts/curbside-sound.mjs --standalone > $S/sound.txt 2>&1; echo sound $? >> $S/A.txt
date >> $S/A.txt; echo done >> $S/A.txt
cat $S/A.txt
