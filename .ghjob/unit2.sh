npm i --no-save --legacy-peer-deps three@0.188.0 @types/three@0.188.0 >/dev/null 2>&1; grep "\"version\"" node_modules/three/package.json
npx vitest run --shard=2/3 > /tmp/u.out 2>&1; grep -E '^ *(FAIL|Test Files|Tests)|^(Error|AssertionError|TypeError)|Error:' /tmp/u.out | cut -c1-260 | sort | uniq -c | sort -rn | head -90
