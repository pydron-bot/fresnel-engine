cd /home/runner/work/fresnel-engine/fresnel-engine; T=/tmp/scratch/load-src-tools; D=/tmp/scratch/lt-dist
npx vite build -c vite.curbside.config.ts --outDir $D --emptyOutDir --minify false 2>&1 | tail -2
R=0
timeout 1100 node $T/lt-probe.mjs $D webgl northridge high 'gltwins' /tmp/scratch/lt2-webgl-northridge-gltwins.json && node $T/lt-sum.mjs /tmp/scratch/lt2-webgl-northridge-gltwins.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt2-webgl-northridge-gltwins.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
timeout 1100 node $T/lt-probe.mjs $D webgl northridge high 'nolight,gltwins,cubeuv,settle,latelink' /tmp/scratch/lt2-webgl-northridge-nolight_gltwins_cubeuv_settle_latelink.json && node $T/lt-sum.mjs /tmp/scratch/lt2-webgl-northridge-nolight_gltwins_cubeuv_settle_latelink.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt2-webgl-northridge-nolight_gltwins_cubeuv_settle_latelink.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
exit $R
