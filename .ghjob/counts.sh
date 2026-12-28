set -x
npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts" > /dev/null || exit 9
npm run test:curbside:counts; a=$?
npm run build:site > /dev/null || exit 9
REGIONS=northridge,northpass,lowkey npm run test:curbside:regions; b=$?
echo "counts $a regions $b"; exit $((a+b))
