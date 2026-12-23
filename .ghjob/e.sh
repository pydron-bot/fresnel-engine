mkdir -p /tmp/scratch/visual-review; npm run build:demo > /tmp/scratch/visual-review/build.log 2>&1; touch /tmp/scratch/visual-review/built
for i in $(seq 90); do [ -f /tmp/scratch/visual-review/built ] && break; sleep 10; done; [ -f /tmp/scratch/visual-review/built ] || exit 1
node scripts/visual/run.mjs --backend=webgpu --shard=1/2 --keep=/tmp/scratch/visual-review/keep --out=/tmp/scratch/visual-review/out > /tmp/scratch/visual-review/run-webgpu-1.log 2>&1; echo exit $? >> /tmp/scratch/visual-review/run-webgpu-1.log
tail -5 /tmp/scratch/visual-review/run-webgpu-1.log
