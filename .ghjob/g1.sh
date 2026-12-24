cd /home/runner/work/fresnel-engine/fresnel-engine; T=/tmp/scratch/load-src-tools; D=/tmp/scratch/lt-dist
npx vite build -c vite.curbside.config.ts --outDir $D --emptyOutDir --minify false 2>&1 | tail -2
R=0
timeout 1100 node $T/lt-probe.mjs $D webgpu city high '' /tmp/scratch/lt2-webgpu-city-.json && node $T/lt-sum.mjs /tmp/scratch/lt2-webgpu-city-.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt2-webgpu-city-.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
timeout 1100 node $T/lt-probe.mjs $D webgpu city high 'nolight' /tmp/scratch/lt2-webgpu-city-nolight.json && node $T/lt-sum.mjs /tmp/scratch/lt2-webgpu-city-nolight.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt2-webgpu-city-nolight.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
timeout 1100 node $T/lt-probe.mjs $D webgpu city high 'vtwins' /tmp/scratch/lt2-webgpu-city-vtwins.json && node $T/lt-sum.mjs /tmp/scratch/lt2-webgpu-city-vtwins.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt2-webgpu-city-vtwins.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
exit $R
