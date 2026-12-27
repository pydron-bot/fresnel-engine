npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts" 2>&1 | tail -2
npm run -s test:curbside:counts
