r=0
npm run build:tether > /tmp/t.log 2>&1 || { tail -30 /tmp/t.log; exit 1; }
node scripts/tether-arena-room.mjs || { echo "FAILED arena room"; r=1; }
node scripts/tether-arena-touch.mjs || { echo "FAILED arena touch"; r=1; }
npm run -s test:tether:room || { echo "FAILED room"; r=1; }
npm run -s test:tether:online || { echo "FAILED online"; r=1; }
npx vitest run tests/tethered || { echo "FAILED tests"; r=1; }
exit $r
