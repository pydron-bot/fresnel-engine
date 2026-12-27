set -e
npm run build:demo > /tmp/build.txt 2>&1 || { tail -40 /tmp/build.txt; exit 1; }
node scripts/smoke.mjs --backend=both --only=feature-faces --seconds=6 --viewport=640x360
