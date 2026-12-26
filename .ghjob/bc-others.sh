set -eo pipefail
K=/tmp/scratch/break-cost/kit
git worktree add -q --detach /tmp/main e60b7c6 && ln -s $PWD/node_modules /tmp/main/node_modules
one() { npx vite build --config vite.tether.config.ts --outDir /tmp/t-$1 >/tmp/t$1.txt 2>&1 || tail -30 /tmp/t$1.txt; npm run build >/tmp/b$1.txt 2>&1 || tail -30 /tmp/b$1.txt; node scripts/build-storm-rescue.mjs --out=/tmp/s-$1 2>&1 | tail -3
  node $K/sizes.mjs dist "engine package $1" | head -1
  # A game that takes one small thing from the same entry point, and one that takes the pieces.
  for n in GhostTrack BrokenPieces breakModel; do echo "import { $n } from 'fresnel-engine/experimental'; console.log($n);" > /tmp/scratch/x-$1-$n.mjs; cp /tmp/scratch/x-$1-$n.mjs ./zz.mjs; npx esbuild zz.mjs --bundle --minify --format=esm --alias:fresnel-engine/experimental=./dist/experimental/index.js --external:three --external:three/* --outfile=/tmp/x.js 2>&1 | grep -iE "error" || true; echo "bundle with only $n ($1): $(wc -c </tmp/x.js) bytes, gzip $(gzip -9c /tmp/x.js | wc -c)"; rm zz.mjs; done; }
one new; (cd /tmp/main && one old)
for g in t s; do n=TETHER; [ $g = s ] && n="Storm Rescue"; node $K/sizes.mjs /tmp/$g-old "$n main" | head -6; node $K/sizes.mjs /tmp/$g-new "$n merged" | head -6; done
