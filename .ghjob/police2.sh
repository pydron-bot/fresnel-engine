git fetch -q --depth=1 origin main && git checkout -q FETCH_HEAD && git log --oneline -1
npm run build:demo > /tmp/b.log 2>&1 || { tail -20 /tmp/b.log; exit 1; }
f=0; for i in 1 2 3 4; do timeout 600 npm run -s test:curbside:player > /tmp/p$i.log 2>&1 && echo "run $i ok" || { f=$((f+1)); echo "run $i FAILED"; grep -m1 AssertionError /tmp/p$i.log; }; grep "police" /tmp/p$i.log | head -2; done; echo "$f of 4 failed"
