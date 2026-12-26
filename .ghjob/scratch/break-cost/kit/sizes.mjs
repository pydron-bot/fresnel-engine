// node sizes.mjs <dist> : every JS file, raw and gzip, and which the first page asks for itself
import { readdirSync, readFileSync, existsSync } from 'node:fs'; import { gzipSync } from 'node:zlib'; import { join } from 'node:path';
const [dist, label]=process.argv.slice(2); let raw=0,gz=0; const rows=[];
const html=existsSync(join(dist,'index.html'))?readFileSync(join(dist,'index.html'),'utf8'):'';
for (const f of readdirSync(dist,{recursive:true})) { if(!/\.(m?js)$/.test(f)) continue; const b=readFileSync(join(dist,f)), g=gzipSync(b,{level:9}).length; raw+=b.length; gz+=g; rows.push([g,b.length,f,html.includes(f.split('/').pop())?'in index.html':'', /own-pieces|broken-pieces/.test(b)?'HAS broken-pieces':'', /not closed: /.test(b)?'HAS breakModel':'']); }
rows.sort((a,b)=>b[0]-a[0]); console.log('== '+label,'JS',raw,'gzip',gz,'files',rows.length); for(const r of rows.slice(0,14)) console.log('   ',...r);
for (const r of rows.slice(14)) if (r[4]||r[5]) console.log('   ',...r);
