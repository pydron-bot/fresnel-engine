set -eo pipefail
cp /tmp/scratch/break-cost/kit/fv.config.mjs ./zz.config.mjs; npx vite build --config zz.config.mjs 2>&1 | tail -2
node /tmp/scratch/break-cost/kit/page2.mjs webgpu
