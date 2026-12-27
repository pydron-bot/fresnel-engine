set -e; npx vite build --config vite.curbside.config.ts --outDir ../../dist-demo/curbside > /tmp/scratch/b.log 2>&1 || { tail -20 /tmp/scratch/b.log; exit 1; }
REGIONS=testlake,sterling node scripts/curbside-regions.mjs --webgl --standalone
