cat > /tmp/fix.py <<'EOF_F'
p='examples/curbside-city/standbyPage.ts';s=open(p).read()
a="""    return () => keys.forEach((k, i) => {
      if (was[i]) Object.defineProperty(o, k, was[i]);
      else delete o[k];
      if (o[k] !== theirs[k]) o[k] = theirs[k];
    });"""
b="""    return () => {
      keys.forEach((k, i) => {
        if (was[i]) Object.defineProperty(o, k, was[i]);
        else delete o[k];
        if (o[k] !== theirs[k]) o[k] = theirs[k];
      });
      // (Each holds what was there: the whole town that was on screen.)
      was.length = 0;
    };"""
assert a in s; open(p,'w').write(s.replace(a,b))
EOF_F
python3 /tmp/fix.py; git diff --stat
npx vite build > /tmp/b.out 2>&1 || tail /tmp/b.out; timeout 2600 node scripts/travel-probe.mjs --route=city,lowkey,city --laps=4 --pieces=1 --timeout=600 2>&1 | grep -E "after|problem|grew|RESULT|lost|errors|crossings|Every"
npx vitest run tests/curbsideStandbyPage.test.ts tests/curbsideNextPlace.test.ts 2>&1 | tail -6
