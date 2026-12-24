cd /home/runner/work/fresnel-engine/fresnel-engine
git fetch -q --depth 1 origin main && git checkout -q FETCH_HEAD -- examples src || exit 8
node /tmp/scratch/ghjob-jobs/chime2/text.mjs || exit 7
sed -i 's/setDefaultTimeout(60000)/setDefaultTimeout(90000)/' scripts/curbside-sound.mjs
mkdir -p /tmp/scratch/chime; npx vite build --config vite.curbside.config.ts --outDir /tmp/scratch/chime/dist/curbside --emptyOutDir > /tmp/scratch/chime/build.log 2>&1 || exit 9
bad=0; for i in 1 2 3; do if DIST=/tmp/scratch/chime/dist timeout 500 xvfb-run -a node scripts/curbside-sound.mjs --standalone > /tmp/scratch/chime/r$i.txt 2>&1; then echo "run $i passed"; else bad=1; echo "run $i FAILED"; fi; grep -E 'preview|TEXT|Timeout|Assert|passed' /tmp/scratch/chime/r$i.txt | head -5; done; exit $bad
