git worktree add -q --detach /tmp/m 9f7e122 && ln -s $PWD/node_modules /tmp/m/node_modules && cp scripts/lighting-check.mjs /tmp/m/scripts/ && cd /tmp/m
npx vite --config vite.config.ts --host 127.0.0.1 --port 5392 --strictPort > /tmp/v.out 2>&1 & V=$!
for i in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:5392/gpu-starter/index.html && break; sleep 0.5; done
timeout 900 node scripts/lighting-check.mjs --site=http://127.0.0.1:5392 --only=table,bake; echo "exit on main $?"; kill $V; exit 0
