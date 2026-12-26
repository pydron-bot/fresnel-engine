L=/tmp/scratch/rc80/looks; ln -sfn $PWD/node_modules $L/node_modules; mkdir -p $L/pics; cd $L
one() { node repl.mjs palmera $1 $2 $3 > r-$3.log 2>&1 & for i in $(seq 120); do sleep 5; grep -q READY r-$3.log && break; done; for f in setup sky; do timeout 1500 curl -s --noproxy '*' --data-binary @$f.js http://127.0.0.1:$3 | cut -c1-900; done; echo QUIT | curl -s --data-binary @- http://127.0.0.1:$3; cat r-$3.log | cut -c1-2500; }
one webgl phone 7301; one webgpu phone 7302
node gh/pack.mjs $L/pics
