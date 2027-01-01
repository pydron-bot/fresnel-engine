// Browser side of the contact sheets. Use the actual town designer geometry,
// renderer, standard daylight and storm, plus the project decal loader.
import * as T from 'three/webgpu';
import { districtSteps } from '../src/experimental/buildings/district';
import { buildStreetHouse } from '../src/experimental/buildings/street';
import { inSteps } from '../src/core/steps';
import { ground } from '../examples/studio/towns/view';
import { recipe } from '../examples/studio/towns/plan';
import { studio } from '../examples/studio/designerRenderer';
import { weather } from '../examples/studio/shell/weather';
import { starter } from '../examples/studio/decals/tool';
import { WorldMarks } from '../examples/studio/decals/display';

export async function street(phone) {
  const renderer = await studio();
  renderer.setPixelRatio(phone ? 1.25 : 1.75);
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  document.body.style.margin = '0';
  document.body.replaceChildren(renderer.domElement);
  const scene = new T.Scene();
  scene.background = new T.Color(0xb5dcf4);
  scene.fog = new T.Fog(0xcbe2e2, 94, 450);
  const sun = new T.DirectionalLight(0xffe3c2, 2.05);
  sun.position.set(28,42,24);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
  Object.assign(sun.shadow.camera,{ left:-64,right:64,top:64,bottom:-64,far:360 });
  sun.shadow.normalBias = 0.055;
  scene.add(sun, sun.target, new T.HemisphereLight(0xe3f1ff, 0xb9a085, 1.65));
  const camera = new T.PerspectiveCamera(45,innerWidth/innerHeight,.25,1600);
  const houses = [
    { x:0,z:0,kind:'row',turn:1,seed:8,sign:'BAY' },
    { x:-14,z:0,kind:'shop',turn:0,seed:3,sign:'RECORDS' },
    { x:14,z:0,kind:'shop',turn:0,seed:5,sign:'BAKERY' },
  ];
  const block = await inSteps(districtSteps(houses.map(h => ({ x:h.x,z:h.z,y:.055,turn:h.turn*Math.PI/2,
    building:buildStreetHouse(recipe(h)) })),13,{atlasSide:768,prioritizeFronts:true}),async()=>{});
  const road = ground({top:-50,bottom:50,half:70,houses,
    roads:[{a:[-60,15],b:[60,15],width:12}]},{piers:[],props:[]});
  block.mesh.castShadow = block.mesh.receiveShadow = true;
  scene.add(road,block.mesh);
  camera.position.set(0,3,12);
  block.update(camera,0);
  scene.updateMatrixWorld(true);
  const file = await starter();
  const errors = [];
  let loaded = 0;
  const marks = new WorldMarks(()=>loaded++,msg=>errors.push(msg));
  const ray = new T.Raycaster();
  let shower;
  return async (wall,rain,distance) => {
    if (shower) shower.dispose();
    shower = rain ? weather(scene,{tiles:[],storm:true}) : null;
    const root = wall ? block.mesh : road;
    const normal = wall ? [0,0,1] : [0,1,0];
    const decals = Array.from({length:12},(_,i)=>{
      const index = wall ? (i < 6 ? i : i+12) : i+6;
      const kind = file.atlas.entries[index].id;
      const x = ((i%6)-2.5)*1.48;
      const row = Math.floor(i/6);
      ray.set(wall ? new T.Vector3(x,3.02-row*1.54,10) : new T.Vector3(x,4,10.82+row*1.54),
        new T.Vector3(...normal).negate());
      const hit = ray.intersectObject(root)[0];
      if (!hit) throw Error('No hit for '+kind);
      return {id:kind,kind,normal,position:hit.point.toArray(),size:[1.47,1.47,.14],seed:7};
    });
    const center = new T.Vector3();
    for (const d of decals) center.add(new T.Vector3(...d.position));
    center.multiplyScalar(1/12);
    camera.position.copy(center).addScaledVector(wall ? new T.Vector3(0,0,1) : new T.Vector3(0,.87,.493).normalize(), distance);
    camera.lookAt(center);
    shower?.update(camera,1.2);
    marks.show(scene,root,{...file,decals},rain);
    await Promise.resolve();
    if (errors.length || marks.visibleCount !== 12) throw Error(JSON.stringify([errors,marks.visibleCount]));
    for (let i=0;loaded<4 && i<300;i++) await new Promise(resolve=>setTimeout(resolve,25));
    if (loaded<4) throw Error('Missing texture');
    renderer.render(scene,camera);
    await new Promise(requestAnimationFrame);
    renderer.render(scene,camera);
    return {backend:renderer.backend.isWebGPUBackend ? 'WebGPU':'WebGL 2',count:marks.visibleCount,
      calls:renderer.info.render.drawCalls, triangles:renderer.info.render.triangles,center:center.toArray(),
      pixels:[renderer.domElement.width,renderer.domElement.height]};
  };
}
