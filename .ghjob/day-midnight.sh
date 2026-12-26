npx vite build > /tmp/new.txt 2>&1 || tail -20 /tmp/new.txt
node scripts/travel-probe.mjs --size=320x180 --own --save --midnight --laps=2 --route=city,lowkey,city
