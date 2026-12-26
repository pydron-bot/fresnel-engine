export JPG=1; L=/tmp/scratch/rc80/looks; ln -sfn $PWD/node_modules $L/node_modules; mkdir -p $L/pics; cd $L
one() { node repl.mjs storm $1 $2 $3 > r-$3.log 2>&1 & for i in $(seq 120); do sleep 5; grep -q READY r-$3.log && break; done; timeout 1500 curl -s --noproxy '*' --data-binary @storm.js http://127.0.0.1:$3 | cut -c1-900; echo QUIT | curl -s --data-binary @- http://127.0.0.1:$3; cat r-$3.log | cut -c1-1500; }
one webgl phone 7301; one webgpu phone 7302; one webgpu high 7303
node gh/pack.mjs $L/pics
