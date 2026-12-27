set -e; export OUT=/tmp/scratch SIZE=d; cat > lib.mjs <<'EOF_LIB'
import { createServer } from 'vite'; import { chromium } from 'playwright'; import { mkdirSync } from 'node:fs';
export const S=(process.env.OUT??'/tmp/claude-0/s/330879238384/scratchpad/land/music-check')+'/'; mkdirSync(S+'shots',{recursive:true});
export async function open(){ const s = await createServer({ configFile: 'tools/editor/vite.config.ts', cacheDir: S+'vite', logLevel:'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } }); await s.listen();
 const b = await chromium.launch({args:['--no-sandbox']}); const url=s.resolvedUrls.local[0]+'music.html';
 return { b, url, close: async()=>{await b.close(); await s.close();}, async page(n,seed){ const [w,h]={p:[390,844],l:[844,390],d:[1440,900]}[n]; const t=n!=='d'; const c=await b.newContext({viewport:{width:w,height:h},hasTouch:t,isMobile:t}); if(seed) await c.addInitScript(x=>{ if(!localStorage.getItem('seeded')){localStorage.setItem('fresnel:studio:music:1',x);localStorage.setItem('seeded','1');}},seed);
  const p=await c.newPage(); p.setDefaultTimeout(20000); p.errs=[]; p.on('pageerror',e=>{p.errs.push(e.message);console.log(n,'PAGEERROR',e.message)}); p.dialogs=[]; p.on('dialog',d=>{p.dialogs.push(d.message()); d.accept()}); p.t=t;
  p.do=(l)=>(typeof l==='string'?p.locator(l):l)[t?'tap':'click'](); p.draft=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('fresnel:studio:music:1')));
  p.st=()=>p.textContent('#status'); p.now=()=>p.textContent('.mp-now'); p.raw=()=>p.evaluate(()=>localStorage.getItem('fresnel:studio:music:1'));
  p.song=async(q)=>{await p.fill('#songSearch',q); await p.press('#songSearch','Enter'); await p.waitForFunction(()=>document.querySelector('#songSearch').value===''&&!document.querySelector('#preset').hasAttribute('aria-busy')); };
  p.shot=(x)=>p.screenshot({path:S+'shots/'+n+'-'+x+'.png'});
  await p.goto(url); await p.waitForSelector('.se-roll',{state:'attached'}); await p.waitForTimeout(300); return p; } }; }
EOF_LIB
cat > probe.mjs <<'EOF_PROBE'
import { open } from './lib.mjs'; const o=await open(); const log=(...a)=>console.log(...a); const n=process.env.SIZE;
try{ const p=await o.page(n); const at=()=>p.evaluate(()=>{const e=document.activeElement; const g=e.closest('[role=group]'); return e.tagName+' '+(e.getAttribute('aria-label')||e.title||e.textContent.slice(0,20)||e.id)+(g&&g!==e?' in '+g.getAttribute('aria-label'):'')});
 const key=async(sel,k='Enter')=>{ const l=p.locator(sel).first(); if(await l.isDisabled()){log(sel,'disabled');return;} await l.focus(); const b=await at(); await p.keyboard.press(k); await p.waitForTimeout(120); log(b,'--',k,'->',await at(),'|',await p.textContent('.mp-play')); };
 await p.song('outpost pulse'); await p.evaluate(()=>document.querySelectorAll('aside details').forEach(d=>d.open=true));
 for(const q of ['[aria-label="Use default for Detune"]','[aria-label="Use default for Room size"]','#part-chords > button','#part-chords .part:nth-of-type(2) button:text-is("Later")','#part-chords .part:nth-of-type(2) button:text-is("Earlier")','#part-chords .part:last-of-type button:text-is("Remove")','#part-melody .part button:text-is("Later")','#part-sections .part .partLayers button','.se-seq-r button:nth-of-type(2)','.se-seq-r .danger','text=+ Drum track','#mix .partLayers button']) await key(q);
 await key('.mp-write'); await p.waitForTimeout(200); log('score',!!(await p.draft()).score,await p.st());
 for(const q of ['.se-block .se-x','.se-lane:nth-of-type(3)','.se-tab.new','.se-chip:nth-of-type(3)','[title="Add a bar at the end"]','[title="Remove the last bar"]','.se-tab:first-child','.se-tools button:text-is("Duplicate")','.se-tools .danger','#undo','#redo']) await key(q);
 for(const q of ['#instrument-pad summary','#undo','.se-tab','#previewLayers','.mp-play']) await key(q,'Space');
 log('errors',p.errs.length);
}finally{await o.close()}
EOF_PROBE
timeout 500 node probe.mjs; rm -rf /tmp/scratch/vite
