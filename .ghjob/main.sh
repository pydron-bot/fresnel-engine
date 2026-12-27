git fetch -q --depth 1 origin 5aeab92372cb6ee47062f3360a80397323a67ba7; git checkout -q -f 5aeab92372cb6ee47062f3360a80397323a67ba7; git log --oneline -1
npx vite build > /tmp/b.out 2>&1 || tail /tmp/b.out; timeout 2600 node scripts/travel-probe.mjs --route=city,lowkey,city --laps=4 --pieces=1 --timeout=600 2>&1 | grep -E "after|problem|grew|RESULT|lost|errors|crossings|Every"
