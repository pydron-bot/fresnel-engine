sed -i 's/^  SLOTS.set(renderer, slot);/  SLOTS.set(renderer, slot); (globalThis as unknown as { __sky3dSlot: unknown }).__sky3dSlot = slot;/' examples/curbside-city/sky3d.ts; grep -c __sky3dSlot examples/curbside-city/sky3d.ts
set -e
npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts" > /tmp/scratch/build.txt 2>&1 || { tail -30 /tmp/scratch/build.txt; exit 1; }
npx vite preview --config vite.curbside.config.ts --outDir "$PWD/dist-counts" --port 4199 --strictPort > /tmp/scratch/preview.txt 2>&1 &
sleep 6; curl -sI http://localhost:4199/index.html | head -1
node /tmp/scratch/rev6-clouds/probe3.mjs http://localhost:4199/index.html travel
kill %1
