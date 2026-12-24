npm run build:tether 2>&1 | tail -3; node /tmp/scratch/tether-land/online-probe/browser.mjs auth
echo "=== same, with the crash on join patched out, to see what is behind it"
sed -i 's/input.reset(match.world.players\[me\].yaw);$/input.reset(match.world.players[me]?.yaw ?? 0);/' examples/tethered/src/main.ts; git diff --stat; npm run build:tether 2>&1 | tail -1; node /tmp/scratch/tether-land/online-probe/browser.mjs auth
