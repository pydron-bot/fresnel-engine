npm run build:tether 2>&1 | tail -3; node scripts/tether-room-smoke.mjs; echo smoke $?; node /tmp/scratch/tether-land/online-probe/browser.mjs default
