import * as T from 'three/webgpu';
import { PickIndex, pickIndex, pickMeshes } from '../tools/editor/picking';
const relief=(n:number)=>{const c=Math.round(Math.sqrt(n/2)),g=new T.PlaneGeometry(20,20,c,c).rotateX(-Math.PI/2),p=g.attributes.position as any;for(let i=0;i<p.count;i++)p.setY(i,.4*Math.sin(p.getX(i)*1.7)*Math.cos(p.getZ(i)));return g;};
const key=(h:any)=>h.object.id+'/'+h.faceIndex+'/'+h.distance;
function same(root:T.Object3D,index:PickIndex,n=60){let bad=0,hits=0;root.updateMatrixWorld(true);const c=new T.Box3().setFromObject(root).getCenter(new T.Vector3());for(let i=0;i<n;i++){const o=new T.Vector3(Math.sin(i*1.3)*15,9+Math.cos(i),Math.cos(i*2.1)*15).add(c),t=c.clone().add(new T.Vector3(Math.sin(i*7.1)*7,0,Math.cos(i*3.3)*7));const r=new T.Raycaster(o,t.sub(o).normalize());const a=r.intersectObjects([root],true).map(key).join(),b=pickMeshes(r,[root],index).map(key).join();if(a)hits++;if(a!==b)bad++;}return{bad,hits};}
const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
Object.assign(window,{
 async race(){const out:any={},index=pickIndex();const run=async(name:string,edit:(m:T.Mesh)=>void,delay:number)=>{const m=new T.Mesh(relief(200000),new T.MeshBasicMaterial({side:T.DoubleSide}));const root=new T.Group();root.add(m);index.get(m.geometry);await wait(delay);edit(m);const during=same(root,index,12);await index.ready();const after=same(root,index);await index.ready();const warm=same(root,index);out[name+' after '+delay+' ms']={during,after,warm,indexed:!!index.get(m.geometry)};m.geometry.dispose();};
  for(const d of [0,30,120]){
   await run('edited',m=>{const p=m.geometry.attributes.position as any;for(let i=0;i<p.count;i++)p.setY(i,p.getY(i)*-3+1);p.needsUpdate=true;m.geometry.computeBoundingSphere();},d);
   await run('position replaced',m=>{const g=relief(200000);g.scale(.5,2,.5);m.geometry.setAttribute('position',g.attributes.position);m.geometry.computeBoundingSphere();},d);
   await run('index cut',m=>{const i=m.geometry.index!;m.geometry.setIndex(new T.BufferAttribute((i.array as any).slice(30000,120000),1));},d);
   await run('geometry swapped',m=>{const old=m.geometry;m.geometry=relief(120000);old.dispose();},d);
   await run('disposed, same mesh kept',m=>m.geometry.dispose(),d);
   await run('moved, mirrored',m=>{m.scale.set(-2,.5,1);m.rotation.set(1,2,.4);m.position.set(4,3,1);},d);
   await run('morphing starts',m=>{m.geometry.morphAttributes.position=[relief(200000).scale(1,-2,1).attributes.position];m.updateMorphTargets();m.morphTargetInfluences![0]=.7;m.geometry.computeBoundingSphere();},d);
  }return out;},
 async blocked(ms:number){const m=new T.Mesh(relief(100000),new T.MeshBasicMaterial({side:T.DoubleSide})),m2=new T.Mesh(relief(60000),m.material);m2.position.y=2;const root=new T.Group();root.add(m,m2);const index=pickIndex(),cold=same(root,index);const settled=await Promise.race([index.ready().then(()=>true),wait(ms).then(()=>false)]);const after=same(root,index);return{cold,settled,after,indexed:!!index.get(m.geometry)};},
 make(n:number){const g=relief(n);g.computeBoundingSphere();(window as any).m=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}));return g.index!.count/3;},
 async index(){const t=performance.now();const g=(window as any).m.geometry;const i=pickIndex();i.get(g);await Promise.resolve();await Promise.resolve();const copy=performance.now()-t;await i.ready();const ready=performance.now()-t,u=performance.now();const s=same((window as any).m,i,3);const tree:any=i.get(g);return{copyMs:+copy.toFixed(1),readyMs:+ready.toFixed(0),s,treeMB:tree?+((tree._roots.reduce((n:number,b:any)=>n+b.byteLength,0)+tree._indirectBuffer.byteLength)/2**20).toFixed(1):0,liveMB:+((g.index.array.byteLength+Object.values(g.attributes).reduce((n:number,a:any)=>n+a.array.byteLength,0))/2**20).toFixed(1)};},
});
