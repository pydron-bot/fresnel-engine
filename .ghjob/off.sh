npm run build:tether > /tmp/t.log 2>&1 || { tail -30 /tmp/t.log; exit 1; }
r=0
npm run -s test:tether:offline || { echo "FAILED offline"; r=1; }
npm run -s test:tether:ui || { echo "FAILED ui"; r=1; }
exit $r
