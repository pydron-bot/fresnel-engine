sz(){ (cd dist && find . -type f | sort | while read -r f; do printf '%s %s %s\n' "$(stat -c %s "$f")" "$(gzip -9c "$f" | wc -c)" "$f"; done); }
npm run build >/tmp/b1.log 2>&1 || tail -20 /tmp/b1.log; sz > /tmp/new.txt; npm pack --dry-run 2>&1 | grep -E 'size|files' ; npm run test:package 2>&1 | tail -8
cat dist/experimental.d.ts 2>/dev/null | md5sum; cp -r dist /tmp/newdist
git fetch -q --depth 1 origin main && git checkout -q FETCH_HEAD && rm -rf dist && npm run build >/tmp/b2.log 2>&1; sz > /tmp/old.txt; npm pack --dry-run 2>&1 | grep -E 'size|files'
diff /tmp/old.txt /tmp/new.txt; diff -rq dist /tmp/newdist; awk '{a+=$1;b+=$2}END{print "old",a,b}' /tmp/old.txt; awk '{a+=$1;b+=$2}END{print "new",a,b}' /tmp/new.txt
