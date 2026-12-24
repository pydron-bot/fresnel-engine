npm run build:tether 2>&1 | tail -1; for i in 1 2; do echo == base; timeout 400 node /tmp/scratch/tether-land/online-probe/browser2.mjs base; done; true
