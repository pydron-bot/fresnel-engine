cd /tmp/scratch/live105 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") &
(timeout 420 node look.mjs bridges; echo "exit $?") &
wait
curl -s "https://deeek.org/fresnel-engine/curbside/?x=$RANDOM" | grep -oE '0\.10[0-9]\.[0-9]+' | sort | uniq -c
