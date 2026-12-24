set -e
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
rm /tmp/scratch/build.log
node /tmp/scratch/smooth/empty.mjs --tier=phone
