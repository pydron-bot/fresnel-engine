set -e
T=$PWD; B=/tmp/w/base; mkdir -p $B /tmp/w
git archive 008f780 | tar -x -C $B; ln -s $T/node_modules $B/node_modules
(cd $B && npx vite build > /tmp/w/b1.txt 2>&1) & P=$!; npx vite build > /tmp/w/b2.txt 2>&1; wait $P
A="--backend=webgpu --only=curbside --skip=curbside-city-high,curbside-northridge-high"
echo "## base against the approved pictures"
(cd $B && node scripts/visual/run.mjs $A --out=/tmp/w/d1 | grep -E "^(ok|FAIL|new|[0-9]+ )" || true)
(cd $B && node scripts/visual/run.mjs $A --approve=all > /dev/null)
cp $B/scripts/visual/approved/*.webp scripts/visual/approved/
echo "## this branch against base"
node scripts/visual/run.mjs $A --out=/tmp/w/d2 | grep -E "^(ok|FAIL|new|[0-9]+ )" || true
