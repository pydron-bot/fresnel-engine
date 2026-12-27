cd /tmp/scratch/live89 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (for p in studio/music.html studio/home.html tethered/ storm-rescue/; do timeout 200 node look.mjs $p; echo "exit $?"; done) & wait
curl -s "https://deeek.org/fresnel-engine/curbside/?x=$RANDOM" | grep -oE '0\.1[0-9][0-9]\.[0-9]+' | sort | uniq -c
curl -s "https://deeek.org/fresnel-engine/?x=$RANDOM" | grep -c 'RC89'
