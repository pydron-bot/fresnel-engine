npx vite build --outDir /tmp/dist-new --emptyOutDir > /tmp/n.log 2>&1
node /tmp/scratch/loss/loss.mjs $PWD /tmp/dist-new loss new-loss
