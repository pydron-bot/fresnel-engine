set -o pipefail
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist-new --emptyOutDir > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
C=$(cd /tmp/dist-new && find . -name 'ownPieces*'); echo "chunk: $C"; for c in $C; do echo "named in: $(cd /tmp/dist-new && grep -rl "$(basename $c)" . | tr '\n' ' ')"; done
O=/tmp/scratch/break-mend/out/c-gpu-phone
mkdir -p $O
timeout 3000 node /tmp/scratch/break-mend/drive.mjs --dist=/tmp/dist-new --backend=webgpu --tier=phone --map=city --out=$O --parts=single,far,tier,travel
