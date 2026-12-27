npm run build:studio 2>&1 | tail -30 || exit 1
npm run test:studio-music-audio 2>&1 | tail -60; a=${PIPESTATUS[0]}
npm run test:studio-music-controls 2>&1 | tail -40; b=${PIPESTATUS[0]}
npm run test:studio-music 2>&1 | tail -30; c=${PIPESTATUS[0]}
echo "audio $a controls $b music $c"; exit $((a+b+c))
