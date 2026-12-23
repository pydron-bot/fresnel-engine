export O=/tmp/scratch/ci-review; mkdir -p $O/checks $O/shots
cd /home/runner/work/fresnel-engine/fresnel-engine; r="bash $O/one.sh"
$r signals npm run test:studio-signals
$r authoring npm run test:studio-authoring
$r signals-gpu npm run test:studio-signals -- --webgpu
$r authoring-gpu npm run test:studio-authoring -- --webgpu
$r tc npm run typecheck
$r upd bash -c 'f=0; for i in $(seq 25); do node scripts/offline-update.mjs >/tmp/scratch/ci-review/u.tmp 2>&1 || { f=$((f+1)); tail -12 /tmp/scratch/ci-review/u.tmp; }; done; echo failed $f of 25'
cat $O/results.txt
