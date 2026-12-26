set -o pipefail
python3 /tmp/scratch/still-review/patch.py || exit 1
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
show() { grep -v '^\[console \(info\|log\|debug\)\]' $1 | cut -c1-1500 | head -${2:-90}; }
