cd /home/runner/work/fresnel-engine/fresnel-engine
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir 2>&1 | tail -1
npx vite preview --config vite.curbside.config.ts --outDir /tmp/dist --base / --host 127.0.0.1 --port 4573 --strictPort > /tmp/pv.out 2>&1 & V=$!
sleep 4; U=http://127.0.0.1:4573/
node /tmp/scratch/skylight/fix/game/cg.mjs webgpu first $U fix & A=$!
node /tmp/scratch/skylight/fix/game/cg.mjs webgl first $U fix & B=$!
wait $A $B; kill $V
