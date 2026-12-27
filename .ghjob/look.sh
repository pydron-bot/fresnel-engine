cp /tmp/scratch/planted/with/edit.ts edit-map.ts; cp /tmp/scratch/planted/with/look.mjs look-map.mjs
npm run build:demo > /tmp/scratch/build.out 2>&1 || { tail -30 /tmp/scratch/build.out; exit 8; }
npx vite-node edit-map.ts && node look-map.mjs
