npm run typecheck; echo "typecheck $?"
npm run build:demo > /tmp/scratch/build.out 2>&1 || { tail -30 /tmp/scratch/build.out; exit 8; }
npm run test:curbside:studio; a=$?; echo "studio $a"
npx vite-node /tmp/scratch/planted/with/edit.ts && node /tmp/scratch/planted/with/look.mjs; b=$?; echo "look $b"
npm run test:director; c=$?; echo "director $c"
exit $((a+b+c))
