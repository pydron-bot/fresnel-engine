import * as T from 'three/webgpu';
import {AnimalRig} from '../features/animals/animalRig';
import {DOG_PARAMS,ANIMAL_BONE,buildAnimalRestSkeleton,type AnimalParams} from '../../src/experimental/animals';
import type {Detail, Model} from './forms';

// The two shoulders are about 270 sheet pixels from the rump sockets.
// The front view gives the spacing at the paws and the width of the bib.
const sable:AnimalParams={
 ...DOG_PARAMS,
 shoulderHeight:.62,trunkLength:.604,chestDepth:.34,chestWidth:.14,waistDepth:.224,waistWidth:.104,
 frontHalfSpan:.081,hindHalfSpan:.089,rumpLift:-.014,bellyTuck:.041,
 neckLength:.231,neckPitchRad:.86,neckBaseR:.131,neckTipR:.094,
 headHeight:.142,headWidth:.087,headLength:.216,snoutLength:.114,
 earWidth:.076,earLength:.137,earPitchRad:.1,earSplayRad:.22,
 tailLength:.494,tailPitchRad:-1.34,tailCurve:.18,tailFluff:1.22,tailWidth:.054,
 limbRadius:.037,footWidth:.074,footLength:.106,
};
const smooth=T.MathUtils.smoothstep;
export function dog(detail:Detail,current:boolean,camera:T.Camera,renderer:T.WebGPURenderer):Model{
 const high=detail==='Near',far=detail==='Far';
 const params=current?DOG_PARAMS:sable;
 const rig=new AnimalRig(params,{
   view:'coat',tier:high?'high':'phone',detail:high?'full':'low',
   furLimits:current&&high?{strands:44000,segments:5,under:32000,shells:10,shadow:6000,drops:0}
   :{strands:high?16900:far?0:detail==='Middle'?1200:4600,segments:high?3:2,under:high?3600:0,shells:0,shadow:0,drops:0},
   coat:current?undefined:{main:0xc68548,light:0xf1c992,dark:0x241d1d,base:0xb78253,glow:.35,shine:.38,width:high?.00057:.00069},
   comb:current?undefined:(x,y,z,g)=>{
    const a=Math.abs(x);
    const shoulder=smooth(z,.13,.31)*(1-smooth(z,.35,.5))*smooth(y,.31,.45);
    const saddle=smooth(z,-.316,-.165)*(1-smooth(z,.128,.275))*smooth(y,.315,.456);
    const mask=smooth(z,.54,.637)*(1-smooth(y,.73,.819));
    const brow=(1-smooth(Math.abs(a-.055),.005,.027))*(1-smooth(Math.abs(y-.752),.006,.028))*smooth(z,.50,.57);
    const collar=shoulder*smooth(y,.426,.57)*(1-smooth(y,.598,.678));
    g.dark=Math.min(1,Math.max(g.dark*.72,saddle,mask,.62*collar))*(1-brow);
    g.light=Math.max(g.light,brow*.94,shoulder*.4*(1-collar));
    g.length*=(.65+.26*shoulder)*(1-.91*smooth(z,.474,.592));
    g.dark=Math.max(g.dark,.83*smooth(y,.718,.798));
    g.light*=.64;
   }
 });
 if(!current){
  // The stock eyeballs may lie under the skull in the low mesh. Intersect
  // the actual rest surface and pin the pads and pupils to the head bone.
  const sk=buildAnimalRestSkeleton(params);
  const test=new T.Mesh(rig.bodyMesh.geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));
  const parts=new T.Group();
  for(const mesh of rig.extras)if(mesh.name.endsWith(':eyes')||mesh.name.endsWith(':nose'))mesh.visible=false;
  for(const sign of [-1,1,0]){
    const eye=sign!==0;
    const target=new T.Vector3().copy(eye?(sign>0?sk.eyeLeft:sk.eyeRight):sk.noseTip);
    const outward=new T.Vector3(.56*sign,.02,1).normalize();
    const ray=new T.Raycaster(target.clone().addScaledVector(outward,.19),outward.clone().negate());
    const at=ray.intersectObject(test,false)[0]?.point??target;
    function pad(radius:number,depth:number,x:number,y:number,offset:number,colour:number){
      const g=new T.SphereGeometry(1,high?14:8,high?9:5);
      g.scale(radius,radius*.78,depth);
      g.rotateY(.52*sign);
      const center=at.clone().addScaledVector(outward,offset);
      g.translate(center.x+x,center.y+y,center.z);
      const count=g.attributes.position.count;
      const ids=new Uint16Array(count*4),weights=new Float32Array(count*4);
      for(let i=0;i<count;i++){ids[i*4]=ANIMAL_BONE.HEAD;weights[i*4]=1}
      g.setAttribute('skinIndex',new T.Uint16BufferAttribute(ids,4));
      g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
      const m=new T.SkinnedMesh(g,new T.MeshStandardMaterial({color:colour,roughness:.25}));
      m.bindMode=T.DetachedBindMode;m.bind(rig.skeleton,new T.Matrix4());m.frustumCulled=false;
      parts.add(m);
    }
    if(eye){
      pad(.019,.011,0,0,.002,0x160f0b);
      pad(.012,.007,0,0,.008,0x9f571b);
      pad(.007,.004,0,0,.013,0x100f0d);
      if(!far)pad(.0025,.0015,-.002,.0035,.017,0xfdf3d4);
    }else{
      pad(.036,.019,0,.006,.004,0x1b1716);
      if(!far)for(const s of [-1,1])pad(.007,.004,s*.014,.007,.02,0x080707);
    }
  }
  test.material.dispose();
  rig.group.add(parts);
 }
 if(rig.fur)rig.fur.detail={strands:far?0:1,shells:0,skin:far?1:0};
 return {root:rig.group,update(t){
   rig.poseAt(t%1,t===0?'stand':'walk',t===0?0:.93,camera,renderer);
 },dispose:()=>rig.dispose()};
}
