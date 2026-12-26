npm i --no-save --legacy-peer-deps three@0.188.0 @types/three@0.188.0 >/dev/null 2>&1; grep "\"version\"" node_modules/three/package.json
npx tsc --noEmit > /tmp/a.out; npx tsc -p tsconfig.examples.json > /tmp/b.out; npx tsc -p tools/editor > /tmp/c.out
for f in a b c; do echo "== $f $(grep -c "error TS" /tmp/$f.out)"; grep "error TS" /tmp/$f.out | cut -c1-330 | head -45; done
