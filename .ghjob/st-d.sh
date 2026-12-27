cat > scripts/zz-diag.mjs <<'EOF_GAME'
import { spawn } from 'node:child_process';
import { execSync } from 'node:child_process';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { wideStorage } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/fire-volume-check.mjs';
const server = spawn('npx', ['vite', '--port', '4419', '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore', detached: true, cwd: '/home/runner/work/fresnel-engine/fresnel-engine' });
const url='http://127.0.0.1:4419/features/fire-volume/index.html?tier=ultra&hour=22&auto=none';
for (let i=0;i<300;i++){ if (await fetch(url).then(r=>r.ok,()=>false)) break; await new Promise(r=>setTimeout(r,200)); }
const b = await launchGpuBrowser('vulkan', { extraArgs: ['--disable-gpu-watchdog'] });
try {
const p = await b.newPage({viewport:{width:320,height:180}});
const t0=Date.now();
const mem=()=>{ try { return execSync("ps -eo rss,args --sort=-rss | grep 'type=gpu-process' | grep -v grep | head -3 | awk '{printf \"%d \", $1/1024}'").toString(); } catch { return '?'; } };
p.on('console', m=>{ const t=m.text(); if(/^@|lost|FireVolume/.test(t)) console.log(((Date.now()-t0)/1000).toFixed(1), t.slice(0,300), '| gpu MB', mem()); });
await p.addInitScript(wideStorage);
await p.addInitScript(()=>{ const was=GPUDevice.prototype.createComputePipelineAsync; let q=Promise.resolve();
 GPUDevice.prototype.createComputePipelineAsync=function(d){ const r=q.then(async()=>{ if(globalThis.__bad) throw new Error('skipped'); console.log('@start '+d.label+' '+d.compute.entryPoint); const x=await was.call(this,d); console.log('@done '+d.label); return x;}); q=r.catch((e)=>{ if(!globalThis.__bad){ globalThis.__bad=1; console.log('@bad '+d.label+' '+e);} }); return r; }; });

await p.addInitScript((stubs)=>{ const was=GPUDevice.prototype.createShaderModule;
 GPUDevice.prototype.createShaderModule=function(d){ let c=d.code; for(const [name,body] of stubs){ const i=c.indexOf('fn '+name+'('); if(i<0) continue; const o=c.indexOf('{',i); let n=1,j=o+1; while(n){ if(c[j]=='{')n++; if(c[j]=='}')n--; j++; } c=c.slice(0,o)+'{'+body+'}'+c.slice(j); console.log('@stub '+name); }
 return was.call(this,{...d,code:c}); }; }, [["burstVariation", "return vec2f(1.0, 1.0);"], ["meshSourceAt", "return MeshSource(vec4i(0), vec4f(0), vec4f(0));"], ["correctedFineScalars", "return load(auxiliary, id);"], ["solidAt", "return false;"]]);
await p.goto(url);
await p.waitForFunction(()=>globalThis.fireLab?.frames>2,null,{timeout:2400000,polling:200});
console.log(JSON.stringify(await p.evaluate(()=>globalThis.fireLab.look())));
} catch(e){console.log(String(e).slice(0,300));} finally { await b.close(); process.kill(-server.pid); }

EOF_GAME
node --check scripts/zz-diag.mjs && timeout 1500 node scripts/zz-diag.mjs
