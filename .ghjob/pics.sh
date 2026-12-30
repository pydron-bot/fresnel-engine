mkdir -p /tmp/scratch/out
npm run -s build:site > /tmp/b.log 2>&1 || { tail -20 /tmp/b.log; exit 1; }
node scripts/visual/run.mjs --backend=both --only=curbside-northridge --skip=curbside-northridge-high --out=/tmp/vd | cut -c1-120
for f in /tmp/vd/*.webp; do base64 -w 3000 $f > /tmp/scratch/out/$(basename $f .webp).txt; wc -c $f; done
true
