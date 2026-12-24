D=/tmp/scratch/storm-land; bash $D/setup.sh /home/runner/work/fresnel-engine/fresnel-engine $D && node $D/play.mjs people > $D/people.log 2>&1; ! grep -q "FAIL\|PAGEERROR" $D/people.log
