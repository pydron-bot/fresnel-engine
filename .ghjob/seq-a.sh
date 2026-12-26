export JPG=1; L=/tmp/scratch/rc80/looks; ln -sfn $PWD/node_modules $L/node_modules; mkdir -p $L/pics; cd $L
one() { node repl.mjs city $1 $2 $3 > r-$3.log 2>&1 & for i in $(seq 120); do sleep 5; grep -q READY r-$3.log && break; done; for f in setup setup2 setup3 setup4 seq s1 s2; do timeout 1500 curl -s --noproxy '*' --data-binary @$f.js http://127.0.0.1:$3 | tr -d '\n ' | cut -c1-6000; echo; done; echo QUIT | curl -s --data-binary @- http://127.0.0.1:$3; cat r-$3.log | cut -c1-900; }
one webgl phone 7301; one webgpu phone 7302
node gh/pack.mjs $L/pics
