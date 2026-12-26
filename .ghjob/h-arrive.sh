set -o pipefail
H=$(git rev-parse HEAD); code=0
pick() { git reset -q --hard $H; if [ $1 = before ]; then git fetch -q --depth=1 origin e60b7c67f3018937da1d539409be5a8f66610e91 || exit 1; git checkout -q FETCH_HEAD -- src examples || exit 1; echo "e60b7c6 $(git rev-parse --short FETCH_HEAD)"; fi; }
mkdir -p /tmp/scratch/still-town
for v in before after; do pick $v; rm -f /tmp/scratch/frames-*.jsonx; echo "######## $v"
bash /tmp/scratch/still-town/drive-b.sh || code=1; done; exit $code
