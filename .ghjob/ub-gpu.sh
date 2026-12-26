set -o pipefail
H=$(git rev-parse HEAD); code=0
for v in after before; do
  if [ $v = before ]; then git fetch -q --depth=1 origin e60b7c6 2>/dev/null || git fetch -q origin main; git checkout -q e60b7c6 -- src examples; else git checkout -q $H -- src examples; fi
  [ $v = after ] || git diff --stat HEAD -- src examples | tail -1
  npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
  timeout 1500 node scripts/travel-probe.mjs --route=city,sterling,city --backend=webgpu --own --query='' --pieces=14 > /tmp/t-$v.out 2>&1 || code=1
  echo "######## $v ($(nproc) cores, $(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2))"
  grep -v 'console info\|console log' /tmp/t-$v.out | grep "^\[\|(ahead)\|prewarm\|rehears\|at most\|waits for\|rror" | cut -c1-900
done
exit $code
