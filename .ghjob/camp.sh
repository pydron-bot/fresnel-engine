npm run build:curbside > /tmp/b.log 2>&1; npx vite build > /tmp/b2.log 2>&1 || { tail -30 /tmp/b2.log; exit 1; }
r=0
npm run -s test:curbside:campaign || { echo "FAILED campaign"; r=1; }
npm run -s test:curbside:touch || { echo "FAILED touch"; r=1; }
npm run -s test:studio:home || { echo "FAILED home"; r=1; }
exit $r
