npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir --logLevel warn 2>&1 | tail -3
timeout 1500 node /tmp/scratch/events/who.mjs /tmp/dist webgpu lowkey phone /tmp/out eye=70,14,17 waterspout:14 2>&1 | cut -c1-900
