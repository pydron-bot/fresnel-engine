(()=>{let q=[];const flush=()=>{if(q.length){fetch('/log',{method:'POST',body:q.join('\n'),keepalive:true}).catch(()=>{});q=[]}};setInterval(flush,50);const log=(s)=>q.push(s);
const probe=document.createElement('div');probe.style.cssText='position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';document.body.append(probe);
const r=(x)=>Math.round(x*10)/10,D=document.documentElement,meta=document.querySelector('meta[name=viewport]');
const look=()=>{const c=getComputedStyle(probe),v=visualViewport,b=document.getElementById('view').getBoundingClientRect(),k=document.getElementById('c').getBoundingClientRect();return 'inner '+innerWidth+'x'+innerHeight+' vv '+[v.width,v.height,v.offsetLeft,v.offsetTop,v.pageLeft,v.pageTop,v.scale].map(r).join(',')+' scroll '+scrollX+','+scrollY+' client '+D.clientHeight+' sh '+D.scrollHeight+' html '+r(D.getBoundingClientRect().top)+'+'+r(D.getBoundingClientRect().height)+' body '+r(document.body.getBoundingClientRect().top)+' view '+r(b.x)+','+r(b.y)+' canvas '+r(k.y)+'+'+r(k.height)+' env '+[c.paddingTop,c.paddingRight,c.paddingBottom,c.paddingLeft].map(parseFloat).join(',')+' w '+window.orientation+' fit '+meta.content.includes('cover')+' min '+(D.style.minHeight?1:0)};
let prev='';const say=(w)=>{const s=look();if(s!==prev||w==='ask'){prev=s;log('STATE '+w+' '+s)}};setInterval(()=>say('poll'),100);for(const e of['resize','scroll','orientationchange','pageshow','visibilitychange'])addEventListener(e,()=>{log('on '+e);say(e)},true);visualViewport.addEventListener('scroll',()=>say('vvscroll'));visualViewport.addEventListener('resize',()=>say('vvresize'));
new MutationObserver(()=>log('META '+(meta.content.includes('cover')?'cover':'bare'))).observe(meta,{attributes:true});
const id=(e)=>e?.id||e?.tagName||'none';
for(const t of['pointerdown','pointercancel','click'])addEventListener(t,(e)=>log('EV '+t+' '+r(e.clientX)+','+r(e.clientY)+' page '+r(e.pageX)+','+r(e.pageY)+' screen '+r(e.screenX)+','+r(e.screenY)+' on '+id(e.target)+' point '+id(document.elementFromPoint(e.clientX,e.clientY))),true);
const raf=()=>new Promise((f)=>requestAnimationFrame(()=>requestAnimationFrame(f)));const content=meta.content;
const act={ask(){say('ask')},
 async top(){scrollTo(0,0)},
 async nudge(){const h=D.style.cssText,b=document.body.style.cssText;D.style.overflow='auto';D.style.height='calc(100% + 100px)';document.body.style.overflow='visible';await raf();scrollTo(0,20);await raf();scrollTo(0,0);await raf();D.style.cssText=h;document.body.style.cssText=b},
 async nomin(){D.style.minHeight=''},
 async toggle(){meta.content=content.replace(/,\s*viewport-fit=cover/,'');await raf();meta.content=content},
 async scale(){meta.content=content.replace('initial-scale=1.0','initial-scale=1.001');await raf();meta.content=content},
 async reflow(){document.body.style.display='none';await raf();document.body.style.display=''}};
setInterval(async()=>{try{for(const x of await(await fetch('/next')).json()){log('DO '+x);await act[x]?.();}}catch{}},120);
log('boot');say('boot')})()
