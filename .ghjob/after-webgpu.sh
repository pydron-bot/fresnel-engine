set -e
git checkout -q a2c074b -- examples src scripts
git log -1 --format=%h
npm run build:tether 2>&1 | tail -2
cp /tmp/scratch/tether-draws/probe.mjs ./zz-probe.mjs
timeout 1500 node zz-probe.mjs webgpu
