npm run build:tether 2>&1 | tail -1
for m in nightfall terminal nightfall terminal; do echo "== branch $m"; node /tmp/scratch/tether-land/online-probe/browser.mjs stall dist-tether $m; done
