C=examples/curbside-city/screenshots; T=examples/public/assets/tethered/screenshots; R=external/storm-rescue/public/screenshots; mkdir -p $T $R
for p in "" phone-; do cp $C/${p}day.jpg $T/${p}hangar.jpg; cp $C/${p}night.jpg $T/${p}match.jpg; cp $C/${p}day.jpg $R/${p}harbour.jpg; cp $C/${p}night.jpg $R/${p}storm.jpg; done
. /tmp/scratch/pwa/prep.sh
npm run test:pwa -- --shots=/tmp/pshots; r=$?; send /tmp/pshots off; exit $r
