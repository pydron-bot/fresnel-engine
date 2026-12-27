npm run build:docs >/dev/null 2>&1
cat > k.mjs <<'J'
import { chromium } from 'playwright'; import { preview } from 'vite';
const s=await preview({configFile:false,build:{outDir:'dist-demo'},preview:{host:'127.0.0.1',port:0}});const url=`http://127.0.0.1:${s.httpServer.address().port}/docs/`;
const b=await chromium.launch();const k=await (await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'})).newPage();
const f=(p=k)=>p.evaluate(()=>{const a=document.activeElement,r=a.getBoundingClientRect(),o=getComputedStyle(a);return a.tagName+' '+(a.getAttribute('aria-label')||a.textContent||'').trim().slice(0,28)+' @'+Math.round(r.x)+','+Math.round(r.y)+' '+Math.round(r.width)+'x'+Math.round(r.height)+' '+o.outlineStyle});
await k.goto(url+'rigid-bodies.html');for(let i=0;i<16;i++){await k.keyboard.press('Tab');console.log('TAB',i,await f())}
await k.goto(url+'rigid-bodies.html');await k.keyboard.press('Tab');await k.keyboard.press('Enter');for(let i=0;i<9;i++){await k.keyboard.press('Tab');console.log('SKIP',i,await f())}
await k.keyboard.press('Control+k');await k.keyboard.type('contact');await k.waitForTimeout(300);await k.keyboard.press('ArrowDown');console.log('DOWN',await f());await k.keyboard.press('Enter');await k.waitForTimeout(500);console.log(k.url(),await k.evaluate(()=>scrollY));
await k.keyboard.press('Control+k');await k.keyboard.press('Escape');console.log('esc',await f());
await k.keyboard.press('Control+k');await k.fill('#search input','playground');await k.waitForTimeout(200);await k.keyboard.press('Enter');await k.waitForTimeout(600);console.log('text fragment',k.url(),await k.evaluate(()=>scrollY),await k.evaluate(()=>[...document.querySelectorAll('h2,h3')].find(h=>h.getBoundingClientRect().top>=0)?.textContent));
const names=(await k.evaluate(()=>fetch('./search.json').then(r=>r.json()))).map(p=>p[0]);
// contrast / focus order / headings / long lines / alt / duplicates on all pages
for(const n of ['index',...names]){await k.goto(url+n+'.html');console.log(n,JSON.stringify(await k.evaluate(()=>{const L=[...document.querySelectorAll('h1,h2,h3,h4')].map(h=>+h.tagName[1]);let skip=0;for(let i=1;i<L.length;i++)if(L[i]-L[i-1]>1)skip++;const pre=[...document.querySelectorAll('article pre')];return{words:document.querySelector('article').innerText.split(/\s+/).length,skip,pre:pre.length,preWide:pre.filter(p=>p.scrollWidth>p.clientWidth).length,longest:Math.max(0,...pre.flatMap(p=>p.textContent.split('\n').map(l=>l.length))),bigP:Math.max(0,...[...document.querySelectorAll('article p, article li')].map(p=>p.innerText.length)),out:document.querySelectorAll('article a.out').length,emptyCells:[...document.querySelectorAll('td')].filter(t=>!t.innerText.trim()&&!t.querySelector('img')).length}})))}
// links between site pages answer
const seen=new Set();for(const n of ['index',...names]){const h=await (await fetch(url+n+'.html')).text();for(const m of h.matchAll(/href="(\.\.?\/[^"]+|[a-z\d-]+\.html[^"]*)"/g))seen.add(m[1].split('#')[0])}
console.log([...seen].filter(x=>x.startsWith('../')).join('\n'));
await b.close();await s.close();
J
node k.mjs
