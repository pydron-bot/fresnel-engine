npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir --logLevel warn 2>&1 | tail -5
timeout 3000 node /tmp/scratch/events/shots.mjs /tmp/dist webgpu sterling phone /tmp/out crane-drop:6,14 smugglers:8@23 map=northridge bear-bin:8 rockslide:14 avalanche:14 map=lowkey waterspout:14 shark-sighting:9 2>&1 | cut -c1-600
