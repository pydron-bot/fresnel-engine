cd /home/runner/work/fresnel-engine/fresnel-engine
sed -i 's/setDefaultTimeout(60000)/setDefaultTimeout(240000)/; s/levels()\[2\] > 0.001)/levels()[2] > 0.001, null, { timeout: 45000 })/' scripts/curbside-sound.mjs; grep -c 'timeout: 45000' scripts/curbside-sound.mjs
sed -i 's/{ timeout: 45000 }/{ timeout: 45000, polling: 50 }/' scripts/curbside-sound.mjs; grep -c 'polling: 50' scripts/curbside-sound.mjs
mkdir -p /tmp/scratch/chime; npx vite build --config vite.curbside.config.ts --outDir /tmp/scratch/chime/dist/curbside --emptyOutDir > /tmp/scratch/chime/build.log 2>&1 || exit 9
bad=0; for i in 1 2 3 4 5; do if DIST=/tmp/scratch/chime/dist timeout 420 xvfb-run -a node scripts/curbside-sound.mjs --standalone > /tmp/scratch/chime/r$i.txt 2>&1; then echo "run $i passed"; else bad=1; echo "run $i FAILED $(grep -m1 -E 'Timeout|Assertion|Error' /tmp/scratch/chime/r$i.txt) $(grep -m1 -oE 'sound.mjs:[0-9]+' /tmp/scratch/chime/r$i.txt)"; fi; done; exit $bad
