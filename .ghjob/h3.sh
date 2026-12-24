cd /home/runner/work/fresnel-engine/fresnel-engine; T=/tmp/scratch/load-src-tools; D=/tmp/scratch/lt-dist
npx vite build -c vite.curbside.config.ts --outDir $D --emptyOutDir --minify false 2>&1 | tail -2
R=0
timeout 1100 node $T/lt-probe.mjs $D webgpu northridge high '' /tmp/scratch/lt3-webgpu-northridge-.json && node $T/lt-sum.mjs /tmp/scratch/lt3-webgpu-northridge-.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt3-webgpu-northridge-.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
timeout 1100 node $T/lt-probe.mjs $D webgpu northridge high 'nolight,vtwins,cubeuv,settle1' /tmp/scratch/lt3-webgpu-northridge-nolight_vtwins_cubeuv_settle1.json && node $T/lt-sum.mjs /tmp/scratch/lt3-webgpu-northridge-nolight_vtwins_cubeuv_settle1.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt3-webgpu-northridge-nolight_vtwins_cubeuv_settle1.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
exit $R
