git fetch -q --depth=1 origin a9fd928cbff8d2b61aa25c683448e65d42c91228 && git checkout -q -f a9fd928cbff8d2b61aa25c683448e65d42c91228 || exit 9
npm run build:demo > /tmp/b.txt 2>&1 || tail -20 /tmp/b.txt
CITY_MAP=city timeout 900 xvfb-run -a node scripts/curbside-water.mjs --webgl
