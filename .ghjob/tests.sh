set -e
npm run -s typecheck
npm run -s api -- --check
npx eslint src/webgpu/lighting scripts/bake-light.mjs 2>&1 | tail -5 || true
set -o pipefail; npx vitest run $(grep -rlE "docs/|features/|api\.json|ASSETS|places/|symbol-map|src/webgpu|smoke" tests --include=*.test.ts | tr '\n' ' ') 2>&1 | tail -60
