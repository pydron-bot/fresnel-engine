set -o pipefail
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist-new --emptyOutDir > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
O=/tmp/scratch/break-curbside/v2/webgl-high-palmera
mkdir -p $O
timeout 2700 node /tmp/scratch/break-curbside/v2/drive.mjs --dist=/tmp/dist-new --backend=webgl --tier=high --map=palmera --out=$O --parts=single,near,row,restart,tier,travel
