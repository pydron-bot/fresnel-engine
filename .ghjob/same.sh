set -o pipefail; mkdir -p /tmp/scratch/out; code=0
one() { npm run test:curbside:travel -- --size=320x180 --own --save --menu --route=city,lowkey,city > /tmp/scratch/out/t.log 2>&1 || code=1; echo "$1 $(grep -oE '"work":[0-9]+|ready in [0-9]+ s|compiled in play [0-9]+' /tmp/scratch/out/t.log | tr '\n' ' ')"; }
H=$(git rev-parse HEAD); npm run build:site > /tmp/scratch/out/b.log 2>&1 || exit 9; mv dist-demo /tmp/after
git fetch -q --depth=1 origin 7fb208b3137e4d4fee11f54daf7e023c77053c85 d52d4d99698be590f82d44c96dd172deac758a62
for c in 7fb208b3137e4d4fee11f54daf7e023c77053c85:before d52d4d99698be590f82d44c96dd172deac758a62:main; do git checkout -qf ${c%%:*} && npm run build:site > /tmp/scratch/out/b.log 2>&1 || exit 8; mv dist-demo /tmp/${c##*:}; done
git checkout -qf $H
for i in 1 2 3; do for v in before main after; do rm -rf dist-demo; cp -r /tmp/$v dist-demo; one $v; done; done
exit $code
