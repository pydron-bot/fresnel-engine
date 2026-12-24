D=/tmp/scratch/storm-land; W=/home/runner/work/fresnel-engine/fresnel-engine; cd $W; git log --oneline -1 9459593 || exit 1
git worktree add /tmp/before 9459593 > /dev/null 2>&1; ln -s $W/node_modules /tmp/before/node_modules
mkdir -p /tmp/b; bash $D/setup.sh /tmp/before /tmp/b & bash $D/setup.sh $W $D; wait
for t in phone high; do for b in webgl webgpu; do for v in b d; do s=/tmp/b/site; [ $v = d ] && s=$D/site; echo "== $v"; timeout 900 node $D/world.mjs $s /tmp/$v-$t-$b.json $t $b; done
node -e "const r=(v)=>JSON.parse(require('fs').readFileSync('/tmp/'+v+'-$t-$b.json')); const a=r('b'),c=r('d'); let n=0; for (const k of new Set([...Object.keys(a.list),...Object.keys(c.list)])) { if (a.list[k]!==c.list[k]) console.log('DIFF',k,'|',a.list[k],'|',c.list[k]); else n++; } console.log(n,'the same; children same order',JSON.stringify(a.children)===JSON.stringify(c.children)); console.log(c.bar.join(' / '))"; done; done
