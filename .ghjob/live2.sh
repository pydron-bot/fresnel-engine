cd /tmp/scratch/live86 || exit 1
(timeout 420 node look.mjs pick; echo "exit $?") & (for p in tethered/ storm-rescue/ studio/home.html "studio/world.html?world=roads" features/tree-designer/index.html; do timeout 200 node look.mjs $p; echo "exit $?"; done) & wait
curl -s "https://deeek.org/fresnel-engine/curbside/?x=$RANDOM" | grep -oE '0\.10[0-9]\.[0-9]+' | sort | uniq -c
