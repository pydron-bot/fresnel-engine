sed -i 's/if (!host.skipTitle) void curbsideBench.runFromUrl/void curbsideBench.runFromUrl/' examples/curbside-city/game.ts; grep -c "  void curbsideBench.runFromUrl" examples/curbside-city/game.ts
npx vite build --outDir /tmp/dist-new --emptyOutDir > /tmp/n.log 2>&1
node /tmp/scratch/twobench/two.mjs $PWD /tmp/dist-new before
