cd /tmp/scratch/live104 && timeout 420 node look.mjs curbside; echo "exit $?"
curl -s "https://deeek.org/fresnel-engine/curbside/?x=$RANDOM" | grep -oE '0\.10[0-9]\.[0-9]+' | sort | uniq -c
