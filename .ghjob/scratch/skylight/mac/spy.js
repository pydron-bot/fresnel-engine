(()=>{ // evidence line: watches the GPU from the page, reads the sky's map, the lookup and the canvas back, and plays a scenario
const Q=new URLSearchParams(location.search), T0=performance.now(); let n=0; const say=(k,m)=>{ if(n++<900) return fetch('/log',{method:'POST',body:((performance.now()-T0)/1000).toFixed(1)+' '+k+' '+String(m).slice(0,1900)}).catch(()=>{}) };
for(const k of ['error','warn','info']){const o=console[k];console[k]=(...a)=>{say(k,a.map(x=>x&&x.stack?x.message+' '+x.stack.slice(0,600):typeof x==='object'?JSON.stringify(x):x).join(' '));o.apply(console,a)}}
addEventListener('error',e=>say('pageerror',e.message+' '+(e.filename||'')+':'+e.lineno));addEventListener('unhandledrejection',e=>say('rejection',e.reason&&e.reason.stack||e.reason));
const round=+(sessionStorage.getItem('round')||0);
say('ua',navigator.userAgent+' gpu='+!!navigator.gpu+' '+innerWidth+'x'+innerHeight+' dpr '+devicePixelRatio+' round '+round);
const live=new Map(); let dev=null, canvasTex=null, want=null, bytes=0, gpuErrors=0;
const size=d=>{const s=d.size;const a=Array.isArray(s)?s:[s.width,s.height??1,s.depthOrArrayLayers??1];return [a[0],a[1]??1,a[2]??1]};
if(navigator.gpu&&self.GPUAdapter){
 const R=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=async function(d){const v=await R.call(this,d);dev=v;const i=this.info||{};say('device',[i.vendor,i.architecture,i.device,i.description].join('|')+' tex '+v.limits.maxSampledTexturesPerShaderStage+' features '+[...v.features].join(','));v.addEventListener('uncapturederror',e=>{gpuErrors++;say('GPUERROR',e.error.message)});v.lost.then(l=>say('LOST',l.reason+' '+l.message+' '+self.__recent()));return v};
 const M=GPUDevice.prototype.createShaderModule;GPUDevice.prototype.createShaderModule=function(d){const m=M.call(this,d);m.getCompilationInfo&&m.getCompilationInfo().then(c=>{for(const x of c.messages)if(x.type==='error')say('WGSL',(d.label||'')+' '+x.lineNum+':'+x.linePos+' '+x.message+' >> '+(d.code.split('\n')[x.lineNum-1]||'').slice(0,300))});return m};
 const C=GPUDevice.prototype.createTexture;GPUDevice.prototype.createTexture=function(d){const t=C.call(this,d);const l=d.label||'';if(/PMREM\.cubeUv|DFG_LUT/.test(l)){live.set(t,{l,f:d.format,s:size(d),u:d.usage});say('texture',l+' '+d.format+' '+size(d)+' usage '+d.usage)}return t};
 const X=GPUTexture.prototype.destroy;GPUTexture.prototype.destroy=function(){if(live.has(this)){say('DESTROYED',live.get(this).l);live.delete(this)}return X.call(this)};
 const recent=[],pend=new Set();for(const f of ['createRenderPipeline','createRenderPipelineAsync','createComputePipeline','createComputePipelineAsync']){const o=GPUDevice.prototype[f];GPUDevice.prototype[f]=function(d){const l=(d.label||f)+(d.multisample?.count>1?' x'+d.multisample.count:'');recent.push(((performance.now()-T0)/1000).toFixed(2)+' '+l);if(recent.length>6)recent.shift();const r=o.call(this,d);if(r?.then){pend.add(l);r.then(()=>pend.delete(l),()=>pend.delete(l))}return r}};
 // what each submit draws, and how long the GPU takes over it
 const vw=new WeakMap(),cb=new WeakMap(),open=new Map();let sn=0,slow=0;
 const V=GPUTexture.prototype.createView;GPUTexture.prototype.createView=function(d){const v=V.call(this,d);vw.set(v,(this.label||'?')+' '+this.width+'x'+this.height+(this.sampleCount>1?' x'+this.sampleCount:'')+' '+this.format);return v};
 const BR=GPUCommandEncoder.prototype.beginRenderPass;GPUCommandEncoder.prototype.beginRenderPass=function(d){const p=BR.call(this,d);const a=[...(d.colorAttachments||[])][0];const o={to:a?vw.get(a.view)||'canvas?':'depth',n:0,last:''};p.__o=o;(this.__l??=[]).push(o);return p};
 const BC=GPUCommandEncoder.prototype.beginComputePass;GPUCommandEncoder.prototype.beginComputePass=function(d){const p=BC.call(this,d);const o={to:'compute',n:0,last:''};p.__o=o;(this.__l??=[]).push(o);return p};
 for(const C of [GPURenderPassEncoder,GPUComputePassEncoder]){const s=C.prototype.setPipeline;C.prototype.setPipeline=function(x){if(this.__o)this.__o.last=x.label;return s.call(this,x)};for(const f of ['draw','drawIndexed','drawIndirect','drawIndexedIndirect','dispatchWorkgroups'])if(C.prototype[f]){const o=C.prototype[f];C.prototype[f]=function(...a){if(this.__o)this.__o.n++;return o.apply(this,a)}}}
 const F=GPUCommandEncoder.prototype.finish;GPUCommandEncoder.prototype.finish=function(d){const b=F.call(this,d);if(this.__l)cb.set(b,this.__l);return b};
 const what=l=>l.map(o=>o.to+' ('+o.n+', '+o.last+')').join(' + ').slice(0,260);
 const SS=GPUQueue.prototype.submit;GPUQueue.prototype.submit=function(b){b=[...b];SS.call(this,b);const l=b.flatMap(x=>cb.get(x)||[]);const id=++sn,t=performance.now();open.set(id,l);this.onSubmittedWorkDone().then(()=>{open.delete(id);const ms=performance.now()-t;if(ms>150&&slow++<25)say('slow',id+' '+ms.toFixed(0)+' ms '+what(l))},()=>{})};
 self.__recent=()=>'submits '+sn+' unfinished '+open.size+': '+[...open].slice(0,4).map(([i,l])=>i+' '+what(l)).join(' || ')+' ;; last asked '+recent.join(' | ')+' ;; waiting '+[...pend].join(' | ');
 const K=GPUCanvasContext.prototype.configure;GPUCanvasContext.prototype.configure=function(d){return K.call(this,{...d,usage:(d.usage??16)|1})};
 const G=GPUCanvasContext.prototype.getCurrentTexture;GPUCanvasContext.prototype.getCurrentTexture=function(){const t=G.call(this);canvasTex=t;Promise.resolve().then(()=>{canvasTex=null});return t};
 const S=GPUQueue.prototype.submit;GPUQueue.prototype.submit=function(b){S.call(this,b);if(want&&canvasTex){const t=canvasTex;const w=want;try{const bpp=/16float/.test(t.format)?8:4,row=Math.ceil(t.width*bpp/256)*256,buf=dev.createBuffer({size:row*t.height,usage:9});const e=dev.createCommandEncoder();e.copyTextureToBuffer({texture:t},{buffer:buf,bytesPerRow:row},[t.width,t.height]);S.call(this,[e.finish()]);w.shot?.buf.destroy();w.shot={buf,row,bpp,w:t.width,h:t.height}}catch(x){w.err=String(x)}}}}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function black(){ if(!dev) return 'no gpu'; const w=want={};await wait(350);want=null;if(!w.shot)return 'none '+(w.err||'');const s=w.shot;await s.buf.mapAsync(1);const a=new Uint8Array(s.buf.getMappedRange());let z=0,c=0,sum=0;for(let y=0;y<s.h;y+=3)for(let x=0;x<s.w;x+=3){const o=y*s.row+x*s.bpp;c++;if(s.bpp===4){const v=a[o]+a[o+1]+a[o+2];sum+=v;if(!v)z++}}s.buf.destroy();return 'zero '+(100*z/c).toFixed(1)+'% mean '+(sum/c/3).toFixed(1)+' '+s.w+'x'+s.h}
const half=h=>{const e=(h>>10)&31,m=h&1023,s=h>>15?-1:1;return e===31?(m?NaN:s*Infinity):e?s*2**(e-15)*(1+m/1024):s*2**-14*(m/1024)};
async function read(t,i){const ch=/^rgba/.test(i.f)?4:2,bpp=ch*2,[w,h]=i.s,row=Math.ceil(w*bpp/256)*256,buf=dev.createBuffer({size:row*h,usage:9}),e=dev.createCommandEncoder();e.copyTextureToBuffer({texture:t},{buffer:buf,bytesPerRow:row},[w,h]);dev.queue.submit([e.finish()]);await buf.mapAsync(1);const a=new Uint16Array(buf.getMappedRange());const o={};
 // the top half holds the sharp picture of the sky, the bottom half its blurred ones, which the world's materials read
 for(const [k,y0,y1] of h>100?[['sharp',0,h/2],['blurred',h/2,h]]:[['all',0,h]]){let nan=0,inf=0,zero=0,neg=0,mx=0,sum=0,c=0,first='';for(let y=y0;y<y1;y++)for(let x=0;x<w;x++)for(let q=0;q<Math.min(ch,3);q++){const v=a[y*row/2+x*ch+q];const ex=(v>>10)&31;c++;if(ex===31){if(!first)first=x+','+y;v&1023?nan++:inf++}else{const f=half(v);if(!f)zero++;else if(f<0)neg++;if(f>mx)mx=f;sum+=f}}o[k]={nan,inf,neg,zero:+(100*zero/c).toFixed(1),max:+mx.toPrecision(3),mean:+(sum/c).toPrecision(3),first}}
 buf.destroy();return o}
let last={},bad=0;
async function look(tag){ if(!dev)return; for(const [t,i] of [...live]){ if(!(i.u&1))continue; try{const o=await read(t,i);const j=JSON.stringify(o);const b=Object.entries(o).some(([k,v])=>v.nan||v.inf||(v.zero>99&&k!=='sharp'));if(b)bad++;const id=i.l+(i.id??=Object.keys(last).length);if(b||(last[id]!==j)){last[id]=j;say(b?'BADTEX':'tex',tag+' '+id+' '+j)}}catch(x){say('readfail',i.l+' '+x)} } }
const shot=async name=>{const s=[];for(const [t,i] of live)s.push(i.l);say('shot',name+' hour '+hour()+' canvas '+await black()+' errors '+gpuErrors+' bad '+bad);await fetch('/shot?n='+encodeURIComponent(name+(round?'-r'+round:'')));await wait(6000)};
const demo=()=>self.curbsideDemo; const hour=()=>{try{return document.body.innerText.match(/\d+:\d\d [ap]m/i)?.[0]}catch{}};
const text=()=>{try{return (document.body.innerText||'').replace(/\s+/g,' ').slice(0,140)}catch{return''}};
const until=async(f,s)=>{const e=performance.now()+s*1000;while(performance.now()<e){try{if(f())return true}catch{}await wait(500)}return false};
const poke=(re,mk)=>{for(const [t,i] of live)if(re.test(i.l)){const ch=/^rgba/.test(i.f)?4:2;const a=new Uint16Array(i.s[0]*i.s[1]*ch).fill(mk);dev.queue.writeTexture({texture:t},a,{bytesPerRow:i.s[0]*ch*2},[i.s[0],i.s[1]])}};
const force=async()=>{
 if(dev){poke(/DFG_LUT/,0);await wait(1500);await shot('forced-lookup-zero');
  // put the lookup right again from nothing: only the map is wrong now
  poke(/DFG_LUT/,0x3800);await wait(1000);for(let i=0;i<30;i++){poke(/PMREM/,0x7e00);if(i===5)shot('forced-map-nan');await wait(250)} await wait(3000);for(let i=0;i<30;i++){poke(/PMREM/,0);if(i===5)shot('forced-map-zero');await wait(250)}await wait(2000)}
};
(async()=>{const mode=Q.get('spy')||'full';
 if(navigator.gpu)navigator.gpu.requestAdapter().then(a=>say('adapter',a?JSON.stringify([a.info?.vendor,a.info?.architecture,a.info?.description]):'none'),e=>say('adapter',e));
 const ok=await until(()=>demo()&&/Drive/.test(text())&&/[ap]m/.test(text()),+(Q.get('boot')||300));say('ready',ok+' '+text());
 if(!ok){await shot('notready');await fetch('/shot?n=END');return}
 if(mode==='force'){await look('start');if(Q.get('inplay')){const b=[...document.querySelectorAll('button')].find(x=>/^\W*Drive\W*$/.test(x.innerText.trim()));b&&b.click();await wait(9000)}await shot('as-it-is');await force();await fetch('/shot?n=END');return}
 if(mode==='reload'){for(let i=0;i<9;i++){await look('r'+round);await wait(700)}say('state','round '+round+' '+hour()+' canvas '+await black());const b=await black();if(bad||parseFloat(b.slice(5))>45||round===0)await shot('reload');if(round<(+Q.get('rounds')||9)){sessionStorage.setItem('round',round+1);location.reload()}else await fetch('/shot?n=END');return}
 for(let i=0;i<40;i++){await look('natural '+hour());if(i%8===0)say('state',hour()+' canvas '+await black());await wait(700)} await shot('natural');
 let h=15.5;for(let i=0;i<96;i++){h=(h+0.25)%24;try{demo().setTime(h)}catch(e){say('setTime',e.message);break}await wait(600);await look('sweep '+h);if(i%12===0)say('state','h '+h+' canvas '+await black())} demo().setTime(15.5);await wait(1500);await look('after');await shot('swept');
 const b=[...document.querySelectorAll('button')].find(x=>/^\W*Drive\W*$/.test(x.innerText.trim()));if(b){b.click();await wait(9000);await look('play');await shot('play')}
 await fetch('/shot?n=BACKGROUND');await wait(25000);await look('back');await shot('back');
 await force();
 say('end',text());await fetch('/shot?n=END')})();
})();
