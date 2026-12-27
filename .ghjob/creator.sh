npm run build:demo > /tmp/scratch/build.out 2>&1 || { tail -30 /tmp/scratch/build.out; exit 8; }
cp /tmp/scratch/planted-rev/with/creator.mjs creator-run.mjs && node creator-run.mjs; a=$?
echo creator $a; exit $a
