set -x
npx vite build --config vite.curbside.config.ts --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || { tail -20 /tmp/build.log; exit 1; }
set +x
bad=0
run() { echo "## $1 to $2"; timeout 500 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --map=$1 --cross=$2 --budget --list=4 > /tmp/o.txt 2>&1 || bad=1; cut -c1-260 /tmp/o.txt | grep -v "KB at"; }
run city sterling; run northridge lowkey
exit $bad
