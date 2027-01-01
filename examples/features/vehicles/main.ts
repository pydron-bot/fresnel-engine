import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Rule-based Parametric Vehicles (`src/experimental/vehicles/`).
 * Drag physical measures (metres), roll deterministic seeds, switch Realistic vs Curbside looks,
 * toggle Near/Far LOD, inspect the plain interior through translucent glass, or view all 14 traffic
 * classes side-by-side in Studio Day or 50 m Night Lamp signature mode.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  buildVehicle, getPreset, rollVehicleMeasures, VEHICLE_PRESETS,
  type CloseMaterialRole, type VehicleKind, type VehicleLod, type VehicleLook, type VehicleMeasures,
} from '../../../src/experimental/vehicles';
import { watchGraphics } from '../graphicsStopped';

const TRAFFIC_14: readonly VehicleKind[] = [
  'compact', 'coupe', 'crossover', 'suv', 'minivan', 'pickup_trailer', 'delivery_van',
  'box_truck', 'coach', 'rv', 'day_cab', 'tanker', 'flatbed', 'police',
];

const params = new URLSearchParams(location.search);
let currentKind: VehicleKind = (params.get('kind') as VehicleKind) || 'crossover';
if (!VEHICLE_PRESETS.some((p) => p.kind === currentKind)) currentKind = 'crossover';
let currentLook: VehicleLook = params.get('look') === 'curbside' ? 'curbside' : 'realistic';
let currentLod: VehicleLod = params.get('lod') === 'far' ? 'far' : params.get('lod') === 'close' ? 'close' : 'near';
let nightMode = params.get('night') === '1';
let clearGlass = true;
let lineupMode = params.get('lineup') === '1';
let silhouetteMode = params.get('silhouettes') === '1';
let currentMeasures: VehicleMeasures = { ...getPreset(currentKind).measures };

const backendEl = document.getElementById('backend')!;
const statsEl = document.getElementById('stats')!;
const metaEl = document.getElementById('meta')!;
const kindSel = document.getElementById('kindSel') as HTMLSelectElement;
const slidersEl = document.getElementById('sliders')!;
const labelsEl = document.getElementById('labels')!;

for (const p of VEHICLE_PRESETS) {
  const o = document.createElement('option');
  o.value = p.kind;
  o.textContent = p.label + (TRAFFIC_14.includes(p.kind) ? ' (traffic)' : ' (hero)');
  if (p.kind === currentKind) o.selected = true;
  kindSel.appendChild(o);
}

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
await renderer.init();
watchGraphics(renderer);
document.body.appendChild(renderer.domElement);
const isWebGPU = !(renderer.backend as { isWebGLBackend?: boolean })?.isWebGLBackend;
backendEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL2';

const scene = new THREE.Scene();
// Soft gray studio PMREM environment so clearcoat metallic paint, chrome & glass catch smooth studio reflections!
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0x6e7885);
const stripTop = new THREE.Mesh(new THREE.PlaneGeometry(18, 6), new THREE.MeshBasicMaterial({ color: 0xf4f7fb, side: THREE.DoubleSide }));
stripTop.position.set(0, 7.5, 0); stripTop.rotation.x = Math.PI / 2;
const stripSideA = new THREE.Mesh(new THREE.PlaneGeometry(16, 4), new THREE.MeshBasicMaterial({ color: 0xdbe5f0, side: THREE.DoubleSide }));
stripSideA.position.set(9, 2.5, 0); stripSideA.rotation.y = -Math.PI / 2;
const stripSideB = new THREE.Mesh(new THREE.PlaneGeometry(16, 4), new THREE.MeshBasicMaterial({ color: 0x9fb0c4, side: THREE.DoubleSide }));
stripSideB.position.set(-9, 2.5, 0); stripSideB.rotation.y = Math.PI / 2;
const envFloor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.MeshBasicMaterial({ color: 0x333a44, side: THREE.DoubleSide }));
envFloor.position.set(0, -1, 0); envFloor.rotation.x = -Math.PI / 2;
envScene.add(stripTop, stripSideA, stripSideB, envFloor);
scene.environment = pmrem.fromScene(envScene, 0.04).texture;
pmrem.dispose();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;

// Studio lights (swapped dynamically between Studio Day and 50 m Night Lamps)
const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x334155, 1.35);
const key = new THREE.DirectionalLight(0xfff7e8, 2.3);
key.position.set(12, 18, 14);
const fill = new THREE.DirectionalLight(0xbdd7ff, 1.1);
fill.position.set(-14, 10, 8);
const rim = new THREE.DirectionalLight(0xe2e8f0, 1.25);
rim.position.set(-8, 9, -16);
scene.add(hemi, key, fill, rim);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(240, 240),
  new THREE.MeshStandardMaterial({ color: 0x38414e, roughness: 0.85, metalness: 0.05 }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const grid = new THREE.GridHelper(120, 60, 0x64748b, 0x334155);
grid.position.y = 0.008;
scene.add(grid);

const rootGroup = new THREE.Group();
scene.add(rootGroup);

const bodyMatReal = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.30, metalness: 0.32, clearcoat: 0.65, clearcoatRoughness: 0.14 });
const bodyMatCurb = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.06 });
// Soft radial contact AO shadow texture grounding tires cleanly on studio floor
const aoCv = document.createElement('canvas');
aoCv.width = 128; aoCv.height = 128;
const aoCtx = aoCv.getContext('2d')!;
const aoG = aoCtx.createRadialGradient(64, 64, 10, 64, 64, 62);
aoG.addColorStop(0.0, 'rgba(6,10,16,0.68)');
aoG.addColorStop(0.55, 'rgba(6,10,16,0.42)');
aoG.addColorStop(1.0, 'rgba(6,10,16,0.0)');
aoCtx.fillStyle = aoG; aoCtx.fillRect(0, 0, 128, 128);
const aoTex = new THREE.CanvasTexture(aoCv);
const aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false });
const aoGeo = new THREE.PlaneGeometry(1, 1);
function addGroundShadow(target: THREE.Group, w: number, l: number): void {
  if (nightMode || silhouetteMode) return;
  const sh = new THREE.Mesh(aoGeo, aoMat);
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.012;
  sh.scale.set(w * 1.48, l * 1.18, 1);
  target.add(sh);
}
const glassMatClear = new THREE.MeshPhysicalMaterial({
  vertexColors: true, transparent: true, opacity: 0.56, roughness: 0.06, metalness: 0.22,
  emissive: 0x16283b, emissiveIntensity: 0.65, depthWrite: false, side: THREE.DoubleSide,
});
const glassMatSolid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.42, side: THREE.DoubleSide });
const silhouetteMat = new THREE.MeshBasicMaterial({ color: 0x05070a, side: THREE.DoubleSide });
const lampHeadMat = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });
const lampTailMat = new THREE.MeshBasicMaterial({ color: 0xff2626 });
const lampAmberMat = new THREE.MeshBasicMaterial({ color: 0xff9d1a });
const lampBlueMat = new THREE.MeshBasicMaterial({ color: 0x2a80ff });
const lampGeo = new THREE.SphereGeometry(0.085, 8, 6);

const disposables: THREE.BufferGeometry[] = [];
const labelItems: { el: HTMLDivElement; pos: THREE.Vector3 }[] = [];

function clearSceneGroup(): void {
  // Shared paint and lamp materials survive the swap. Release each mesh's
  // render object too, or those materials keep the entire old lineup alive.
  rootGroup.traverse((child) => {
    if (child instanceof THREE.Mesh) child.dispatchEvent({ type: 'dispose' } as never);
  });
  rootGroup.clear();
  // Three's geometry dispose listener closes over its first render object.
  // Upload these two small shared shapes afresh when the next car needs them.
  aoGeo.dispose();
  lampGeo.dispose();
  while (disposables.length) disposables.pop()!.dispose();
  labelsEl.innerHTML = '';
  labelItems.length = 0;
}

function makeGeo(arr: { positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(arr.normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(arr.colors, 3));
  g.setIndex(new THREE.BufferAttribute(arr.indices, 1));
  disposables.push(g);
  return g;
}

function addLampMeshes(target: THREE.Group, gen: ReturnType<typeof buildVehicle>, scale = 1): void {
  if (!nightMode) return; // Studio Day shows the crisp flush built-in headlamp/taillamp bezels!
  const addDot = (p: [number, number, number], mat: THREE.Material, s: number) => {
    const m = new THREE.Mesh(lampGeo, mat);
    m.position.set(p[0], p[1], p[2]);
    m.scale.setScalar(s * scale);
    target.add(m);
  };
  for (const h of gen.lamps.headLamps) addDot(h, lampHeadMat, 2.2);
  for (const t of gen.lamps.tailLamps) addDot(t, lampTailMat, 2.0);
  for (const mk of gen.lamps.markers) addDot([mk[0], mk[1], mk[2]], mk[3] ? lampTailMat : lampAmberMat, 1.5);
  for (const em of gen.lamps.emergency) addDot([em[0], em[1], em[2]], em[3] ? lampBlueMat : lampTailMat, 2.4);
}

function applyLighting(): void {
  if (silhouetteMode) {
    scene.background = new THREE.Color(0xf4f6f9);
    scene.fog = null;
    hemi.intensity = 0;
    key.intensity = 0;
    fill.intensity = 0;
    rim.intensity = 0;
    floor.visible = false;
    grid.visible = false;
  } else if (nightMode) {
    floor.visible = true;
    scene.background = new THREE.Color(0x03060d);
    scene.fog = new THREE.Fog(0x03060d, 35, 130);
    hemi.intensity = 0.20;
    key.intensity = 0.28;
    fill.intensity = 0.14;
    rim.intensity = 0.35;
    (floor.material as THREE.MeshStandardMaterial).color.setHex(0x11151d);
    grid.visible = false;
  } else {
    floor.visible = true;
    scene.background = new THREE.Color(0x98a4b2);
    scene.fog = new THREE.Fog(0x98a4b2, 40, 160);
    hemi.intensity = 1.40;
    key.intensity = 2.25;
    fill.intensity = 1.15;
    rim.intensity = 1.25;
    (floor.material as THREE.MeshStandardMaterial).color.setHex(0x4a5460);
    grid.visible = true;
  }
}

// Dedicated physical materials for `'close'` LOD (clearcoat metallic paint, satin trim, chrome, rubber, glass, lamps).
const CLOSE_MATS: Record<CloseMaterialRole, THREE.Material> = {
  paint: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.62, clearcoat: 1.0, clearcoatRoughness: 0.08 }),
  secondary: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.45, clearcoat: 0.85, clearcoatRoughness: 0.12 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x1e242d, roughness: 0.52, metalness: 0.16 }),
  black: new THREE.MeshStandardMaterial({ color: 0x11141a, roughness: 0.62, metalness: 0.08 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.88, metalness: 0.04 }),
  under: new THREE.MeshStandardMaterial({ color: 0x12151b, roughness: 0.92, metalness: 0.05 }),
  satin: new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.36, metalness: 0.65 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xe6edf4, roughness: 0.14, metalness: 0.95 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.88, metalness: 0.02 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x171a20, roughness: 0.90, metalness: 0.02 }),
  alloy: new THREE.MeshStandardMaterial({ color: 0xd0d8e2, roughness: 0.22, metalness: 0.88 }),
  alloydark: new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.42, metalness: 0.68 }),
  disc: new THREE.MeshStandardMaterial({ color: 0x9aa2ad, roughness: 0.36, metalness: 0.82 }),
  caliper: new THREE.MeshStandardMaterial({ color: 0xc22e25, roughness: 0.34, metalness: 0.38 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x1d3145, transparent: true, opacity: 0.58, roughness: 0.06, metalness: 0.18, envMapIntensity: 1.4, depthWrite: false, side: THREE.DoubleSide }),
  glassdark: new THREE.MeshPhysicalMaterial({ color: 0x0e1925, transparent: true, opacity: 0.78, roughness: 0.06, metalness: 0.22, envMapIntensity: 1.3, depthWrite: false, side: THREE.DoubleSide }),
  lens: new THREE.MeshPhysicalMaterial({ color: 0xeef5fc, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.1, depthWrite: false }),
  lensred: new THREE.MeshPhysicalMaterial({ color: 0x9f1d1d, transparent: true, opacity: 0.45, roughness: 0.08, metalness: 0.1, depthWrite: false }),
  led: new THREE.MeshStandardMaterial({ color: 0xfffaf0, emissive: 0xfff5de, emissiveIntensity: 1.8, roughness: 0.18 }),
  lowbeam: new THREE.MeshStandardMaterial({ color: 0xf4f8ff, emissive: 0xe4efff, emissiveIntensity: 1.6, roughness: 0.15 }),
  tail: new THREE.MeshStandardMaterial({ color: 0xff2828, emissive: 0xdd1818, emissiveIntensity: 1.7, roughness: 0.2 }),
  amber: new THREE.MeshStandardMaterial({ color: 0xff9b1e, emissive: 0xe67e00, emissiveIntensity: 1.1, roughness: 0.25 }),
  reflector: new THREE.MeshStandardMaterial({ color: 0xd92525, roughness: 0.24, metalness: 0.4 }),
  mirror: new THREE.MeshStandardMaterial({ color: 0xc8d4e2, roughness: 0.06, metalness: 0.98 }),
  plate: new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.45, metalness: 0.05 }),
  interior: new THREE.MeshStandardMaterial({ color: 0x2d323a, roughness: 0.76, metalness: 0.04 }),
};

function addVehicleMeshes(target: THREE.Group, gen: ReturnType<typeof buildVehicle>, bMat: THREE.Material, gMat: THREE.Material): void {
  if (gen.closeParts && !silhouetteMode) {
    // Render opaque materials first, then translucent glass/lenses last for clean blending
    const entries = Object.entries(gen.closeParts) as [CloseMaterialRole, NonNullable<typeof gen.closeParts>[CloseMaterialRole]][];
    const translucent = new Set<CloseMaterialRole>(['glass', 'glassdark', 'lens', 'lensred']);
    for (const [role, arr] of entries) {
      if (!arr || translucent.has(role)) continue;
      const mat = role === 'paint' && currentLook === 'curbside' ? bodyMatCurb : CLOSE_MATS[role];
      target.add(new THREE.Mesh(makeGeo(arr), mat));
    }
    for (const [role, arr] of entries) {
      if (!arr || !translucent.has(role)) continue;
      const mat = !clearGlass && (role === 'glass' || role === 'glassdark') ? glassMatSolid : CLOSE_MATS[role];
      const mesh = new THREE.Mesh(makeGeo(arr), mat);
      mesh.renderOrder = 2;
      target.add(mesh);
    }
    return;
  }
  target.add(new THREE.Mesh(makeGeo(gen.body), bMat));
  if (gen.glass.triangleCount > 0) target.add(new THREE.Mesh(makeGeo(gen.glass), gMat));
}

function rebuild(): void {
  clearSceneGroup();
  applyLighting();
  const bMat = silhouetteMode ? silhouetteMat : (currentLook === 'curbside' ? bodyMatCurb : bodyMatReal);
  const gMat = silhouetteMode ? silhouetteMat : (clearGlass ? glassMatClear : glassMatSolid);

  if (silhouetteMode) {
    const kList: VehicleKind[] = ['compact', 'sedan', 'coupe', 'crossover', 'suv', 'minivan', 'police', 'pickup'];
    for (let i = 0; i < kList.length; i++) {
      const k = kList[i];
      const gen = buildVehicle(k, {}, { look: 'realistic', lod: 'near' });
      const col = i % 4;
      const row = Math.floor(i / 4);
      const zPos = (1.5 - col) * 6.0;
      const yPos = row === 0 ? 1.7 : -2.1;
      const grp = new THREE.Group();
      grp.position.set(0, yPos, zPos);
      grp.add(new THREE.Mesh(makeGeo(gen.body), silhouetteMat));
      if (gen.glass.triangleCount > 0) grp.add(new THREE.Mesh(makeGeo(gen.glass), silhouetteMat));
      rootGroup.add(grp);
    }
    statsEl.textContent = `Pure-black side silhouettes (8 classes, 1:1 metre scale)`;
    metaEl.textContent = 'compact / sedan / coupe / crossover (top row) · suv / minivan / police / pickup (bottom row)';
    return;
  }

  if (lineupMode) {
    const cols = 5;
    let totalTris = 0;
    for (let i = 0; i < TRAFFIC_14.length; i++) {
      const k = TRAFFIC_14[i];
      const gen = buildVehicle(k, { seed: currentMeasures.seed + i * 7 }, { look: currentLook, lod: currentLod });
      totalTris += gen.combined.triangleCount;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = (col - 2) * 7.4;
      const z = (row - 1) * 23.0;
      const grp = new THREE.Group();
      grp.position.set(x, 0, z);
      grp.rotation.y = nightMode ? Math.PI : -0.35;
      grp.add(new THREE.Mesh(makeGeo(gen.body), bMat));
      if (gen.glass.triangleCount > 0) grp.add(new THREE.Mesh(makeGeo(gen.glass), gMat));
      addGroundShadow(grp, gen.measures.width, gen.measures.length);
      addLampMeshes(grp, gen, nightMode ? 1.2 : 0.85);
      rootGroup.add(grp);
      if (!nightMode) {
        const el = document.createElement('div');
        el.className = 'vlbl';
        el.style.fontSize = '9.5px';
        el.textContent = `${getPreset(k).label}`;
        labelsEl.appendChild(el);
        labelItems.push({ el, pos: new THREE.Vector3(x, gen.measures.height + 0.55, z) });
      }
    }
    statsEl.textContent = `14 remade traffic classes · ${currentLook} · ${currentLod} · total ${totalTris.toLocaleString()} tris`;
    metaEl.textContent = 'Every class driven by src/experimental/vehicles/ (zero boxes with wheels).';
    return;
  }

  const gen = buildVehicle(currentKind, currentMeasures, { look: currentLook, lod: currentLod });
  currentMeasures = gen.measures;
  const grp = new THREE.Group();
  addVehicleMeshes(grp, gen, bMat, gMat);
  addGroundShadow(grp, gen.measures.width, gen.measures.length);
  addLampMeshes(grp, gen, nightMode ? 1.2 : 0.85);
  rootGroup.add(grp);

  statsEl.textContent = `${getPreset(currentKind).label} · ${currentLook} · ${currentLod} · ${gen.combined.triangleCount.toLocaleString()} tris (body ${gen.body.triangleCount.toLocaleString()} + glass ${gen.glass.triangleCount.toLocaleString()})`;
  const md = gen.metadata;
  metaEl.textContent = [
    `mass: ${md.massKg} kg   axles: ${md.axles.length}   wheelClear: ${md.wheelClearanceOk ? 'OK' : 'FAIL'}`,
    `seats: ${md.seats.length}   doors: ${md.doors.length}   mirrors: ${md.mirrors.length}`,
    `lamps: ${gen.lamps.headLamps.length}H / ${gen.lamps.tailLamps.length}T / ${gen.lamps.markers.length}M / ${gen.lamps.emergency.length}E`,
    `driverEye: [${md.driverEye.map((n) => n.toFixed(2)).join(', ')}] m`,
    `seed: ${gen.seed}`,
  ].join('\n');
}

function frameCamera(): void {
  if (silhouetteMode) {
    camera.fov = 20;
    camera.updateProjectionMatrix();
    camera.position.set(40, 0.45, 0);
    controls.target.set(0, 0.45, 0);
  } else if (lineupMode) {
    camera.fov = 42;
    camera.updateProjectionMatrix();
    if (nightMode) {
      camera.position.set(0, 12, 66);
      controls.target.set(0, 1.4, -2);
    } else {
      camera.position.set(28, 22, 54);
      controls.target.set(0, 1.2, 0);
    }
  } else {
    camera.fov = 42;
    camera.updateProjectionMatrix();
    const L = currentMeasures.length;
    const dist = Math.max(4.8, L * (nightMode ? 1.5 : 1.15));
    camera.position.set(dist * 0.72, Math.max(1.5, currentMeasures.height * 0.95), dist * 0.78);
    controls.target.set(0, currentMeasures.height * 0.48, 0);
  }
  controls.update();
}

const SLIDER_DEFS: { key: keyof VehicleMeasures; label: string; min?: number; max?: number; step: number; unit: string }[] = [
  { key: 'length', label: 'Length', step: 0.05, unit: 'm' },
  { key: 'width', label: 'Width', step: 0.02, unit: 'm' },
  { key: 'height', label: 'Height', step: 0.02, unit: 'm' },
  { key: 'wheelbase', label: 'Wheelbase', step: 0.04, unit: 'm' },
  { key: 'hoodRatio', label: 'Hood ratio', min: 0.06, max: 0.42, step: 0.01, unit: '' },
  { key: 'glassRatio', label: 'Glass ratio', min: 0.20, max: 0.48, step: 0.01, unit: '' },
  { key: 'wheelRadius', label: 'Wheel radius', step: 0.01, unit: 'm' },
  { key: 'groundClearance', label: 'Clearance', min: 0.10, max: 0.42, step: 0.01, unit: 'm' },
  { key: 'lampScale', label: 'Lamp scale', min: 0.55, max: 1.6, step: 0.05, unit: 'x' },
];

function renderSliders(): void {
  const p = getPreset(currentKind);
  slidersEl.innerHTML = '';
  for (const def of SLIDER_DEFS) {
    const wrap = document.createElement('div');
    wrap.className = 'sl';
    const lbl = document.createElement('label');
    lbl.textContent = def.label;
    const rng = p.ranges[def.key as keyof typeof p.ranges];
    const lo = def.min ?? rng?.[0] ?? 0;
    const hi = def.max ?? rng?.[1] ?? 1;
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(lo);
    inp.max = String(hi);
    inp.step = String(def.step);
    inp.value = String(currentMeasures[def.key]);
    const val = document.createElement('span');
    val.textContent = `${Number(currentMeasures[def.key]).toFixed(2)}${def.unit}`;
    inp.oninput = () => {
      (currentMeasures as unknown as Record<string, number>)[def.key] = Number(inp.value);
      val.textContent = `${Number(inp.value).toFixed(2)}${def.unit}`;
      if (lineupMode) { lineupMode = false; lineupBtn.classList.remove('active'); }
      rebuild();
    };
    wrap.append(lbl, inp, val);
    slidersEl.appendChild(wrap);
  }
}

const lookBtn = document.getElementById('lookBtn')!;
const lodBtn = document.getElementById('lodBtn')!;
const sceneBtn = document.getElementById('sceneBtn')!;
const glassBtn = document.getElementById('glassBtn')!;
const lineupBtn = document.getElementById('lineupBtn')!;
const diceBtn = document.getElementById('diceBtn')!;

const syncButtons = () => {
  lookBtn.textContent = currentLook === 'curbside' ? 'Look: Curbside' : 'Look: Realistic';
  lodBtn.textContent = currentLod === 'close' ? 'LOD: Close' : currentLod === 'far' ? 'LOD: Far' : 'LOD: Near';
  sceneBtn.textContent = nightMode ? '50 m Night' : 'Studio Day';
  sceneBtn.classList.toggle('active', nightMode);
  glassBtn.textContent = clearGlass ? 'Glass: Clear' : 'Glass: Solid';
  glassBtn.classList.toggle('active', clearGlass);
  lineupBtn.classList.toggle('active', lineupMode);
};

kindSel.onchange = () => {
  currentKind = kindSel.value as VehicleKind;
  currentMeasures = { ...getPreset(currentKind).measures };
  lineupMode = false;
  syncButtons();
  renderSliders();
  rebuild();
  frameCamera();
};
diceBtn.onclick = () => {
  const nextSeed = (currentMeasures.seed * 1664525 + 1013904223) >>> 0;
  currentMeasures = rollVehicleMeasures(currentKind, nextSeed % 99999, currentLook);
  renderSliders();
  rebuild();
};
lookBtn.onclick = () => {
  currentLook = currentLook === 'realistic' ? 'curbside' : 'realistic';
  currentMeasures.paintHex = currentLook === 'curbside' ? getPreset(currentKind).curbsidePaintHex : getPreset(currentKind).measures.paintHex;
  currentMeasures.secondaryHex = currentLook === 'curbside' ? getPreset(currentKind).curbsideSecondaryHex : getPreset(currentKind).measures.secondaryHex;
  syncButtons();
  rebuild();
};
lodBtn.onclick = () => {
  currentLod = currentLod === 'near' ? 'close' : currentLod === 'close' ? 'far' : 'near';
  syncButtons(); rebuild();
};
sceneBtn.onclick = () => { nightMode = !nightMode; syncButtons(); rebuild(); frameCamera(); };
glassBtn.onclick = () => { clearGlass = !clearGlass; syncButtons(); rebuild(); };
lineupBtn.onclick = () => { lineupMode = !lineupMode; syncButtons(); rebuild(); frameCamera(); };

// Orbit around the car in the visible part of the page. Moving the lens
// instead of the orbit target keeps the same centre through a drag or turn.
const vehiclePanel = document.getElementById('panel')!;
function fitViewport() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h;
  if (measuring) {
    camera.updateProjectionMatrix();
    return;
  }
  const box = vehiclePanel.getBoundingClientRect();
  const below = matchMedia('(max-width: 640px)').matches;
  const left = below ? 0 : box.right + 10;
  const bottom = below ? box.top - 12 : h;
  const top = Math.min(62, bottom * 0.3);
  camera.zoom = Math.min(1, (w - left) / (h * 1.25), (bottom - top) / (h * 0.76));
  camera.setViewOffset(w, h, -left / 2, (h - bottom - top) / 2, w, h);
}
window.addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  fitViewport();
});
if (!measuring) new ResizeObserver(fitViewport).observe(vehiclePanel);

syncButtons();
renderSliders();
rebuild();
frameCamera();
fitViewport();

const tmpV = new THREE.Vector3();
let frames = 0;
function loop(): void {
  controls.update();
  renderer.render(scene, camera);
  for (const li of labelItems) {
    tmpV.copy(li.pos).project(camera);
    const vis = tmpV.z > -1 && tmpV.z < 1 && tmpV.x > -1.05 && tmpV.x < 1.05 && tmpV.y > -1.05 && tmpV.y < 1.05;
    li.el.style.display = vis ? 'block' : 'none';
    if (vis) {
      li.el.style.left = `${(tmpV.x * 0.5 + 0.5) * window.innerWidth}px`;
      li.el.style.top = `${(-tmpV.y * 0.5 + 0.5) * window.innerHeight}px`;
    }
  }
  frames++;
  (window as unknown as {
    __vehFrames: number;
    __vehState: (cfg: { kind?: VehicleKind; look?: VehicleLook; lod?: VehicleLod; night?: boolean; lineup?: boolean; clearGlass?: boolean; patch?: Partial<VehicleMeasures>; cam?: [number, number, number]; target?: [number, number, number] }) => void;
    __vehInfo: () => { tris: number; kind: string; look: string; lod: string };
  }).__vehFrames = frames;
  (window as unknown as { __vehInfo: () => unknown }).__vehInfo = () => ({
    tris: renderer.info.render.triangles, kind: currentKind, look: currentLook, lod: currentLod,
  });
  (window as unknown as { __vehState: (cfg: Record<string, unknown>) => void }).__vehState = (cfg) => {
    if (typeof cfg.kind === 'string') { currentKind = cfg.kind as VehicleKind; kindSel.value = currentKind; currentMeasures = { ...getPreset(currentKind).measures }; renderSliders(); }
    if (typeof cfg.look === 'string') {
      currentLook = cfg.look as VehicleLook;
      const p = getPreset(currentKind);
      currentMeasures.paintHex = currentLook === 'curbside' ? p.curbsidePaintHex : p.measures.paintHex;
      currentMeasures.secondaryHex = currentLook === 'curbside' ? p.curbsideSecondaryHex : p.measures.secondaryHex;
    }
    if (typeof cfg.lod === 'string') currentLod = cfg.lod as VehicleLod;
    if (typeof cfg.night === 'boolean') nightMode = cfg.night;
    if (typeof cfg.lineup === 'boolean') lineupMode = cfg.lineup;
    if (typeof cfg.silhouettes === 'boolean') silhouetteMode = cfg.silhouettes;
    if (typeof cfg.clearGlass === 'boolean') clearGlass = cfg.clearGlass;
    if (cfg.patch && typeof cfg.patch === 'object') { Object.assign(currentMeasures, cfg.patch); renderSliders(); }
    syncButtons();
    rebuild();
    camera.fov = silhouetteMode ? 19 : 42;
    camera.updateProjectionMatrix();
    if (Array.isArray(cfg.cam)) {
      camera.position.set(cfg.cam[0] as number, cfg.cam[1] as number, cfg.cam[2] as number);
      if (Array.isArray(cfg.target)) controls.target.set(cfg.target[0] as number, cfg.target[1] as number, cfg.target[2] as number);
      controls.update();
    } else {
      frameCamera();
    }
  };
  if (!measuring) requestAnimationFrame(loop);
}
if (measuring) meter({ renderer })!(loop);
else requestAnimationFrame(loop);
