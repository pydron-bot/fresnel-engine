# local.sh <webgpu|webgl> <mode>: game.mjs on this branch's own build
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir 2>&1 | tail -2
npx vite preview --config vite.curbside.config.ts --outDir /tmp/dist --base / --host 127.0.0.1 --port 4573 --strictPort > /tmp/pv2.out 2>&1 & V2=$!
sleep 4; curl -s -o /dev/null -w 'page %{http_code}\n' http://127.0.0.1:4573/
URL=http://127.0.0.1:4573/ timeout 600 node examples/zz-bake/game.mjs $1 $2; c=$?; kill $V2; exit $c
