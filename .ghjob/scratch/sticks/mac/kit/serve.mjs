// serve.mjs <port> <log> <shots> <name=root,…>: the screens page of each checkout, and a wire between it and the test.
import { createRequire } from 'node:module';
import { appendFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createServer as http } from 'node:http';
import { pathToFileURL } from 'node:url';
const [port, log, shots, roots] = process.argv.slice(2);
const req = createRequire(process.cwd() + '/package.json');
const { build } = await import(pathToFileURL(process.cwd() + '/node_modules/vite/dist/node/index.js'));
const t0 = Date.now(), say = (t) => { const l = ((Date.now() - t0) / 1000).toFixed(2) + ' ' + t; appendFileSync(log, l + '\n'); };
let current = 0, job = null, waiting = null, n = 0; const pages = [];
const LAB = `<script>
for(const t of ['error','unhandledrejection']) window.addEventListener(t,(e)=>fetch('/log',{method:'POST',body:t+' '+(e.message||e.reason||(e.target&&e.target.src))+' '+(e.filename||'')+':'+(e.lineno||'')}),true);
let tries=0; const wait=()=>{ if(document.documentElement.dataset.ready!=='1'){ if(++tries%50===0) fetch('/log',{method:'POST',body:'not ready after '+tries/10+' s, '+document.readyState}); return setTimeout(wait,100); }
 fetch('/log',{method:'POST',body:'ready '+innerWidth+'x'+innerHeight+' '+navigator.userAgent});
 const s=window.screens; let last='',lines=[]; let busy=0; (function b(){ requestAnimationFrame(b); if(busy){const t=performance.now(); while(performance.now()-t<180);} })();
 const lab=window.lab={ lastDown:'', busy(v){busy=v}, at(q){const r=document.querySelector(q).getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2];},
  start(n){ delete document.body.dataset.talking; document.getElementById('talk').hidden=true; s.show(n); document.body.dataset.scene='play'; s.pad.setWeapon('smg',true,false); const c=s.pad.controller; c.stickPointer=c.aimPointer=null; c.stickParked=c.aimParked=false; for(const b of c.buttons.values()) c.releaseButton(b); for(const k in s.out.held) s.out.held[k]=false; s.out.moveX=s.out.moveY=0; lines=[]; last=''; return 1; },
  state(w){ const c=s.pad.controller,o=s.out; const st={stick:c.stickPointer,parked:c.stickParked,aim:c.aimPointer,held:Object.keys(o.held).filter(k=>o.held[k]),move:[+o.moveX.toFixed(2),+o.moveY.toFixed(2)],scale:visualViewport.scale};
   const bad=st.stick!==null||st.aim!==null||st.held.length||st.move[0]||st.move[1]; const t=(bad?'STUCK ':'ok    ')+w+' '+JSON.stringify(st)+' | '+lines.join(' '); lines=[]; last=''; fetch('/log',{method:'POST',body:t}); return bad?1:0; } };
 for(const t of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture','touchstart','touchmove','touchend','touchcancel','blur','focus','visibilitychange','pagehide','pageshow','gesturestart']) window.addEventListener(t,(e)=>{ const el=e.target; if(t==='pointerdown') lab.lastDown=e.clientX+','+e.clientY; const n=t.replace('pointer','p.').replace('touch','t.')+(e.pointerId!==undefined?'#'+e.pointerId:e.touches?'['+[...e.touches].map(q=>q.identifier)+']':'')+'@'+(el.id||String((el.className&&el.className.baseVal)??el.className??'').split(' ').slice(-1)[0]||el.nodeName||'win'); if(n!==last&&!(t.endsWith('move')&&lines.length>60)) lines.push(n); last=n; },true);
 (async function poll(){ try{ const r=await (await fetch('/job?p='+location.port)).json(); if(r){ let v; try{ v=await (0,eval)(r.code); }catch(e){ v='error '+e.message; } await fetch('/done?i='+r.i,{method:'POST',body:String(v)}); } }catch{} setTimeout(poll,60); })();
}; wait();</script>`;
const wire = (rq, rs, next) => {
  const u = new URL(rq.url, 'http://x'); const chunks = [];
  const body = (fn) => { rq.on('data', (c) => chunks.push(c)); rq.on('end', () => fn(Buffer.concat(chunks))); };
  const send = (t) => { rs.setHeader('cache-control', 'no-store'); rs.end(String(t)); };
  if (u.pathname === '/pages') return send(pages.join(','));
  if (u.pathname === '/log') return body((b) => { say(String(b)); send(''); });
  if (u.pathname === '/shot') return body((b) => { writeFileSync(`${shots}/${u.searchParams.get('n')}.png`, b); send(''); });
  if (u.pathname === '/eval') return body((b) => { const i = ++n; job = { i, code: String(b) }; const stop = setTimeout(() => { if (waiting?.i === i) { waiting = null; job = null; say('no answer to ' + String(b).slice(0, 80)); send(''); } }, 20000); waiting = { i, send: (t) => { clearTimeout(stop); send(t); } }; });
  if (u.pathname === '/job') { if (+u.searchParams.get('p') !== current) return send('null'); const j = job; job = null; return send(JSON.stringify(j)); }
  if (u.pathname === '/use') { current = +u.searchParams.get('p'); return send(''); }
  if (u.pathname === '/done') return body((b) => { if (waiting && String(waiting.i) === u.searchParams.get('i')) { waiting.send(String(b)); waiting = null; } send(''); });
  next?.();
};
http((a, b) => wire(a, b, () => b.end())).listen(+port);
let p = +port + 1;
for (const r of roots.split(',')) {
  const [name, root] = r.split('=');
  const out = `/tmp/lab-${name}`;
  await build({ configFile: false, root, base: './', logLevel: 'error', publicDir: false, define: { 'import.meta.env.VITE_APP_VERSION': '"9.0.0"' },
    build: { outDir: out, emptyOutDir: true, target: 'es2022', rollupOptions: { input: `${root}/scripts/curbside-screens/index.html` } },
    plugins: [{ name: 'lab', transformIndexHtml: (h) => h.replace('</body>', LAB + '</body>') }] });
  const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', wasm: 'application/wasm' };
  http((a, b) => wire(a, b, () => {
    const path = decodeURIComponent(new URL(a.url, 'http://x').pathname), f = [out + path, root + '/public' + path, path.startsWith('/examples/public/') ? root + path : ''].find((q) => q && !path.endsWith('/') && !path.includes('..') && existsSync(q));
    if (!f) return (b.statusCode = 404), b.end();
    b.setHeader('content-type', TYPES[f.split('.').pop()] ?? 'application/octet-stream'); b.end(readFileSync(f));
  })).listen(p);
  pages.push(`${name}=http://127.0.0.1:${p}/scripts/curbside-screens/index.html?device=touch`); p++;
}
console.log('serving', pages.join(' '));
