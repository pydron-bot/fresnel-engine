npm run build:site -- --minify false > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
cp /tmp/scratch/curbside-land/hang.mjs scripts/zz-hang.mjs; node scripts/zz-hang.mjs sterling
