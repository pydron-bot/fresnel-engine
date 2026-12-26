set -e
npm run build:demo > /tmp/build.txt 2>&1 || { tail -30 /tmp/build.txt; exit 1; }
npm run test:curbside:detail
npm run test:curbside:touch
npm run test:curbside:press -- --only hud --sizes owner,home
npm run test:curbside:press -- --only menus --sizes owner
