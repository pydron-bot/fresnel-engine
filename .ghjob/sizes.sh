set -e
mkdir -p /tmp/scratch/out
run() { npx vite build > /tmp/$1.site.log 2>&1; npm run build:games > /tmp/$1.games.log 2>&1; npm run build > /tmp/$1.lib.log 2>&1; npm run build:storm-rescue > /tmp/$1.storm.log 2>&1; mv dist-demo /tmp/$1-demo; ls -la dist/cli.mjs dist/index.js 2>/dev/null || true; du -sb /tmp/$1-demo dist; rm -rf dist; }
NOW=$(git rev-parse HEAD)
run now
git checkout -q -f ad7adb0 2>/dev/null || { git fetch -q --depth 300 origin wip/rc66; git checkout -q -f ad7adb0; }
run before
node -e '
const fs=require("fs"),p=require("path"),z=require("zlib");
const walk=(d,r="")=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name),r+e.name+"/"):[r+e.name]);
const sum=(d)=>{const o={};for(const f of walk(d)){if(!/\.(js|css|html)$/.test(f)||/sw\.js$/.test(f))continue;const b=fs.readFileSync(p.join(d,f));const k=f.replace(/-[\w-]{8}\.(js|css)$/,".$1");const e=o[k]??=[0,0,0];e[0]+=b.length;e[1]+=z.gzipSync(b).length;e[2]++}return o};
const a=sum("/tmp/before-demo"),b=sum("/tmp/now-demo");const t={};
for(const k of new Set([...Object.keys(a),...Object.keys(b)])){const x=a[k]??[0,0,0],y=b[k]??[0,0,0];const g=k.split("/")[0];(t[g]??=[0,0,0,0]);t[g][0]+=x[0];t[g][1]+=y[0];t[g][2]+=x[1];t[g][3]+=y[1];if(x[0]!==y[0])console.log(k,x.join(),"->",y.join())}
console.log("group before now gz-before gz-now");for(const[g,v]of Object.entries(t))if(v[0]!==v[1]||/curbside|tether|storm/.test(g))console.log(g,...v)
' 
