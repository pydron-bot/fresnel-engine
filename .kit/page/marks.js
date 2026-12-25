(()=>{let q=[];const flush=()=>{if(q.length){fetch('/log',{method:'POST',body:q.join('\n'),keepalive:true}).catch(()=>{});q=[]}};setInterval(flush,60);const log=(s)=>q.push(s);
const probe=document.createElement('div');probe.style.cssText='position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';document.body.append(probe);
const r=(x)=>Math.round(x*10)/10;
const look=()=>{const c=getComputedStyle(probe),v=visualViewport;return 'STATE inner '+innerWidth+'x'+innerHeight+' vv '+[v.width,v.height,v.offsetLeft,v.offsetTop,v.pageTop].map(r).join(',')+' scroll '+scrollX+','+scrollY+' body '+document.body.getBoundingClientRect().top+' env '+[c.paddingTop,c.paddingRight,c.paddingBottom,c.paddingLeft].map(parseFloat).join(',')+' w '+window.orientation+' standalone '+navigator.standalone};
let prev='';const say=()=>{const s=look();if(s!==prev){prev=s;log(s)}};setInterval(say,300);for(const e of['resize','scroll','orientationchange','pageshow'])addEventListener(e,say);
const id=(e)=>e?.id||e?.tagName||'none';
for(const t of['pointerdown','pointerup','pointercancel','click'])addEventListener(t,(e)=>log('EV '+t+' '+r(e.clientX)+','+r(e.clientY)+' id '+e.pointerId+' at '+r(e.timeStamp)+' seen '+r(performance.now())+' on '+id(e.target)+' point '+id(document.elementFromPoint(e.clientX,e.clientY))),true);
for(const t of['touchstart','touchend','touchcancel'])addEventListener(t,(e)=>{const p=e.changedTouches[0];log('EV '+t+' '+r(p.clientX)+','+r(p.clientY)+' at '+r(e.timeStamp))},{capture:true,passive:true});
log('boot');say()})()
