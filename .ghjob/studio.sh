npx vite build > /tmp/b2.log 2>&1 || { tail -30 /tmp/b2.log; exit 1; }
r=0
npm run -s test:studio-models || { echo "FAILED studio models"; r=1; }
npm run -s test:studio-worlds || { echo "FAILED worlds"; r=1; }
npm run -s test:docs || { echo "FAILED docs"; r=1; }
exit $r
