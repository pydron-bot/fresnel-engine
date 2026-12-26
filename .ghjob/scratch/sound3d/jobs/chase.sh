set -e
cp /tmp/scratch/sound3d/jobs/chase.mjs scripts/chase-probe.mjs
patchit() { python3 - <<'P'
p='examples/curbside-city/game.ts'; s=open(p).read(); a='stepCitySounds(dt, !paused && !ended);'
assert s.count(a)==1
s=s.replace(a,'{ const T0 = performance.now(); '+a+' const w = window as any; (w.__snd ??= []).push([performance.now() - T0, audio.context?.state]); w.__kit = audio.kit; }')
open(p,'w').write(s)
P
}
git fetch -q --depth=1 origin wip/rc77
NEW=$(git rev-parse HEAD)
for r in 1 2; do
 git checkout -q FETCH_HEAD -- src examples; patchit; timeout 1200 node scripts/chase-probe.mjs before
 git checkout -q $NEW -- src examples; patchit; timeout 1200 node scripts/chase-probe.mjs after
done
