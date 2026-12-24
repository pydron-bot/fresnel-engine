cd /home/runner/work/fresnel-engine/fresnel-engine
git worktree add -q --detach /tmp/m 9f7e122 && ln -s $PWD/node_modules /tmp/m/node_modules
for x in "$PWD 5391 fix" "/tmp/m 5392 main"; do set -- $x; (cd $1; npx vite --config vite.config.ts --host 127.0.0.1 --port $2 --strictPort --cacheDir /tmp/vc$2 > /tmp/v$2.out 2>&1 || npx vite --config vite.config.ts --host 127.0.0.1 --port $2 --strictPort > /tmp/v$2.out 2>&1) & 
for i in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:$2/gpu-starter/index.html && break; sleep 0.5; done
node /tmp/scratch/skylight/fix/dice/dice.mjs $2 $3 ; done; pkill -f 'vite --config' ; exit 0
