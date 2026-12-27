git fetch -q --depth 1 origin wip/next-land
git checkout -q FETCH_HEAD -- examples/curbside-city/island/sky.ts
npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city,curbside-northpass --skip=curbside-city-high --backend=both --out=/tmp/vd --keep=/tmp/keep; ls /tmp/vd /tmp/keep
for f in /tmp/keep/*northpass-night-webgl* /tmp/keep/*city-day-webgl*; do echo "@@pic $(basename $f)"; base64 -w 900 $f; echo "@@end"; done
