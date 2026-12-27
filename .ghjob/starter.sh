set -e
npm run build > /tmp/build.log 2>&1
npm run build:starter -- --out=/tmp/x/first-game.zip
