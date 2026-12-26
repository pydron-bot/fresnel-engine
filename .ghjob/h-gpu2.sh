set -o pipefail
H=$(git rev-parse HEAD); code=0
pick() { git reset -q --hard $H; if [ $1 = before ]; then git fetch -q --depth=1 origin e60b7c67f3018937da1d539409be5a8f66610e91 || exit 1; git checkout -q FETCH_HEAD -- src examples || exit 1; echo "e60b7c6 $(git rev-parse --short FETCH_HEAD)"; fi; }
for v in after before; do pick $v; echo "######## $v"
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 1500 node scripts/travel-probe.mjs --route=city,sterling,palmera --backend=webgpu --own --query='' --pieces=14 > /tmp/t.out 2>&1 || code=1
grep "^\[[0-9]* s\]\|(ahead)\|waits for\|rror" /tmp/t.out | cut -c1-800
done; exit $code
