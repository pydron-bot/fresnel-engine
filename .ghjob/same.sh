git fetch -q origin wip/release-94 --depth 1 || exit 1
b=$(mktemp -d); git archive FETCH_HEAD examples/tethered/src examples/tethered/release.json src package.json | tar -x -C "$b" || exit 1
node scripts/tether-arena-check.mjs "$b"
