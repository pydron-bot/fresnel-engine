npm run -s typecheck && echo typecheck ok
npx vitest run --maxWorkers=4 tests/tapPresses.test.ts tests/onTapMany.test.ts tests/tapLateFrames.test.ts tests/vehicleTaps.test.ts tests/sessionReport.test.ts tests/curbsideInterface.test.ts tests/hudLayout.test.ts 2>&1 | tail -20
node scripts/curbside-press.mjs --only hud --sizes owner,home | tail -5
node scripts/curbside-touch.mjs 2>&1 | tail -5
