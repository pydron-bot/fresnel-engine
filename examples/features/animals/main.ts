import { measuring, meter } from '../compare/measure';
/**
 * Job 180 live showcase (`feat/animals`):
 * One seamless continuous SDF quadruped skin driven by `AnimalParams`,
 * Alexander Froude gait selection, world-locked uneven-ground foot placement (`<= 2 cm` slide),
 * `FurCoat` fur/markings, 7 species (`deer`, `shepherd`, `retriever`, `small_dog`, `horse`, `cow`, `cat`),
 * AND the Job 180 trial of 3 deer at the edge of the night-drive road (one looking up into the headlights).
 *
 * URL params:
 *   ?mode=single|lineup|roadside
 *   ?species=deer|shepherd|retriever|small_dog|horse|cow|cat
 *   ?morph=0..1 (blends deer <-> shepherd when ?species omitted)
 *   ?view=clay|silhouette|coat
 *   ?angle=side|threequarter|front|rear|driver
 *   ?gait=auto|stand|walk|trot|run   ?speed=...   ?phase=0..1   ?tier=high|phone   ?still=1
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ANIMAL_SPECIES,
  DEER_PARAMS,
  SHEPHERD_PARAMS,
  blendAnimals,
  selectAnimalGait,
  type AnimalGait,
  type AnimalParams,
  type AnimalSpeciesId,
} from '../../../src/experimental/animals';
import type { QualityTier } from '../../../src/core/quality';
import { AnimalRig, type AnimalViewMode } from './animalRig';
import { watchGraphics } from '../graphicsStopped';

const q = new URLSearchParams(location.search);
const mode = (q.get('mode') ?? 'single') as 'single' | 'lineup' | 'roadside';
const view = (q.get('view') ?? 'clay') as AnimalViewMode;
const tier = (q.get('tier') === 'phone' ? 'phone' : 'high') as QualityTier;
const angle = q.get('angle') ?? (view === 'silhouette' ? 'side' : mode === 'roadside' ? 'driver' : 'threequarter');
const speciesParam = q.get('species') as AnimalSpeciesId | null;
let morph = Number(q.get('morph') ?? 0);
const forcedGaitParam = q.get('gait') as AnimalGait | 'auto' | null;
let forcedGait: AnimalGait | undefined = forcedGaitParam && forcedGaitParam !== 'auto' ? forcedGaitParam : undefined;
const freezePhase = q.has('phase') ? Number(q.get('phase')) : null;
const flat = q.get('flat') === '1' || mode === 'lineup' || mode === 'roadside';

const groundAt = (x: number, z: number): number => {
  if (mode === 'roadside') {
    // 2-lane asphalt road x in [-3.6, +3.6] flat at y = 0; gentle grassy verge slope outside x = 4.8.
    const ax = Math.abs(x);
    if (ax <= 4.4) return 0;
    return Math.min(0.45, (ax - 4.4) * 0.08) + Math.sin(z * 0.35) * 0.03;
  }
  if (flat) return 0;
  return Math.sin(x * 0.42) * 0.12 + Math.cos(z * 0.52) * 0.16 + Math.sin((x + z) * 0.85) * 0.04;
};

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: q.get('backend') === 'webgl' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, tier === 'phone' ? 2 : 1.5));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = mode === 'roadside' ? 1.18 : 1.08;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
await renderer.init();
watchGraphics(renderer);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(view === 'silhouette' ? 24 : mode === 'roadside' ? 42 : 36, innerWidth / innerHeight, 0.05, 160);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const activeRigs: AnimalRig[] = [];

function clearRigs(): void {
  for (const r of activeRigs) r.dispose();
  activeRigs.length = 0;
}

function makeRoadsideEnv(): void {
  scene.background = new THREE.Color(0x04070e);
  scene.fog = new THREE.FogExp2(0x050912, 0.018);

  // Crisp cool moonlight + deep night woodland ambient (keeps dark sky & pine silhouettes rich!)
  const moon = new THREE.DirectionalLight(0x7ca2dc, 0.58);
  moon.position.set(-14, 18, -10);
  const hemi = new THREE.HemisphereLight(0x1e3052, 0x0c100c, 0.52);
  scene.add(moon, hemi);

  // Subtle starfield dome points in dark night sky
  const starPts: number[] = [];
  for (let i = 0; i < 280; i++) {
    const th = (i * 2.39996) % (Math.PI * 2);
    const phi = 0.08 + ((i * 0.61803) % 0.72) * 1.15;
    const r = 95;
    starPts.push(Math.cos(th) * Math.cos(phi) * r, Math.sin(phi) * r + 8, Math.sin(th) * Math.cos(phi) * r);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPts, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 0.42, sizeAttenuation: true })));

  // Car headlight dual beams approaching from -Z toward the deer on the right verge (+X)!
  const carX = -1.65;
  const carZ = -13.5;
  const hlTarget = new THREE.Object3D();
  hlTarget.position.set(3.0, 0.72, 0.6);
  scene.add(hlTarget);

  for (const offX of [-0.72, 0.72]) {
    const spot = new THREE.SpotLight(0xffebd0, 225, 65, 0.44, 0.65, 1.50);
    spot.position.set(carX + offX, 0.76, carZ);
    spot.target = hlTarget;
    spot.castShadow = offX > 0;
    if (spot.castShadow) {
      spot.shadow.mapSize.set(tier === 'phone' ? 512 : 1024, tier === 'phone' ? 512 : 1024);
      spot.shadow.bias = -0.0005;
    }
    scene.add(spot);
  }
  // Subtle warm headlight bounce off wet asphalt onto deer bellies & white throat flags
  const bounce = new THREE.PointLight(0xe5cfa6, 4.2, 16, 1.5);
  bounce.position.set(1.9, 0.45, -1.6);
  scene.add(bounce);

  // 2-lane dark asphalt road with yellow double centerline & white edge lines
  const texCanvas = document.createElement('canvas');
  texCanvas.width = 512;
  texCanvas.height = 512;
  const ctx = texCanvas.getContext('2d')!;
  ctx.fillStyle = '#1e2024';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6500; i++) {
    const v = 24 + Math.floor(Math.random() * 20);
    ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
    ctx.fillRect((Math.random() * 512) | 0, (Math.random() * 512) | 0, 2, 2);
  }
  ctx.fillStyle = '#d4a62f';
  ctx.fillRect(247, 0, 6, 512);
  ctx.fillRect(259, 0, 6, 512);
  ctx.fillStyle = '#d8dce0';
  ctx.fillRect(24, 0, 8, 512);
  ctx.fillRect(480, 0, 8, 512);
  const roadTex = new THREE.CanvasTexture(texCanvas);
  roadTex.colorSpace = THREE.SRGBColorSpace;
  roadTex.wrapS = THREE.ClampToEdgeWrapping;
  roadTex.wrapT = THREE.RepeatWrapping;
  roadTex.repeat.set(1, 16);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(7.6, 120).rotateX(-Math.PI / 2),
    new THREE.MeshStandardNodeMaterial({ map: roadTex, roughness: 0.62, metalness: 0.08 }),
  );
  road.receiveShadow = true;
  road.position.set(0, 0.005, 16);
  scene.add(road);

  // Gravel shoulders + dark grass verge
  const gravelMat = new THREE.MeshStandardNodeMaterial({ color: 0x35312c, roughness: 0.96 });
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 120).rotateX(-Math.PI / 2), gravelMat);
    sh.position.set(s * 4.9, 0.0, 16);
    sh.receiveShadow = true;
    scene.add(sh);
  }
  const vergeGeo = new THREE.PlaneGeometry(80, 120, 48, 32).rotateX(-Math.PI / 2);
  const vp = vergeGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < vp.count; i++) vp.setY(i, groundAt(vp.getX(i), vp.getZ(i) + 16) - 0.02);
  vergeGeo.computeVertexNormals();
  const verge = new THREE.Mesh(vergeGeo, new THREE.MeshStandardNodeMaterial({ color: 0x162112, roughness: 0.98 }));
  verge.position.set(0, 0, 16);
  verge.receiveShadow = true;
  scene.add(verge);

  // Multi-tiered dark forest pines lining both verges (richer silhouette than single cones!)
  const trunkGeo = new THREE.CylinderGeometry(0.10, 0.22, 8.0, 7);
  const coneGeo = new THREE.ConeGeometry(1.35, 2.3, 9);
  const trunkMat = new THREE.MeshStandardNodeMaterial({ color: 0x1e1712, roughness: 0.96 });
  const pineMat = new THREE.MeshStandardNodeMaterial({ color: 0x0d1b10, roughness: 0.94 });
  const trees: Array<[number, number, number]> = [];
  for (let z = -10; z <= 42; z += 3.2) {
    trees.push([6.6 + (Math.sin(z * 1.7) * 0.5 + 0.5) * 4.5, z, 0.85 + (Math.cos(z * 2.3) * 0.5 + 0.5) * 0.48]);
    trees.push([-6.8 - (Math.cos(z * 1.3) * 0.5 + 0.5) * 4.5, z + 1.1, 0.88 + (Math.sin(z * 1.9) * 0.5 + 0.5) * 0.42]);
  }
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const tiers = [0, 1, 2, 3].map(() => new THREE.InstancedMesh(coneGeo, pineMat, trees.length));
  const dummy = new THREE.Object3D();
  trees.forEach(([tx, tz, sc], i) => {
    const gy = groundAt(tx, tz);
    dummy.position.set(tx, gy + 3.6 * sc, tz);
    dummy.scale.setScalar(sc);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    tiers.forEach((im, t) => {
      const rSc = sc * (1.15 - t * 0.22);
      dummy.position.set(tx, gy + (2.3 + t * 1.45) * sc, tz);
      dummy.scale.set(rSc, sc * (0.95 - t * 0.08), rSc);
      dummy.rotation.set(0, i * 1.3 + t * 0.7, 0);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
  });
  scene.add(trunks, ...tiers);

  // Subtle low-profile grass tufts along right verge (natural soft olive tones, not spikes!)
  const bladeGeo = new THREE.PlaneGeometry(0.11, 0.24, 1, 2);
  bladeGeo.translate(0, 0.12, 0);
  const bPos = bladeGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const y = bPos.getY(i);
    if (y > 0.18) { bPos.setX(i, bPos.getX(i) * 0.12); bPos.setZ(i, 0.08); }
    else if (y > 0.08) { bPos.setX(i, bPos.getX(i) * 0.75); bPos.setZ(i, 0.02); }
  }
  bladeGeo.computeVertexNormals();
  const grassMat = new THREE.MeshStandardNodeMaterial({ color: 0x28301a, roughness: 0.96, side: THREE.DoubleSide });
  const grassCount = 340;
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, grassCount);
  for (let i = 0; i < grassCount; i++) {
    const gx = 3.9 + ((i * 1.618) % 1) * 5.2;
    const gz = -6 + ((i * 0.7548) % 1) * 20;
    const gy = groundAt(gx, gz);
    dummy.position.set(gx, gy - 0.02, gz);
    dummy.rotation.set(0.28 + Math.sin(i * 3.1) * 0.22, i * 2.4, Math.cos(i * 2.7) * 0.25);
    dummy.scale.set(0.9 + (i % 3) * 0.25, 0.55 + (i % 5) * 0.16, 1);
    dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
  }
  scene.add(grass);
}

function makeStudioEnv(): void {
  const isSil = view === 'silhouette';
  scene.background = new THREE.Color(isSil ? 0xf4f2ec : 0xdde2e9);

  const hemi = new THREE.HemisphereLight(0xf2f5fa, 0x6b6154, 1.35);
  const key = new THREE.DirectionalLight(0xfff1dc, 2.8);
  key.position.set(5, 8, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(tier === 'phone' ? 512 : 1024, tier === 'phone' ? 512 : 1024);
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
  const rim = new THREE.DirectionalLight(0xbdd4f2, 1.15);
  rim.position.set(-5, 3.5, -5);
  scene.add(hemi, key, rim);

  if (!isSil) {
    const gGeo = new THREE.PlaneGeometry(40, 40, 80, 80).rotateX(-Math.PI / 2);
    const pos = gGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, groundAt(pos.getX(i), pos.getZ(i)));
    gGeo.computeVertexNormals();
    const gMesh = new THREE.Mesh(gGeo, new THREE.MeshStandardNodeMaterial({ color: 0xbcb6a6, roughness: 0.94 }));
    gMesh.receiveShadow = true;
    scene.add(gMesh);

    const gridLines: THREE.Vector3[] = [];
    for (let i = -8; i <= 8; i++) {
      for (let s = -80; s < 80; s++) {
        const a = s * 0.1, b = (s + 1) * 0.1;
        gridLines.push(new THREE.Vector3(i, groundAt(i, a) + 0.005, a), new THREE.Vector3(i, groundAt(i, b) + 0.005, b));
        gridLines.push(new THREE.Vector3(a, groundAt(a, i) + 0.005, i), new THREE.Vector3(b, groundAt(b, i) + 0.005, i));
      }
    }
    scene.add(new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(gridLines),
      new THREE.LineBasicMaterial({ color: 0x8d8676, transparent: true, opacity: 0.35 }),
    ));
  }
}

function resolveSingleParams(): AnimalParams {
  if (speciesParam && ANIMAL_SPECIES[speciesParam]) return ANIMAL_SPECIES[speciesParam];
  return blendAnimals(DEER_PARAMS, SHEPHERD_PARAMS, morph);
}

function populateAnimals(): void {
  clearRigs();

  if (mode === 'lineup') {
    const order: AnimalSpeciesId[] = ['cat', 'small_dog', 'retriever', 'shepherd', 'deer', 'cow', 'horse'];
    const zPos = [-4.65, -3.65, -2.35, -0.70, 1.30, 3.95, 6.85];
    order.forEach((sp, i) => {
      const rig = new AnimalRig(ANIMAL_SPECIES[sp], {
        view,
        tier: tier === 'phone' ? 'phone' : 'medium',
        detail: view === 'coat' ? 'low' : 'full',
        furLimits: view === 'coat'
          ? (tier === 'phone'
            ? { strands: 1800, segments: 3, shells: 6, shadow: 0, drops: 0 }
            : { strands: 8500, segments: 4, shells: 10, shadow: 0, drops: 0 })
          : undefined,
        groundAt,
      });
      rig.walker.x = 0;
      rig.walker.z = zPos[i];
      rig.walker.yaw = 0; // head points right (+Z) when seen from +X!
      rig.poseAt(0, 'stand', 0, camera, renderer);
      scene.add(rig.group);
      activeRigs.push(rig);
    });
    return;
  }

  if (mode === 'roadside') {
    const doeParams: AnimalParams = { ...DEER_PARAMS, name: 'doe', antlerScale: 0, shoulderHeight: 0.90, trunkLength: 0.90, neckLength: 0.39 };
    const youngBuck: AnimalParams = { ...DEER_PARAMS, name: 'young_buck', antlerScale: 0.42, shoulderHeight: 0.84, trunkLength: 0.84, neckLength: 0.36 };
    const herd: Array<{ p: AnimalParams; x: number; z: number; yaw: number; look: { x: number; y: number; z: number } | null; shine: number }> = [
      // Lead stag paused right at the white fogline / gravel shoulder in 3/4 profile, looking UP into the headlights!
      { p: DEER_PARAMS, x: 3.10, z: 0.2, yaw: -1.42, look: { x: -1.45, y: 2.15, z: -10.0 }, shine: 1.55 },
      // Doe beside the shoulder in verge grass, looking toward the car
      { p: doeParams, x: 4.95, z: 2.2, yaw: -2.18, look: { x: -1.45, y: 1.35, z: -11.5 }, shine: 0.95 },
      // Young buck slightly farther up verge, paused facing the road
      { p: youngBuck, x: 4.45, z: -2.5, yaw: -1.72, look: { x: -1.45, y: 1.25, z: -11.5 }, shine: 0.90 },
    ];
    herd.forEach((h) => {
      const rig = new AnimalRig(h.p, {
        view: view === 'silhouette' ? 'silhouette' : 'coat',
        tier,
        detail: tier === 'phone' ? 'low' : 'full',
        furLimits: tier === 'phone'
          ? { strands: 2800, segments: 4, shells: 7, shadow: 0, drops: 0 }
          : { strands: 18000, segments: 5, shells: 10, shadow: 0, drops: 0 },
        groundAt,
        eyeshine: h.shine,
      });
      rig.walker.x = h.x;
      rig.walker.z = h.z;
      rig.walker.yaw = h.yaw;
      rig.poseAt(0, 'stand', 0, camera, renderer);
      if (h.look) {
        rig.walker.lookAt(h.look);
        rig.poseAt(0, 'stand', 0, camera, renderer);
      }
      scene.add(rig.group);
      activeRigs.push(rig);
    });
    return;
  }

  // Single hero species — use 10 base shells under strands even on High so big animals (horse/cow/deer) have zero bare-skin speckles!
  const sp = resolveSingleParams();
  const rig = new AnimalRig(sp, {
    view,
    tier,
    detail: tier === 'phone' ? 'low' : 'full',
    furLimits: view === 'coat' && tier !== 'phone'
      ? { strands: 44000, segments: 5, under: 32000, shells: 10, shadow: 6000, drops: 0 }
      : undefined,
    groundAt,
  });
  const spd = Number(q.get('speed') ?? (forcedGait === 'run' ? 4.4 : forcedGait === 'trot' ? 2.4 : 0));
  const gait = forcedGait ?? (spd < 0.08 ? 'stand' : selectAnimalGait(spd, sp));
  rig.poseAt(freezePhase ?? 0, gait, spd, camera, renderer);
  scene.add(rig.group);
  activeRigs.push(rig);
}

function positionCamera(): void {
  if (mode === 'lineup') {
    // Frame deer, cow and full horse (head to tail) filling over a third of the picture height.
    camera.fov = 30;
    camera.updateProjectionMatrix();
    camera.position.set(10.0, 1.35, 4.65);
    controls.target.set(0, 0.90, 4.65);
    controls.update();
    return;
  }
  if (mode === 'roadside') {
    if (angle === 'side') {
      camera.fov = 40;
      camera.updateProjectionMatrix();
      camera.position.set(-2.2, 1.45, 0.6);
      controls.target.set(3.8, 0.90, 0.2);
    } else if (angle === 'closeup') {
      camera.fov = 36;
      camera.updateProjectionMatrix();
      camera.position.set(1.15, 1.25, -2.55);
      controls.target.set(3.2, 1.10, 0.35);
    } else {
      // Approaching driver's eye view through the windshield!
      camera.fov = 42;
      camera.updateProjectionMatrix();
      camera.position.set(-1.35, 1.32, -8.8);
      controls.target.set(3.0, 0.86, 0.5);
    }
    controls.update();
    return;
  }

  const rig = activeRigs[0];
  const h = rig.params.shoulderHeight;
  const zMid = 0.05 * h;
  const cy = rig.walker.groundAt(0, 0) + h * (view === 'silhouette' ? 0.68 : 0.62);
  if (angle === 'side') {
    camera.fov = 26;
    camera.updateProjectionMatrix();
    camera.position.set(h * 4.4 + 0.5, cy, zMid);
    controls.target.set(0, cy, zMid);
  } else if (angle === 'headfront') {
    const hb = rig.walker.boneWorldPos[5] ?? { x: 0, y: cy + h * 0.34, z: h * 0.78 };
    camera.fov = 26;
    camera.updateProjectionMatrix();
    camera.position.set(hb.x, hb.y + 0.02, hb.z + 0.78);
    controls.target.set(hb.x, hb.y - 0.02, hb.z + 0.06);
  } else if (angle === 'head34') {
    const hb = rig.walker.boneWorldPos[5] ?? { x: 0, y: cy + h * 0.34, z: h * 0.78 };
    camera.fov = 26;
    camera.updateProjectionMatrix();
    camera.position.set(hb.x + 0.46, hb.y + 0.04, hb.z + 0.62);
    controls.target.set(hb.x, hb.y - 0.02, hb.z + 0.08);
  } else if (angle === 'headside') {
    const hb = rig.walker.boneWorldPos[5] ?? { x: 0, y: cy + h * 0.34, z: h * 0.78 };
    camera.fov = 26;
    camera.updateProjectionMatrix();
    camera.position.set(hb.x + 0.78, hb.y + 0.02, hb.z + 0.12);
    controls.target.set(hb.x, hb.y - 0.02, hb.z + 0.10);
  } else if (angle === 'front') {
    camera.fov = 34;
    camera.updateProjectionMatrix();
    camera.position.set(0.08 * h, cy + 0.08 * h, h * 3.1 + 0.45);
    controls.target.set(0, cy, 0);
  } else if (angle === 'rear') {
    camera.fov = 34;
    camera.updateProjectionMatrix();
    camera.position.set(-0.25 * h, cy + 0.14 * h, -h * 3.1 - 0.45);
    controls.target.set(0, cy, 0);
  } else {
    camera.fov = 34;
    camera.updateProjectionMatrix();
    camera.position.set(h * 2.5 + 0.5, cy + h * 0.42, h * 2.1 + 0.35);
    controls.target.set(0, cy, 0.08 * h);
  }
  controls.update();
}

if (mode === 'roadside') makeRoadsideEnv();
else makeStudioEnv();
populateAnimals();
positionCamera();

// Use a small sample of the posed body and its extras (the antlers can be
// higher than the body itself). Leave the intentional detail angles alone.
function fitAnimal() {
  camera.clearViewOffset();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (measuring || q.has('still') || mode !== 'single' || angle.startsWith('head')) return;
  const rig = activeRigs[0];
  const body = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const mesh of [rig.bodyMesh, ...rig.extras]) {
    const count = mesh.geometry.attributes.position.count;
    const step = Math.max(1, Math.floor(count / 480));
    for (let i = 0; i < count; i += step) body.expandByPoint(mesh.getVertexPosition(i, v));
  }
  if (body.isEmpty()) return;
  const header = document.getElementById('ui')!.getBoundingClientRect();
  const portrait = innerWidth < 760 && innerHeight > innerWidth;
  const left = portrait ? 0 : Math.min(innerWidth * 0.43, header.right + 10);
  const top = portrait ? header.bottom + 10 : 0;
  const bottom = portrait ? 66 : 0;
  const freeWidth = Math.max(innerWidth * 0.45, innerWidth - left);
  const freeHeight = Math.max(innerHeight * 0.35, innerHeight - top - bottom);
  const forward = camera.position.clone().sub(controls.target).normalize();
  const size = body.getSize(v);
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const reach = Math.hypot(size.x, size.z);
  const fit = Math.max(reach / freeWidth, (size.y + Math.abs(forward.y) * reach) / freeHeight);
  const distance = (fit * innerHeight * 0.58) / half + reach * 0.28;
  body.getCenter(controls.target);
  camera.position.copy(controls.target).addScaledVector(forward, distance);
  camera.setViewOffset(innerWidth, innerHeight, -left / 2, (bottom - top) / 2, innerWidth, innerHeight);
  controls.update();
}
window.addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  fitAnimal();
  renderer.render(scene, camera);
});

// Hide HUD when capturing clean plates (`?still=1`)
if (q.has('still')) {
  const ui = document.getElementById('ui');
  if (ui) ui.style.display = 'none';
}

// Wire minimal interactive UI
const spSelect = document.getElementById('species') as HTMLSelectElement | null;
if (spSelect) {
  if (speciesParam) spSelect.value = speciesParam;
  spSelect.addEventListener('change', () => {
    const next = new URLSearchParams(location.search);
    next.set('species', spSelect.value);
    next.set('mode', 'single');
    location.search = next.toString();
  });
}
document.querySelectorAll<HTMLButtonElement>('#ui button[data-view]').forEach((b) => {
  if (b.dataset.view === view) b.classList.add('active');
  else b.classList.remove('active');
  b.addEventListener('click', () => {
    const next = new URLSearchParams(location.search);
    next.set('view', b.dataset.view!);
    location.search = next.toString();
  });
});

function updateHud(): void {
  const el = document.getElementById('stats');
  if (!el) return;
  const info = renderer.info.render;
  el.textContent = `${mode} · ${view} · ${tier} · ${activeRigs.length} ${activeRigs.length === 1 ? 'animal' : 'animals'} · ${info.calls} draws · ${info.triangles.toLocaleString()} tris`;
}

fitAnimal();
await renderer.compileAsync(scene, camera);
// Warm one extra frame so fur bone lag & shadow map stabilize cleanly!
for (const rig of activeRigs) rig.fur?.update(0.016, camera, renderer);
renderer.render(scene, camera);
updateHud();

let last = measuring ? 0 : performance.now();
const still = q.has('still');
const baseSpeed = Number(q.get('speed') ?? 0);

function loop(now: number): void {
  if (!measuring) requestAnimationFrame(loop);
  if (still) return;
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  for (const rig of activeRigs) {
    if (mode === 'single' && freezePhase === null && baseSpeed > 0.05) {
      const pose = rig.walker.step(dt, baseSpeed, forcedGait, true);
      rig.syncPose(pose, dt, camera, renderer);
    } else if (rig.fur) {
      rig.fur.update(dt, camera, renderer);
    }
  }
  controls.update();
  renderer.render(scene, camera);
}
if (measuring) meter({ renderer })!(loop);
else requestAnimationFrame(loop);

(globalThis as { __animals?: unknown }).__animals = {
  stats: () => ({
    mode,
    view,
    tier,
    angle,
    animals: activeRigs.map((r) => ({ name: r.params.name, verts: r.vertexCount, tris: r.triangleCount, furTris: r.fur?.triangles ?? 0 })),
    draws: renderer.info.render.calls,
    tris: renderer.info.render.triangles,
  }),
  renderOnce: () => renderer.render(scene, camera),
  setCamera: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
    camera.position.set(px, py, pz);
    controls.target.set(tx, ty, tz);
    controls.update();
    for (const r of activeRigs) r.fur?.update(0.016, camera, renderer);
    renderer.render(scene, camera);
  },
};
