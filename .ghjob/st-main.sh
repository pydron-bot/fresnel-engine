[ main = head ] || { git fetch -q --depth=1 origin e60b7c67f3018937da1d539409be5a8f66610e91 && git checkout -q FETCH_HEAD -- src external tests || exit 1; }
sed -i "s/^  it('the horn is at the lighthouse/  it.each(Array.from({ length: 3000 }, (_, i) => i))('%i the horn is at the lighthouse/" tests/stormSound.test.ts
npx vitest run tests/stormSound.test.ts -t 'the horn is at the lighthouse' > /tmp/o.txt 2>&1
grep "Tests  " /tmp/o.txt; grep -o "AssertionError: expected [0-9]* to be greater than 2" /tmp/o.txt | sort | uniq -c; grep -o "AssertionError.*" /tmp/o.txt | sort | uniq -c | sort -rn | head -4
exit 0
