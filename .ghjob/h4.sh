cd /home/runner/work/fresnel-engine/fresnel-engine; T=/tmp/scratch/load-src-tools; D=/tmp/scratch/lt-dist
npx vite build -c vite.curbside.config.ts --outDir $D --emptyOutDir --minify false 2>&1 | tail -2
R=0
timeout 1100 node $T/lt-probe.mjs $D webgl city high '' /tmp/scratch/lt3-webgl-city-.json && node $T/lt-sum.mjs /tmp/scratch/lt3-webgl-city-.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt3-webgl-city-.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
timeout 1100 node $T/lt-probe.mjs $D webgl city high 'nolight,gltwins,cubeuv,settle1' /tmp/scratch/lt3-webgl-city-nolight_gltwins_cubeuv_settle1.json && node $T/lt-sum.mjs /tmp/scratch/lt3-webgl-city-nolight_gltwins_cubeuv_settle1.json && node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/scratch/lt3-webgl-city-nolight_gltwins_cubeuv_settle1.json"));console.log("why",JSON.stringify([r.twinWhy,r.links,r.exts,r.parallel]))' || R=1
exit $R
