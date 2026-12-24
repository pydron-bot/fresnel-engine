# job.sh <webgpu|webgl> <json>
npx vite --config vite.config.ts --host 127.0.0.1 --port 4571 --strictPort > /tmp/vite.out 2>&1 & V=$!
for i in $(seq 40); do curl -s -o /dev/null http://127.0.0.1:4571/zz-bake/index.html && break; sleep 0.5; done
timeout 3000 node examples/zz-bake/run.mjs "$1" 4571 "$2"; c=$?; kill $V; exit $c
