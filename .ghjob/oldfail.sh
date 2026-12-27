# the new checks against the code before: they must fail
git checkout -q $(git log --format=%H -1 --skip=0 5232df43) -- tools/editor/music
npm run build:studio 2>&1 | tail -2
npm run test:studio-music-controls 2>&1 | grep -v "^    at" | tail -25; exit 0
