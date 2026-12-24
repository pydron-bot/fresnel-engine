npm run build:tether 2>&1 | tail -1; for w in none auth none; do echo == $w; timeout 400 node /tmp/scratch/tether-land/online-probe/browser2.mjs $w; done; true
