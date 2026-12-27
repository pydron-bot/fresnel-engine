npx vite build > /tmp/new.txt 2>&1 || { tail -20 /tmp/new.txt; exit 1; }
node scripts/travel-probe.mjs --size=320x180 --own --save --midnight --laps=2 --route=lowkey,city,lowkey > /tmp/out.txt 2>&1; code=$?
grep -E "o'clock|and day|problem|Every leg|^  [a-z]+ to|Error" /tmp/out.txt; echo "probe ended with $code"; [ $code = 0 ] || tail -30 /tmp/out.txt; exit $code
