mkdir -p /tmp/scratch/visall; npm run build:demo > /tmp/scratch/visall/build.log 2>&1 || exit 9; s=$(date +%s)
npm run test:visual:self 2>&1 | tail -60; c=${PIPESTATUS[0]}; echo "took $(( $(date +%s) - s )) s"; exit $c
