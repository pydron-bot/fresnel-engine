set -e
# The three games of this branch and of main, built with one build number.
export GITHUB_SHA=0000000000000000000000000000000000000000
O=/tmp/scratch/sizes; mkdir -p $O
list() { (cd "$1" && find . -type f -printf '%s %p ' -exec sha256sum {} \; | awk '{print $2,$1,$3}' | sort) > $O/$2.txt; echo "$2 $(awk '{n+=$2} END {print NR, "files", n, "bytes"}' $O/$2.txt)"; }
one() {
  npm ci >/dev/null 2>&1; npm run build >/tmp/b.log 2>&1 || { tail -50 /tmp/b.log; exit 1; }
  npm run build:games >/tmp/g.log 2>&1 || { tail -50 /tmp/g.log; exit 1; }
  npm run build:storm-rescue 2>&1 | tail -1
  list dist-demo/curbside $1-curbside; list dist-demo/tether $1-tether; list dist-demo/storm-rescue $1-storm; list dist $1-dist
  rm -rf dist dist-demo
}
one head
git fetch -q origin main; git checkout -qf d52d4d99698be590f82d44c96dd172deac758a62
one main
for g in curbside tether storm dist; do echo "== $g: files that differ (main | branch)"; diff $O/main-$g.txt $O/head-$g.txt | cut -c1-200 | head -40; done
exit 0
