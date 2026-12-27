set -e
npx vite build --logLevel error > build.log 2>&1 || { tail -30 build.log; exit 1; }
node scripts/smoke.mjs --only=feature-flocks
