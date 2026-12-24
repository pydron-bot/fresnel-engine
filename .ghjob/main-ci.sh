cd /home/runner/work/fresnel-engine/fresnel-engine
git fetch -q --depth 1 origin wip/ci && git checkout -q FETCH_HEAD -- scripts || exit 8
git fetch -q --depth 1 origin main && git checkout -q FETCH_HEAD -- examples src || exit 8
mkdir -p /tmp/scratch/chime; npx vite build --config vite.curbside.config.ts --outDir /tmp/scratch/chime/dist/curbside --emptyOutDir > /tmp/scratch/chime/build.log 2>&1 || exit 9
bad=0; for i in 1 2 3; do if DIST=/tmp/scratch/chime/dist timeout 500  node scripts/curbside-sound.mjs --standalone > /tmp/scratch/chime/r$i.txt 2>&1; then echo "run $i passed"; else bad=1; echo "run $i FAILED"; fi; grep -E 'preview|TEXT|Timeout|Assert|passed' /tmp/scratch/chime/r$i.txt | head -5; done; exit $bad
