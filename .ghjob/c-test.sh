set -o pipefail
npm run typecheck || exit 1
npx vitest run 2>&1 | tail -12
