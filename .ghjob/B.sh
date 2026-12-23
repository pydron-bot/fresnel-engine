S=/tmp/scratch/score-review
cd /home/runner/work/fresnel-engine/fresnel-engine
date > $S/B.txt
node scripts/curbside-music.mjs --json=$S/full.json > $S/music.txt 2>&1; echo music $? >> $S/B.txt
node scripts/curbside-music.mjs --lite --json=$S/lite.json > $S/lite.txt 2>&1; echo lite $? >> $S/B.txt
npx vitest run --maxWorkers=2 > $S/vitest.txt 2>&1; echo vitest $? >> $S/B.txt
date >> $S/B.txt; echo done >> $S/B.txt
cat $S/B.txt
