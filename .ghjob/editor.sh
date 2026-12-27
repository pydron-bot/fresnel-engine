npm run build:studio 2>&1 | tail -4
ROADMAP_SHOTS=/tmp/scratch/docs npm run test:studio-music-controls 2>&1 | tail -40; b=${PIPESTATUS[0]}
npm run test:studio-music 2>&1 | tail -30; c=${PIPESTATUS[0]}
echo "controls $b music $c"
cd /tmp/scratch/docs && for f in *.jpg; do echo "@@PIC doc-$f"; base64 -w 1000 $f; echo "@@END"; done
exit $((b+c))
