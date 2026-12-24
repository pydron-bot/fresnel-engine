mkdir -p /tmp/scratch
npm run build:site > /tmp/scratch/build.txt 2>&1 || { tail -40 /tmp/scratch/build.txt; exit 1; }
ls -la dist-demo/assets | grep -i "rapier\|physics\|featPhys"
ls dist-demo/licenses
node scripts/smoke.mjs --only=feature-physics; a=$?
node scripts/smoke.mjs --only=hub; b=$?
exit $((a+b))
