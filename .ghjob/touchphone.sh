r=0
node scripts/curbside-touch.mjs || r=1
npm run -s test:curbside:screens || r=1
npm run -s build:curbside > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
node scripts/reliability-curbside.mjs --home --ios --only=turned-while-loading,thumbs,report,rotation,background || r=1
node scripts/reliability-curbside.mjs --only=turned-while-loading,thumbs,report,rotation || r=1
exit $r
