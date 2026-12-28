set -e
npm run -s test:docs
npx vitest run tests/ropes.test.ts tests/physicsWorld.test.ts
