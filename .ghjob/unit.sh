set -e
npm run -s typecheck
npx vitest run --maxWorkers=4 2>&1 | tail -40
