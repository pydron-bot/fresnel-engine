set -e
sizes() { node -e '
const fs=require("fs"),z=require("zlib"),p=require("path");let raw=0,gz=0,hits=[];
const w=(d)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=p.join(d,e.name);if(e.isDirectory())w(f);else if(/\.(m?js)$/.test(e.name)){const b=fs.readFileSync(f);raw+=b.length;gz+=z.gzipSync(b).length;for(const m of ["This save is of another graph","A glide needs a spot","Both skeletons must stand upright","The body under forces is the engine","meshopt_simplif","The file is damaged"])if(b.includes(m))hits.push(e.name+": "+m)}}};
w(process.argv[2]);console.log(process.argv[1].padEnd(16),"js",raw,"gzip",gz,hits.length?hits.join("; "):"nothing of animation graphs or model import")' "$1" "$2"; }
one() {
  rm -rf /tmp/out; mkdir -p /tmp/out
  npx vite build --config vite.tether.config.ts --outDir /tmp/out/tether --emptyOutDir >/tmp/t.log 2>&1 || tail -20 /tmp/t.log
  npx vite build --config vite.curbside.config.ts --outDir /tmp/out/curbside --emptyOutDir >/tmp/c.log 2>&1 || tail -20 /tmp/c.log
  npm run build:storm-rescue >/tmp/s.log 2>&1 || tail -20 /tmp/s.log
  echo "== $1"; for g in tether curbside; do sizes $g /tmp/out/$g; done
  S=$(git status --porcelain --ignored | grep -i storm | awk '{print $2}' | head -1); echo "storm in: $S"; tail -4 /tmp/s.log; [ -z "$S" ] || sizes storm "$S"
}
one after
git stash -u -q 2>/dev/null || true
git checkout -q -f 78c88ac && one before
