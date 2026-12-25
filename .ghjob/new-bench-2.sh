npx vite build --outDir /tmp/dist-new --emptyOutDir > /tmp/n.log 2>&1
R=0; for k in 1 2; do node /tmp/scratch/loss/loss.mjs $PWD /tmp/dist-new bench new2-$k || R=1; done; exit $R
