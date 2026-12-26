set -o pipefail
H=$(git rev-parse HEAD); code=0
pick() { git reset -q --hard $H; if [ $1 = before ]; then git fetch -q --depth=1 origin e60b7c67f3018937da1d539409be5a8f66610e91 || exit 1; git checkout -q FETCH_HEAD -- src examples || exit 1; echo "e60b7c6 $(git rev-parse --short FETCH_HEAD)"; fi; }
for v in before after before after; do pick $v; echo "######## $v"
npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/scratch/dist > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 900 node /tmp/scratch/still-start/start.mjs --dir=/tmp/scratch/dist --mode=tap --wait=1.5 --noprofile --dpr=0.25 --list=12 --frames=30 | cut -c1-900 || code=1
done; exit $code
