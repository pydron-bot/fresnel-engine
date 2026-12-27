npm run build:site 2>&1 | tail -3; npm run test:studio-music -- --showcase 2>&1 | tail -12; b=${PIPESTATUS[0]}
echo "showcase $b"; exit $b
