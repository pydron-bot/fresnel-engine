cd /tmp/scratch/liverc97 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (for p in docs/index.html docs/jobs-and-races.html "features/faces/index.html?tier=phone&backend=webgl"; do timeout 170 node look.mjs "$p"; echo "exit $?"; done; timeout 300 node look.mjs level; echo "exit $?") & (for p in night "features/grass/index.html?tier=phone&backend=webgl" storm-rescue/ tethered/ studio/index.html; do timeout 200 node look.mjs "$p"; echo "exit $?"; done) & wait
curl -s "https://deeek.org/fresnel-engine/?x=$RANDOM" | grep -c 'RC97'
