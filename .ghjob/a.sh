npx vite build > /tmp/build.log 2>&1 || { tail -5 /tmp/build.log; exit 1; }
for i in 1 2 3 4; do timeout 280 node scripts/smoke.mjs --only=render-lab --backend=webgl --shots=/tmp/shots$i 2>&1 | grep -A3 -E "scene:|^ok|^FAIL|blank|lost|lighting|environment" | grep -v "^all\|^$" | cut -c1-230; node -e "
const s=require('fs');try{console.log('png',s.statSync('/tmp/shots$i/render-lab-webgl.png').size)}catch(e){console.log('no png')}"; done; exit 0
