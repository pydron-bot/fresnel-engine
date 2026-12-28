/**
 * Job 173 live showcase (`feat/animals`): one closed skinned quadruped mesh driven by
 * `AnimalParams` (`deer`, `dog`, or continuous `blendAnimals(DEER, DOG, morph)`),
 * Alexander Froude gait selection, and world-locked uneven-ground foot placement (`<= 2 cm` slide).
 *
 * URL params:
 *   ?morph=0..1   ?gait=auto|stand|walk|trot|run   ?speed=1.2
 *   ?view=clay|silhouette   ?phase=0..1 (freezes deterministic side frame!)   ?still=1
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ANIMAL_BONE,
  AnimalWalker,
  DEER_PARAMS,
  DOG_PARAMS,
  blendAnimals,
  buildAnimalMesh,
  selectAnimalGait,
  type AnimalGait,
} from '../../../src/experimental/animals';

class DrivenAnimalSkeleton extends THREE.Skeleton {
  override update(): void {
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

const params = new URLSearchParams(location.search);
let morph = Number(params.get('morph') ?? 0);
let view: 'clay' | 'silhouette' = params.get('view') === 'silhouette' ? 'silhouette' : 'clay';
const forcedGaitParam = params.get('gait') as AnimalGait | 'auto' | null;
let forcedGait: AnimalGait | undefined = forcedGaitParam && forcedGaitParam !== 'auto' ? forcedGaitParam : undefined;
let speed = Number(params.get('speed') ?? (forcedGait === 'run' ? 4.8 : forcedGait === 'trot' ? 2.6 : 1.15));
const freezePhase = params.has('phase') ? Number(params.get('phase')) : null;
const uneven = params.get('flat') !== '1';

const groundAt = (x: number, z: number): number => {
  if (!uneven) return 0;
  return Math.sin(x * 0.42) * 0.12 + Math.cos(z * 0.52) * 0.16 + Math.sin((x + z) * 0.85) * 0.04;
};

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(view === 'silhouette' ? 26 : 38, innerWidth / innerHeight, 0.05, 80);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Lighting & studio background
const hemi = new THREE.HemisphereLight(0xeef2f7, 0x625a4f, 1.3);
const key = new THREE.DirectionalLight(0xfff1dc, 2.7);
key.position.set(4, 7, 5);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 25 });
const rim = new THREE.DirectionalLight(0xbdd4f2, 1.1);
rim.position.set(-4, 3, -5);
scene.add(hemi, key, rim);

// Ground mesh matching `groundAt(x, z)`
const gGeo = new THREE.PlaneGeometry(40, 40, 80, 80).rotateX(-Math.PI / 2);
{
  const pos = gGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, groundAt(pos.getX(i), pos.getZ(i)));
  gGeo.computeVertexNormals();
}
const gMat = new THREE.MeshStandardNodeMaterial({ color: 0xb7b1a1, roughness: 0.94, wireframe: false });
const groundMesh = new THREE.Mesh(gGeo, gMat);
groundMesh.receiveShadow = true;
scene.add(groundMesh);

// Subtle grid overlay so hills & foot locking are unmistakable in clay view.
const gridLines: THREE.Vector3[] = [];
for (let i = -8; i <= 8; i++) {
  for (let s = -80; s < 80; s++) {
    const a = s * 0.1, b = (s + 1) * 0.1;
    gridLines.push(new THREE.Vector3(i, groundAt(i, a) + 0.005, a), new THREE.Vector3(i, groundAt(i, b) + 0.005, b));
    gridLines.push(new THREE.Vector3(a, groundAt(a, i) + 0.005, i), new THREE.Vector3(b, groundAt(b, i) + 0.005, i));
  }
}
const gridObj = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(gridLines), new THREE.LineBasicMaterial({ color: 0x8d8676, transparent: true, opacity: 0.45 }));
scene.add(gridObj);

let walker = new AnimalWalker(blendAnimals(DEER_PARAMS, DOG_PARAMS, morph), groundAt);
let animalMesh: THREE.SkinnedMesh | null = null;
let skeleton: DrivenAnimalSkeleton | null = null;
const clayMat = new THREE.MeshStandardNodeMaterial({ color: 0x9e8c78, roughness: 0.72, metalness: 0.0 });
const silMat = new THREE.MeshBasicNodeMaterial({ color: 0x0b0c0e });
silMat.lights = false;

function rebuildAnimal(): void {
  const ap = blendAnimals(DEER_PARAMS, DOG_PARAMS, morph);
  walker.setParams(ap);
  const built = buildAnimalMesh(ap, 'full');
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(built.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(built.normals, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(built.skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(built.skinWeights, 4));
  geo.setIndex(new THREE.BufferAttribute(built.indices, 1));

  if (animalMesh) {
    animalMesh.geometry.dispose();
    animalMesh.removeFromParent();
    skeleton?.dispose();
  }
  skeleton = new DrivenAnimalSkeleton(Array.from({ length: ANIMAL_BONE.COUNT }, () => new THREE.Bone()));
  clayMat.color.setHex(ap.clayColor);
  animalMesh = new THREE.SkinnedMesh(geo, view === 'silhouette' ? silMat : clayMat);
  animalMesh.name = `animal:${ap.name}`;
  animalMesh.bindMode = THREE.DetachedBindMode;
  animalMesh.bind(skeleton, new THREE.Matrix4());
  animalMesh.castShadow = true;
  animalMesh.receiveShadow = true;
  animalMesh.frustumCulled = false;
  scene.add(animalMesh);
}

function applyView(): void {
  const isSil = view === 'silhouette';
  scene.background = new THREE.Color(isSil ? 0xf4f2ec : 0xdfe3e8);
  groundMesh.visible = !isSil;
  gridObj.visible = !isSil;
  if (animalMesh) animalMesh.material = isSil ? silMat : clayMat;
  // Crisp side-profile view (`+X` looking at `-X` so head points RIGHT `+Z` -> standard anatomical plate!)
  if (isSil) {
    camera.fov = 26;
    camera.updateProjectionMatrix();
    const h = walker.params.shoulderHeight;
    const dist = h * 5.2 + 1.3;
    const cy = walker.groundAt(walker.x, walker.z) + h * 0.78;
    camera.position.set(walker.x + dist, cy, walker.z + 0.05);
    controls.target.set(walker.x, cy, walker.z + 0.05);
  } else {
    camera.fov = 38;
    camera.updateProjectionMatrix();
    const h = walker.params.shoulderHeight;
    camera.position.set(walker.x + h * 3.1 + 0.7, walker.groundAt(walker.x, walker.z) + h * 1.25, walker.z + h * 2.2);
    controls.target.set(walker.x, walker.groundAt(walker.x, walker.z) + h * 0.70, walker.z);
  }
  controls.update();
}

function syncPose(pose: ReturnType<AnimalWalker['step']>): void {
  if (!skeleton) return;
  skeleton.boneMatrices!.set(pose.skinMatrices);
  skeleton.update();
  const maxSlideMm = Math.max(...pose.feet.map((f) => f.maxSlideM)) * 1000;
  const el = document.getElementById('stats');
  if (el) {
    el.textContent = `${walker.params.name} · ${pose.gait} · Fr=${pose.froude.toFixed(2)} · max slide ${maxSlideMm.toFixed(1)} mm`;
  }
}

rebuildAnimal();
const initPose = freezePhase !== null
  ? walker.poseAtPhase(freezePhase, forcedGait ?? selectAnimalGait(speed, walker.params), speed)
  : walker.step(0, speed, forcedGait, true);
syncPose(initPose);
applyView();

// UI wiring
const morphEl = document.getElementById('morph') as HTMLInputElement;
const speedEl = document.getElementById('speed') as HTMLInputElement;
morphEl.value = String(morph);
speedEl.value = String(speed);
morphEl.addEventListener('input', () => { morph = Number(morphEl.value); rebuildAnimal(); syncPose(walker.step(0, speed, forcedGait, true)); });
speedEl.addEventListener('input', () => { speed = Number(speedEl.value); });
document.querySelectorAll<HTMLButtonElement>('#ui button[data-view]').forEach((b) => {
  b.addEventListener('click', () => {
    view = b.dataset.view as 'clay' | 'silhouette';
    document.querySelectorAll('#ui button').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    applyView();
  });
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const still = params.has('still');
let last = performance.now();
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);

requestAnimationFrame(function loop(now: number): void {
  requestAnimationFrame(loop);
  if (still) return;
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  const pose = freezePhase !== null
    ? walker.poseAtPhase(freezePhase, forcedGait ?? selectAnimalGait(speed, walker.params), speed)
    : walker.step(dt, speed, forcedGait, true);
  syncPose(pose);
  controls.update();
  renderer.render(scene, camera);
});

(globalThis as { __animals?: unknown }).__animals = {
  stats: () => {
    const p = walker.params;
    return {
      name: p.name,
      morph,
      view,
      gait: forcedGait ?? selectAnimalGait(speed, p),
      maxSlideMm: +(Math.max(...walker.feet.map((f) => f.maxSlideM)) * 1000).toFixed(2),
      verts: animalMesh?.geometry.getAttribute('position').count ?? 0,
      tris: (animalMesh?.geometry.index?.count ?? 0) / 3,
    };
  },
  setPose: (nextMorph: number, nextGait: AnimalGait, nextPhase: number, nextView: 'clay' | 'silhouette') => {
    morph = nextMorph;
    forcedGait = nextGait;
    view = nextView;
    speed = nextGait === 'run' ? 4.8 : nextGait === 'trot' ? 2.6 : 1.15;
    rebuildAnimal();
    const pose = walker.poseAtPhase(nextPhase, nextGait, speed);
    syncPose(pose);
    applyView();
    renderer.render(scene, camera);
  },
  renderOnce: () => renderer.render(scene, camera),
};
