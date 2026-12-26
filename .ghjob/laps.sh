set -o pipefail
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist-new --emptyOutDir > /tmp/n.log 2>&1 || exit 1
node scripts/travel-probe.mjs --dir=/tmp/dist-new --page=/index.html --route=city,palmera,city --menu --laps=3
