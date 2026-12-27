cd /tmp/scratch/live92 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (for p in "first-game/index.html?tier=phone&backend=webgl" "first-game/index.html?tier=phone&backend=webgpu" "first-game/index.html?step=3&tier=phone&backend=webgl" features/planet/index.html?tier=phone; do timeout 170 node look.mjs "$p"; echo "exit $?"; done) & (for p in docs/index.html docs/first-studio-game.html docs/rigid-bodies.html studio/curbside.html studio/world.html storm-rescue/; do timeout 200 node look.mjs $p; echo "exit $?"; done) & wait
curl -sI "https://deeek.org/fresnel-engine/get/first-game.zip" | head -8
curl -s "https://deeek.org/fresnel-engine/?x=$RANDOM" | grep -c 'RC91'
