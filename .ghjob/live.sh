cd /tmp/scratch/live83 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (for p in orchard studio/home.html studio/index.html tethered/ storm-rescue/; do timeout 220 node look.mjs $p; echo "exit $?"; done) & wait
curl -s "https://deeek.org/fresnel-engine/studio/home.html?x=$RANDOM" | grep -oE 'assets/[A-Za-z-]+[^"]*js' | head -3 | while read f; do curl -s "https://deeek.org/fresnel-engine/$f" | grep -oE '9\.0\.0-rc\.[0-9]+' | sort | uniq -c; done
curl -s "https://deeek.org/fresnel-engine/?x=$RANDOM" | grep -oE '9\.0 RC8[0-9]' | head -2
