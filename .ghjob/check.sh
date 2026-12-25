npm run typecheck; a=$?; npm run build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; a=1; }; npm run test:package 2>&1 | tail -20 || a=1; exit $a
