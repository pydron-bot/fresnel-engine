cd /tmp/scratch/live93 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (for p in "features/liquids/index.html?tier=phone&backend=webgl" "features/liquids/index.html?tier=phone&backend=webgpu"; do timeout 170 node look.mjs "$p"; echo "exit $?"; done; timeout 300 node look.mjs level; echo "exit $?") & (for p in docs/index.html studio/curbside.html studio/world.html storm-rescue/ tethered/; do timeout 200 node look.mjs $p; echo "exit $?"; done) & wait
curl -s "https://deeek.org/fresnel-engine/?x=$RANDOM" | grep -c 'RC92'
