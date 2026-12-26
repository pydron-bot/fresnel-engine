set -o pipefail; B=1d4b2c61bb8930ce19a0e0828ffb16191345389e; git fetch -q --depth=1 origin $B && git worktree add -q /tmp/base $B && ln -s $PWD/node_modules /tmp/base/node_modules
npm run build:site 2>&1 | tail -1; (cd /tmp/base && npm run build:site 2>&1 | tail -1)
npm run test:curbside:travel -- --size=320x180 --own --laps=3 --route=city,lowkey,city 2>&1 | grep -i 'crossings\|grew\|problem\|error\|task\|compiled' | cut -c1-700
cd /tmp/base && npm run test:curbside:travel -- --size=320x180 --own --laps=3 --route=city,lowkey,city 2>&1 | grep -i 'crossings\|grew\|problem\|error\|task\|compiled' | cut -c1-700
