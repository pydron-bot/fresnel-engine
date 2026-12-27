HOW=unedited cp /tmp/scratch/planted/with/swap.ts swap-maps.ts && ls -l swap-maps.ts && npx vite-node swap-maps.ts || exit 9
npm run build:demo > /tmp/scratch/build.out 2>&1 || { tail -30 /tmp/scratch/build.out; exit 8; }
npm run test:visual -- --backend=webgpu --only=curbside-city,curbside-lowkey,curbside-northridge,curbside-testlake,curbside-sterling,curbside-northpass,curbside-palmera
