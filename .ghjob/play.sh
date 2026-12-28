set -x
npm run build:site > /dev/null || exit 9
npm run test:curbside:race; a=$?
npm run test:curbside:studio; b=$?
node scripts/curbside-maker.mjs; c=$?
npm run test:curbside:campaign; d=$?
node scripts/curbside-landmarks.mjs; e=$?
echo "race $a studio $b maker $c campaign $d landmarks $e"; exit $((a+b+c+d+e))
