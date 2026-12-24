npm run build:tether 2>&1 | tail -1
for i in 1 2 3; do s=$SECONDS; node scripts/tether-room-smoke.mjs 2>&1 | tail -12; echo "branch run $i exit ${PIPESTATUS[0]} $((SECONDS-s)) s"; done
node /tmp/scratch/tether-land/online-probe/browser.mjs default
