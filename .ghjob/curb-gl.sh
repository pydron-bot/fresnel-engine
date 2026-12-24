mkdir -p /tmp/scratch/visual-review/2 /tmp/scratch/visual-review/out /tmp/scratch/visual-review/keep2
npm run build:demo > /tmp/scratch/visual-review/2/build.log 2>&1 || exit 9
node scripts/visual/run.mjs --out=/tmp/scratch/visual-review/out --keep=/tmp/scratch/visual-review/keep2 --backend=webgl --only=curbside > /tmp/scratch/visual-review/2/curb-gl.log 2>&1; c=$?; echo exit $c >> /tmp/scratch/visual-review/2/curb-gl.log; tail -40 /tmp/scratch/visual-review/2/curb-gl.log; exit $c
