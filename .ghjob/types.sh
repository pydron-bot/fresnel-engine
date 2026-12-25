npx tsc --noEmit && npx tsc -p tsconfig.examples.json && npx tsc -p tools/editor && node scripts/api/build.mjs > /dev/null && git diff --stat -- scripts/api && echo typesdone
