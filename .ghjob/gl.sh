cd /home/runner/work/fresnel-engine/fresnel-engine; T=/tmp/scratch/load-src-tools; D=/tmp/scratch/lt-dist
npx vite build -c vite.curbside.config.ts --outDir $D --emptyOutDir --minify false 2>&1 | tail -2
timeout 1600 node $T/lt-probe.mjs $D webgl city high '' /tmp/scratch/lt-webgl-city-high-base.json && node $T/lt-sum.mjs /tmp/scratch/lt-webgl-city-high-base.json
