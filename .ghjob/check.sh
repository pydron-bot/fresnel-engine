. /tmp/scratch/pwa/prep.sh
npm run test:pwa -- --shots=/tmp/pshots; r=$?; send /tmp/pshots off; exit $r
