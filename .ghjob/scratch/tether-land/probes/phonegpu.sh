set -e; npm run build:tether >/dev/null 2>&1
node scripts/reliability-tether.mjs --backend=webgpu
