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
import { open, S } from './lib.mjs'; import { readFileSync, readdirSync } from 'node:fs'; const o=await open(); const log=(...a)=>console.log(...a); const n=process.env.SIZE;
try{ const p=await o.page(n); p.shot=(x)=>p.screenshot({path:S+'shots/'+n+'-'+x+'.jpg',quality:78,type:'jpeg'}); const go=(s,b='start')=>p.locator(s).first().evaluate((e,b)=>e.scrollIntoView({block:b}),b);
 const small=async(w)=>{const r=await p.evaluate(()=>[...document.querySelectorAll('button,select,summary,input:not([type=range]):not([type=checkbox])')].map(e=>[e,e.getBoundingClientRect()]).filter(([e,r])=>r.width&&(r.width<39.5||r.height<37.5)).map(([e,r])=>(e.getAttribute('aria-label')||e.title||e.id||e.textContent).slice(0,24)+' '+Math.round(r.width)+'x'+Math.round(r.height))); log('small',w,r.length,[...new Set(r)].slice(0,12).join(' | ')); };
 await p.shot('1open'); await p.song('landfall'); await p.do('.mp-play'); await p.waitForTimeout(2500); await p.shot('2playing'); await small('score');
 await go('.se-tools'); await p.fill('.se-name','two words'); await p.keyboard.press('Enter'); await p.waitForTimeout(150); await go('.se-tools','center'); await p.shot('3section');
 await go('.se-seq'); await p.fill('[aria-label="Drum 1 level"]','7'); await p.locator('[aria-label="Drum 1 level"]').blur(); await p.waitForTimeout(100); await go('.se-seq'); await p.shot('4drums');
 await p.evaluate(()=>scrollTo(0,0)); await p.do('.mp-play'); await go('.se-scroll','center'); await p.evaluate(()=>{document.querySelector('.se-scroll').scrollLeft=0}); await p.waitForTimeout(200); { const b=await p.locator('.se-scroll').boundingBox(); const x=b.x+80,y=b.y+10; if(p.t) await p.touchscreen.tap(x,y); else await p.mouse.click(x,y); } await p.fill('[data-item="score-bar.beat"] input','nosuch'); await p.keyboard.press('Enter'); await p.waitForTimeout(150); await go('.se-pop','center'); await p.shot('5bar'); await small('bar'); await p.keyboard.press('Escape');
 await p.do('#instrument-melody summary'); await go('#instrument-melody'); await p.fill('#mix-leadGlide','9'); await p.locator('#mix-leadGlide').blur(); await p.do('[aria-label="Help with Lead level"]'); await go('#instrument-melody'); await p.shot('6melody'); await small('sound'); await p.do('#instrument-melody summary');
 await p.do('#instrument-track summary'); await go('[aria-label="Volume slider"]'); await p.evaluate(()=>scrollBy(0,-90)); await p.shot('7track'); await p.do('#instrument-track summary');
 await p.do('#part-overlays summary'); const f=p.locator('#part-overlays label:has-text("Ostinato") input').first(); await f.fill('1 q'); await f.blur(); await go('#part-overlays'); await p.waitForTimeout(100); await p.shot('8layers'); await p.do('#part-overlays summary');
 await p.song('void drift'); await p.do('#part-sections summary'); await p.do('#part-sections > button'); await go('#part-sections'); await p.shot('9mood'); await p.evaluate(()=>scrollTo(0,0)); await p.waitForTimeout(300); await p.shot('9top');
 log('errors',p.errs.join(';'),'overflow',await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth));
}finally{await o.close()}
for(const f of readdirSync(S+'shots')) { const b=readFileSync(S+'shots/'+f).toString('base64'); console.log('@@PIC '+f); for(let i=0;i<b.length;i+=1000) console.log(b.slice(i,i+1000)); console.log('@@END'); }
EOF_PROBE
timeout 900 node probe.mjs; rm -rf /tmp/scratch/vite
