import { strokePoint } from '../../tools/editor/streetStroke';
import type { MapFile,MapEdge } from '../curbside-city/workshop/mapFile';
import { applyStreet,centreLine,closest,gap,removeStreet,snapToStreet,type Point } from './curbsideMaker';

type Host={
 map:()=>MapFile;
 draw:()=>void;
 unit:()=>number;
 screen:(q:Point)=>{x:number;y:number};
 edit:(fn:(m:MapFile)=>void)=>boolean;
 say:(s:string)=>void;
};
export class StreetPlan{
 private points:Point[]=[];
 private profile?:MapEdge;
 private stroke?:{before:Point[];index:number;pointer:number};
 private side=1;
 constructor(private panel:HTMLElement,private host:Host){}
 get open(){return !this.panel.hidden}
 private get(id:string){return this.panel.querySelector<HTMLInputElement>('#'+id)!}
 private get radius(){return Math.max(1,Math.min(12,12/this.host.unit()))}
 close(){
  this.panel.hidden=true;this.stroke=undefined;
  this.points=[];this.profile=undefined;
 }
 show(id=''){
  this.panel.hidden=false;this.stroke=undefined;
  const h=this.host,m=h.map(),road=m.roads.edges.find(e=>e.id===id);
  this.profile=road?structuredClone(road):{id:'',style:'street',width:16,lanes:[1,1],a:'',b:''};
  const p=this.profile;
  this.points=road?centreLine(m,road):[];
  this.panel.innerHTML=`
  <div class="row"><button id="drawStreet">+ Road</button><button id="applyPlan" class="accent">Finish</button></div>
  <label>Road<select id="routes"></select></label>
  <div class="row"><button id="rewind">− Point</button><button id="dropRoad">Delete road</button></div>
  <label>Kind<select id="kind"></select></label>
  <label>Width · m<input id="breadth" type="number" min="3" max="100" step=".5"></label>
  <label>Lanes each way<select id="laneCount"></select></label>
  <label>Bridge · m<input id="level" type="number" min="0" max="12" step=".25"></label>
  <label>Barriers<select id="barriers"></select></label>
  <label>Highlight<select id="bank"></select></label>
  <p>Tap or trace a road. Drag a dot to bend it. End on a street to join it. Bridge height stays locked. Zero follows the ground.</p>`;
  const menu=(id:string,entries:string[][],value:string,fn:(s:string)=>void)=>{
   const select=this.panel.querySelector<HTMLSelectElement>('#'+id)!;
   for(const [key,label] of entries)select.add(new Option(label,key));
   select.value=value;
   select.onchange=()=>{fn(select.value);h.draw()};
  };
  menu('routes',[['','New road'],...m.roads.edges.map(e=>[e.id,e.id])],id,s=>this.show(s));
  menu('kind',[['lane','Lane'],['street','Street'],['boulevard','Avenue'],['highway','Highway'],['causeway','Causeway'],['gravel','Gravel'],['dirt','Dirt']],p.style,s=>p.style=s as MapEdge['style']);
  const lanes=['1','2','3','4'].map(n=>[n+','+n,n]);
  if(!p.lanes[0]||!p.lanes[1])lanes.push([p.lanes.join(','),'One way']);
  menu('laneCount',lanes,p.lanes.join(','),s=>p.lanes=s.split(',').map(Number) as [number,number]);
  menu('barriers',[['open','None'],['closed','Both ends'],['pedestrian','Pedestrian']],p.access??'open',s=>{if(s==='open')delete p.access;else p.access=s as MapEdge['access']});
  menu('bank',[['-1','Left'],['1','Right']],String(this.side),s=>this.side=Number(s));
  const width=this.get('breadth'),level=this.get('level');
  width.value=String(p.width);level.value=String(p.deck?.height??0);
  width.oninput=()=>{p.width=width.valueAsNumber;h.draw()};
  level.oninput=()=>{
   const height=level.valueAsNumber;
   if(height)p.deck={height,ramp:[7*height,7*height]};else delete p.deck;
   h.draw();
  };
  this.get('dropRoad').disabled=!road;
  this.get('dropRoad').onclick=()=>{if(h.edit(n=>removeStreet(n,p.id)))this.show()};
  this.get('rewind').onclick=()=>{this.points.splice(road?-2:-1,1);h.draw()};
  this.get('drawStreet').onclick=()=>this.show();
  this.get('applyPlan').onclick=()=>{
    if(!width.checkValidity()||!level.checkValidity()||!Number.isFinite(p.width)||!level.value)return h.say('Check the width and deck height.');
    let next='';
    if(h.edit(n=>{next=applyStreet(n,this.points,p,this.radius)}))this.show(next);
  };
  this.panel.parentElement!.scrollTop=0;
  h.say(road?'Drag a dot or tap a new bend · Finish saves':'Tap points or draw a road · Finish saves');
  h.draw();
 }
 down(pointer:number,q:Point){
  if(this.stroke){this.cancel();return}
  const index=this.points.findIndex(p=>gap(p,q)*this.host.unit()<=12);
  this.stroke={before:this.points.slice(),index,pointer};
  if(index<0){
   if(this.profile?.id){
    const {i}=closest(this.points,q);
    this.points.splice(i,0,q);this.stroke.index=i;
   }else strokePoint(this.points,q,'down');
  }
  this.host.draw();
 }
 move(pointer:number,q:Point,up=false){
  const s=this.stroke;
  if(!s||s.pointer!==pointer)return;
  if(s.index>=0)this.points[s.index]=q;
  else strokePoint(this.points,q,up?'up':'move');
  if(up){
   this.stroke=undefined;
   if(!this.profile?.id){
    const i=this.points.length-1;
    for(const k of [0,i]){
     const {x,z}=snapToStreet(this.host.map(),this.points[k],this.radius).point;
     this.points[k]={x,z};
    }
   }
  }
  this.host.draw();
 }
 cancel(){
  if(this.stroke)this.points=this.stroke.before;
  this.stroke=undefined;this.host.draw();
 }
 draw(ctx:CanvasRenderingContext2D){
  if(!this.open||!this.profile)return;
  const p=this.profile;
  const pts=this.points.map(this.host.screen);
  const half=Math.max(2,Math.min(100,p.width||3)*this.host.unit()/2);
  ctx.save();
  ctx.lineCap=ctx.lineJoin='round';
  const line=(v:typeof pts,color:string,w:number)=>{
   ctx.beginPath();for(const q of v)ctx.lineTo(q.x,q.y);
   ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();
  };
  line(pts,p.deck?'#ffbc52':'#d7e6ee',half*2+3);
  line(pts,p.access?'#a44742':'#32566c',half*2);
  for(let i=1;i<pts.length;i++){
   const a=pts[i-1],b=pts[i],r=Math.hypot(b.x-a.x,b.y-a.y)||1;
   const x=(b.x-a.x)/r,y=(b.y-a.y)/r;
   line([a,b].map(q=>({x:q.x-y*half*this.side,y:q.y+x*half*this.side})),'#62ffce',3);
   if(r<24)continue;
   ctx.save();ctx.translate((a.x+b.x)/2,(a.y+b.y)/2);ctx.rotate(Math.atan2(y,x));
   line([{x:-4,y:-4},{x:4,y:0},{x:-4,y:4}],'#ffda8c',2);ctx.restore();
  }
  pts.forEach((q,i)=>{
   ctx.beginPath();ctx.arc(q.x,q.y,6,0,Math.PI*2);ctx.fillStyle=i?'#84ffde':'#ffbd57';ctx.fill();ctx.strokeStyle='#112a33';ctx.lineWidth=2;ctx.stroke();
  });
  ctx.restore();
  this.get('rewind').disabled=pts.length<=(p.id?2:0);
 }
}
