set -eo pipefail
K=/tmp/scratch/break-cost/kit; H=$(git log --format=%H -1 HEAD^1)
git worktree add -q --detach /tmp/main e60b7c6 && ln -s $PWD/node_modules /tmp/main/node_modules
npx vite build --config vite.curbside.config.ts --outDir /tmp/d-new >/tmp/n.txt 2>&1 || tail -30 /tmp/n.txt
(cd /tmp/main && npx vite build --config vite.curbside.config.ts --outDir /tmp/d-old >/tmp/o.txt 2>&1 || tail -30 /tmp/o.txt)
node $K/sizes.mjs /tmp/d-old "Curbside main"; node $K/sizes.mjs /tmp/d-new "Curbside merged"
# The same with the pieces asked for only once props.glb is in.
sed -i "s#^import { StreetPieces } from './ownPieces';#import type { StreetPieces } from './ownPieces';#; s#const own = new StreetPieces(scene, pipeline.tier#const own = new (await import('./ownPieces')).StreetPieces(scene, pipeline.tier#" examples/curbside-city/game.ts
git diff --stat -- examples/curbside-city/game.ts
npx vite build --config vite.curbside.config.ts --outDir /tmp/d-lazy >/tmp/l.txt 2>&1 || tail -30 /tmp/l.txt
node $K/sizes.mjs /tmp/d-lazy "Curbside merged, pieces loaded later"
