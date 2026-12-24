set -e
git checkout -q cd530e3 -- examples src scripts
git log -1 --format=%h
npm run build:tether 2>&1 | tail -2
timeout 1500 node /tmp/scratch/tether-draws/probe.mjs webgpu
