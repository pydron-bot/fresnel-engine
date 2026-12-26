npm run build > /tmp/scratch/build.txt 2>&1; a=$?; npm run test:learning > /tmp/scratch/learning.txt 2>&1; b=$?; npm run test:external -- --out=external-shots > /tmp/scratch/external.txt 2>&1; c=$?
npm run build:site > /tmp/scratch/site.txt 2>&1; npm run test:curbside:palmera -- --events > /tmp/scratch/palmera.txt 2>&1; d=$?
echo "build $a learning $b external $c palmera budget $d"; exit $((a+b+c+d))
