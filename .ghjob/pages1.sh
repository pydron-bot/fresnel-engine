set -e
npx vite build --logLevel error
for p in frame-lab courtyard from-three; do node scripts/smoke.mjs --only=$p; done
