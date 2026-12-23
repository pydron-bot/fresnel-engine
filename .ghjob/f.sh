mkdir -p /tmp/scratch/visual-review; npm run build:demo > /tmp/scratch/visual-review/build.log 2>&1; touch /tmp/scratch/visual-review/built
node scripts/visual/run.mjs --out=/tmp/scratch/visual-review/out --backend=webgpu --only=foliage-mountain,bay,studio-world > /tmp/scratch/visual-review/run-webgpu-2.log 2>&1; echo exit $? >> /tmp/scratch/visual-review/run-webgpu-2.log
node scripts/visual/run.mjs --out=/tmp/scratch/visual-review/out --backend=webgpu --only=curbside --approve=all > /tmp/scratch/visual-review/approve-webgpu.log 2>&1; echo exit $? >> /tmp/scratch/visual-review/approve-webgpu.log
tail -5 /tmp/scratch/visual-review/run-webgpu-2.log
