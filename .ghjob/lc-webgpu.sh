npx vite --config vite.config.ts --host 127.0.0.1 --port 5391 --strictPort > /tmp/v.out 2>&1 & V=$!
for i in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:5391/gpu-starter/index.html && break; sleep 0.5; done
time node scripts/lighting-check.mjs --site=http://127.0.0.1:5391 --backend=webgpu; c=$?; kill $V; exit $c
