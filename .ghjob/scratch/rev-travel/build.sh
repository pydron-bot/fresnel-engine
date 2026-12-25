cp /tmp/scratch/rev-travel/rprobe.mjs scripts/rprobe.mjs
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
