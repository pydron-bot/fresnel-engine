cd /tmp/scratch/live106 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (for p in fracture tethered/ storm-rescue/ studio/home.html; do timeout 200 node look.mjs $p; echo "exit $?"; done) & wait
curl -s "https://deeek.org/fresnel-engine/curbside/?x=$RANDOM" | grep -oE '0\.10[0-9]\.[0-9]+' | sort | uniq -c
for p in curbside tethered storm-rescue; do echo "$p $(curl -s -o /dev/null -w '%{http_code}' https://deeek.org/fresnel-engine/$p/)"; done
