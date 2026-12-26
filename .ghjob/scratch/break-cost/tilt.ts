// A crate with a slice taken off: does the rest lie on a side once it is still?
import { things } from '/home/runner/work/fresnel-engine/fresnel-engine/examples/features/fracture/things';
import { sliceModel, BrokenPieces, meshArrays } from '/home/runner/work/fresnel-engine/fresnel-engine/src/experimental/fracture/index';
import { allAtOnce } from '/home/runner/work/fresnel-engine/fresnel-engine/src/core/steps';
import * as THREE from 'three/webgpu';
const crate = things()[0], cat = things()[3];
const cuts: [string, number[], number][] = [['corner off',[1,1,1],1.25],['edge off',[1,1,0],0.75],['tilted top',[0.1,1,0.05],0.75],['middle, level',[0,1,0],0.45],['middle, upright',[1,0,0.1],0.05],['steep',[0.5,0.6,0.2],0.45],['thin slice',[1,0,0],-0.4],['corner off 2',[1,0.3,1],0.7]];
for (const [name, n, d] of cuts) {
  const l = Math.hypot(...n), nn = n.map(v=>v/l), m = allAtOnce(sliceModel(meshArrays(crate.geometry), nn as any, d/l*1));
  const res: string[] = [];
  for (let seed=1; seed<=6; seed++) {
    const p = new BrokenPieces({ objects: 8, pieces: 18, triangles: 3000, stay: 1e6, far: 1e6 });
    p.add(m, new THREE.Matrix4(), { impact: [0,0.6,0.45], push: 0.7, density: 500, seed });
    let i=0; for (; i<1200 && p.stats.awake; i++) p.update(1/60);
    const slot=(p as any).slots[0], big = 0, t=(p as any).places[big*2+1], c=(p as any).places[0], q=new THREE.Quaternion(t.x,t.y,t.z,t.w);
    // Which way its nearest flat side (an old side of the crate, or the cut) faces: 0 is flat on the floor.
    const down=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],nn,nn.map(v=>-v)].map(v=>THREE.MathUtils.radToDeg(new THREE.Vector3(...v as [number,number,number]).applyQuaternion(q).angleTo(new THREE.Vector3(0,-1,0))));
    // Lowest and next lowest points of the piece over the floor.
    const pos=p.mesh.geometry.attributes.position.array; let ys=new Set<number>(); for(let v=slot.first[0]*3; v<slot.first[1]*3; v+=3) ys.add(+(c.y+new THREE.Vector3(pos[v],pos[v+1],pos[v+2]).applyQuaternion(q).y).toFixed(3));
    res.push(Math.min(...down).toFixed(0)+'°'+(p.stats.awake?' awake':'')+' lowest '+[...ys].sort((a,b)=>a-b).slice(0,3).join('/'));
    p.dispose();
  }
  console.log(name.padEnd(16), m.pieces.length+' pieces, largest', (Math.max(...m.pieces.map(x=>x.volume))/0.729*100).toFixed(0)+'%', '| off flat by:', res.join(' | '));
}
