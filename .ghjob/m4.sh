set -e; export OUT=/tmp/scratch SIZE=d-4004; cat > lib.mjs <<'EOF_LIB'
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
import { open } from './lib.mjs'; const o=await open(); const log=(...a)=>console.log(...a); const [n,seed]=process.env.SIZE.split('-');
let s=+seed; const R=()=>{ s=(s+0x6d2b79f5)|0; let t=Math.imul(s^(s>>>15),1|s); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }; const pick=a=>a[Math.floor(R()*a.length)];
try{ const p=await o.page(n); p.on('download',()=>{}); const songs=['landfall','iron march','void drift','interference','breach','score-example','astral'];
 await p.song(pick(songs)); await p.do('.mp-play'); await p.evaluate(()=>document.querySelectorAll('aside details').forEach(d=>d.open=true));
 const kinds={}; let last='',refused=0,steps=0; const seen=new Set();
 for(let i=0;i<+(process.env.STEPS??420);i++){
  const c=await p.evaluate(()=>{ window.items=[...document.querySelectorAll('button,select,input')].filter(e=>!e.disabled&&e.offsetParent&&!['import','export','file','preset','songSearch'].includes(e.id)&&!e.classList.contains('explain')); return items.map((e,i)=>({i,tag:e.tagName,type:e.type,k:e.dataset.field||e.closest('[data-item]')?.dataset.item||(e.closest('#parts')?'part ':'')+(e.getAttribute('aria-label')||e.title||e.id||e.closest('label')?.firstChild?.textContent||e.textContent).trim().slice(0,30),cell:e.classList.contains('se-cell'),min:e.min,max:e.max,opts:e.options&&[...e.options].map(o=>o.value)})); });
  const by=R(); const pool=by<.45?c.filter(x=>x.tag==='INPUT'):by<.6?c.filter(x=>x.tag==='SELECT'):c.filter(x=>x.tag==='BUTTON'&&(!x.cell||R()<.06)); if(!pool.length) continue; const x=pick(pool); steps++;
  const how=x.tag==='SELECT'?['select',pick(x.opts)]:x.type==='checkbox'?['click']:x.type==='range'?['range',(+x.min+R()*(+x.max-x.min)).toFixed(2)]:x.type==='number'?['fill',pick([+x.min,+x.max,+x.min-1,+x.max+3,'',(+x.min+R()*(x.max-x.min)).toFixed(R()<.5?0:2)])+'']:x.tag==='INPUT'?['fill',pick(['','C3 E3 G3','H9 x','x.o-','1 . 3','A','pad bass','Am','two words','C3 '.repeat(20).trim(),'pad, drums crash','é♭'])]:['click'];
  const enter=R()<.3; const r=await p.evaluate(([i,how,enter])=>{ const e=items[i]; if(!e||!e.isConnected) return 'gone'; e.focus({preventScroll:true}); if(how[0]==='click') e.click(); else { e.value=how[1]; e.dispatchEvent(new Event('input',{bubbles:true})); if(enter&&e.tagName==='INPUT') e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); if(e.isConnected) e.dispatchEvent(new Event('change',{bubbles:true})); } return document.getElementById('status').textContent; },[x.i,how,enter]);
  if(/not kept|Error|not opened/i.test(r)){ refused++; const w=x.k+' <- '+JSON.stringify(how)+' · '+r; if(!seen.has(x.k)){seen.add(x.k);log('REFUSED BY THE READER',w);} }
  if(i%7===0){ const op=pick(['#undo','#undo','#redo']); if(!await p.isDisabled(op)) await p.evaluate(q=>document.querySelector(q).click(),op); }
  if(i%60===59){ const st=await p.evaluate(()=>({now:document.querySelector('.mp-now').textContent,play:document.querySelector('.mp-play').textContent,dup:document.querySelectorAll('.se-pop').length,over:document.documentElement.scrollWidth-innerWidth})); const raw=await p.raw(); let u=0; while(u<8&&!await p.isDisabled('#undo')){await p.evaluate(()=>document.querySelector('#undo').click());u++;} for(let j=0;j<u;j++) await p.evaluate(()=>document.querySelector('#redo').click()); const back=raw===await p.raw(); if(!back||st.over>0||st.dup>1) log('step',i,'undo+redo x',u,back?'same':'DIFFERENT',JSON.stringify(st)); if(st.play.includes('Listen')) await p.evaluate(()=>document.querySelector('.mp-play').click()); else log('step',i,st.now.slice(0,70)); if(R()<.4){ await p.song(pick(songs)).catch(e=>log('song',e.message.split('\n')[0])); await p.evaluate(()=>document.querySelectorAll('aside details').forEach(d=>d.open=true)); } } await p.waitForTimeout(R()<.1?150:5);
 }
 const raw=await p.raw(); await p.reload(); await p.waitForSelector('.se-roll',{state:'attached'}); log(n,seed,steps,'steps, refused by the reader',refused,'errors',[...new Set(p.errs)].join(' ; ')||0,'reload same',raw===await p.raw(),await p.st());
}finally{await o.close()}
EOF_PROBE
timeout 500 node probe.mjs; rm -rf /tmp/scratch/vite
