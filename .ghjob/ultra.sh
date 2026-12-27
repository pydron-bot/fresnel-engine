set -e
npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts" > /tmp/scratch/build.txt 2>&1 || { tail -30 /tmp/scratch/build.txt; exit 1; }
rm /tmp/scratch/build.txt
npx vite preview --config vite.curbside.config.ts --outDir "$PWD/dist-counts" --port 4199 --strictPort > /dev/null 2>&1 &
sleep 6
P=/tmp/scratch/rev6-clouds/probe3.mjs; U=http://localhost:4199/index.html
node $P $U ultra; node $P $U phone
kill %1
