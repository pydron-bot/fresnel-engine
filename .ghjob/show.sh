npm run build:studio 2>&1 | tail -1; npm run test:studio-music 2>&1 | tail -6; a=${PIPESTATUS[0]}
npm run build:showcase 2>&1 | tail -3; npm run test:studio-music -- --showcase 2>&1 | tail -12; b=${PIPESTATUS[0]}
echo "studio $a showcase $b"; exit $((a+b))
