cd /home/runner/work/fresnel-engine/fresnel-engine; T=/tmp/scratch/load-src-tools; D=/tmp/scratch/lt-dist
npx vite build -c vite.curbside.config.ts --outDir $D --emptyOutDir --minify false 2>&1 | tail -2
R=0
timeout 1100 node $T/lt-probe.mjs $D webgpu city high '' /tmp/scratch/lt2-webgpu-city-.json && node $T/lt-sum.mjs /tmp/scratch/lt2-webgpu-city-.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt2-webgpu-city-.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
timeout 1100 node $T/lt-probe.mjs $D webgpu city high 'cubeuv' /tmp/scratch/lt2-webgpu-city-cubeuv.json && node $T/lt-sum.mjs /tmp/scratch/lt2-webgpu-city-cubeuv.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt2-webgpu-city-cubeuv.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
timeout 1100 node $T/lt-probe.mjs $D webgpu city high 'settle' /tmp/scratch/lt2-webgpu-city-settle.json && node $T/lt-sum.mjs /tmp/scratch/lt2-webgpu-city-settle.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt2-webgpu-city-settle.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
exit $R
