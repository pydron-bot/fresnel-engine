/**
 * Job 154 demo: Time leaves marks (`examples/features/weathering/`).
 *
 * Sunlit diorama featuring a brick house (window-sill rain streaks, shady north moss, chimney soot),
 * a real Job 151 curved spline sedan (sun-faded hood/roof, rusty rockers & wheel wells, dust), and
 * a riveted steel truss bridge over a creek (bolt rust tears, mossy concrete piers, soffit soot),
 * all aged continuously from **0 → 80 years** via rule-based TSL layers on `materialsShelf`.
 */
import * as THREE from 'three/webgpu';
import { float, Fn, mix, positionWorld, pow, vec3, vec4 } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { measuring, meter } from '../compare/measure';
import {
  computeWeatheringProfile,
  createWeatheringUniforms,
  makeWeatheredMaterial,
  type WeatherClimate,
} from '../../../src/experimental/weathering';
import { buildVehicle } from '../../../src/experimental/vehicles';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry, createHyperTreeMaterial } from '../../../src/webgpu/foliage/hyperTrees';
import { watchGraphics } from '../graphicsStopped';

const params = new URLSearchParams(location.search);
let ageYears = Number(params.get('age') ?? 65);
let splitView = params.get('split') !== '0';
let climate: WeatherClimate =
  params.get('climate') === 'coastal' ? 'coastal'
    : params.get('climate') === 'arid' ? 'arid'
      : params.get('climate') === 'industrial' ? 'industrial'
        : 'temperate';
const isPhone = params.get('tier') === 'phone';
let rainOverride: number | null = null;
let autoPlay = false;

const renderer = new THREE.WebGPURenderer({ antialias: !isPhone, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isPhone ? 1.0 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
await renderer.init();
watchGraphics(renderer);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x98bddf);
scene.fog = new THREE.Fog(0xbfd4e8, 52, 165);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.25, 260);
const initCamZ = isPhone ? 20.5 : 15.6;
function fitFacade(): void {
  camera.zoom = measuring ? 1 : Math.min(1, camera.aspect / 0.72);
  camera.updateProjectionMatrix();
}
fitFacade();
camera.position.set(isPhone ? -2.2 : -2.2, isPhone ? 4.4 : 3.65, initCamZ);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(-2.2, 2.3, -1.6);
controls.maxPolarAngle = Math.PI * 0.488;
controls.minDistance = 4;
controls.maxDistance = 60;
controls.update();

// Crisp sunlit golden-afternoon lighting (strong sunny side vs cool blue shade side!)
const sunDirVec = new THREE.Vector3(0.70, 0.56, 0.44).normalize();
const sun = new THREE.DirectionalLight(0xfff1d6, 3.1);
sun.position.copy(sunDirVec).multiplyScalar(42);
sun.castShadow = true;
sun.shadow.autoUpdate = false;
sun.shadow.needsUpdate = true;
sun.shadow.mapSize.set(isPhone ? 1024 : 2048, isPhone ? 1024 : 2048);
sun.shadow.camera.left = -24;
sun.shadow.camera.right = 24;
sun.shadow.camera.top = 18;
sun.shadow.camera.bottom = -14;
sun.shadow.camera.near = 6;
sun.shadow.camera.far = 90;
sun.shadow.bias = -0.0005;
scene.add(sun);

const hemi = new THREE.HemisphereLight(0x9fc7f0, 0x4c583c, 0.92);
scene.add(hemi);

// Bright atmospheric sky dome
const skyMat = new THREE.MeshBasicNodeMaterial();
skyMat.side = THREE.BackSide;
skyMat.depthWrite = false;
skyMat.lights = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(skyMat as any).colorNode = Fn(() => {
  const h = positionWorld.y.div(110.0).clamp(0.0, 1.0);
  const horizon = vec3(0.78, 0.85, 0.93);
  const zenith = vec3(0.20, 0.44, 0.78);
  return vec4(mix(horizon, zenith, pow(h, float(0.62))), 1.0);
})();
scene.add(new THREE.Mesh(new THREE.SphereGeometry(200, 24, 14), skyMat));

// ── Shared Weathering Uniform Packs (separate packs avoid WebGPU shared-uniform race across split scissor passes!) ──
const wx = createWeatheringUniforms();
const wxNew = createWeatheringUniforms();
const dualPairs: { mesh: THREE.Mesh; matNew: THREE.Material; matAged: THREE.Material }[] = [];
function makeDualWeathered(
  opts: Parameters<typeof makeWeatheredMaterial>[1],
  agedOpts?: Partial<Parameters<typeof makeWeatheredMaterial>[1]>,
): { matNew: THREE.MeshStandardNodeMaterial; matAged: THREE.MeshStandardNodeMaterial } {
  return {
    matNew: makeWeatheredMaterial(wxNew, opts),
    matAged: makeWeatheredMaterial(wx, agedOpts ? { ...opts, ...agedOpts } : opts),
  };
}
function trackDual(mesh: THREE.Mesh, pair: { matNew: THREE.Material; matAged: THREE.Material }): THREE.Mesh {
  dualPairs.push({ mesh, ...pair });
  return mesh;
}

// ── Procedural crisp base textures (brick courses, slate roof, timber planks, concrete) ──
function makeBrickTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c8bfb2'; g.fillRect(0, 0, 512, 512);
  const rows = 16, cols = 6, bw = 512 / cols, bh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const h = (r * 37 + (col + 4) * 73) % 19;
      g.fillStyle = `rgb(${154 + h}, ${74 + Math.floor(h * 0.6)}, ${56 + Math.floor(h * 0.5)})`;
      g.fillRect(col * bw + off + 3, r * bh + 3, bw - 6, bh - 6);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2.4, 1.4); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSlateTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#38424f'; g.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 12; r++) {
    const y = r * (256 / 12);
    for (let col = 0; col < 8; col++) {
      const v = 54 + ((r * 23 + col * 41) % 24);
      g.fillStyle = `rgb(${v},${v + 7},${v + 16})`;
      g.fillRect(col * 32 + (r % 2) * 16 + 1, y + 1, 30, 19);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeMeadowTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4e6936'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 14000; i++) {
    const x = (i * 97) % 512;
    const y = (i * 173 + Math.floor(i / 512) * 29) % 512;
    const d = ((i * 43) % 30) - 14;
    g.fillStyle = `rgb(${78 + d}, ${106 + d}, ${52 + Math.floor(d * 0.6)})`;
    g.fillRect(x, y, 4 + (i % 5), 4 + ((i * 3) % 4));
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(18, 18); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ── Ground Meadow, Gravel Approach Road & Stone-Lined Creek under Bridge ──
const groundMat = new THREE.MeshStandardMaterial({ map: makeMeadowTex(), roughness: 0.96 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const driveDual = makeDualWeathered({ recipeId: 'concrete', color: 0x9b9a94, phone: isPhone, groundY: 0, rustBandY: -99 });
const drive = trackDual(new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.08, 12.2), driveDual.matAged), driveDual);
drive.position.set(-2.2, 0.02, 3.6);
drive.receiveShadow = true;
scene.add(drive);

// Gravel lane segments connecting driveway onto both concrete bridge abutments
const gravelMat = new THREE.MeshStandardMaterial({ color: 0x7c7465, roughness: 0.98 });
for (const [lx, lw] of [[1.4, 6.2], [17.8, 9.6]] as [number, number][]) {
  const lane = new THREE.Mesh(new THREE.PlaneGeometry(lw, 3.8), gravelMat);
  lane.rotation.x = -Math.PI / 2;
  lane.position.set(lx, 0.015, -0.6);
  lane.receiveShadow = true;
  scene.add(lane);
}

// Shallow blue creek bed with mossy rock banks cutting under the truss bridge
const creekBed = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 54), new THREE.MeshStandardMaterial({ color: 0x5d574b, roughness: 0.96 }));
creekBed.rotation.x = -Math.PI / 2;
creekBed.position.set(8.2, 0.03, 0);
scene.add(creekBed);
const bankRockDual = makeDualWeathered({ recipeId: 'granite', color: 0x77746d, groundY: 0.05, susceptibility: { mossGain: 1.0, rustGain: 0 }, phone: isPhone });
for (let i = 0; i < 24; i++) {
  const side = i % 2 === 0 ? -1 : 1;
  const r = trackDual(new THREE.Mesh(new THREE.DodecahedronGeometry(0.45 + ((i * 19) % 5) * 0.14, 0), bankRockDual.matAged), bankRockDual);
  r.position.set(8.2 + side * (3.75 + ((i * 11) % 3) * 0.25), 0.12, -16 + i * 1.45);
  r.scale.set(1.2, 0.55, 1.0);
  r.rotation.set(i * 0.7, i * 1.3, 0);
  r.castShadow = true; r.receiveShadow = true;
  scene.add(r);
}
// Real engine oak & spruce trees (`createHyperTreeMaterial` — lush sunlit foliage, never black!)
const wxHyper = buildHyperTextureLibrary(isPhone ? 128 : 256, isPhone ? 128 : 256);
const wxOak = buildHyperSpeciesGeometry('oak', 0).lod[isPhone ? 2 : 1];
const wxSpruce = buildHyperSpeciesGeometry('spruce', 0).lod[isPhone ? 2 : 1];
const wxOakMat = createHyperTreeMaterial('oak', wxHyper, { sunDir: sunDirVec, sunColor: 0xfff0d4, sssStrength: 1.0, aoFloor: 0.54 });
const wxSpruceMat = createHyperTreeMaterial('spruce', wxHyper, { sunDir: sunDirVec, sunColor: 0xfff0d4, sssStrength: 0.95, aoFloor: 0.56 });
for (const [tx, tz, sc, ry, spruce] of [
  [-11.8, -5.5, 0.98, 0.4, false], [-13.5, 4.5, 0.9, 2.2, true], [16.5, -6.5, 1.05, 1.3, false],
  [17.5, 5.2, 0.92, 0.8, true], [4.6, -13.5, 1.12, 2.8, true], [13.5, -14.5, 0.96, 1.9, false],
  [-8.2, -13.5, 1.04, 0.6, true], [21.0, -1.0, 0.88, 3.1, false],
] as [number, number, number, number, boolean][]) {
  const tr = new THREE.Mesh(spruce ? wxSpruce : wxOak, spruce ? wxSpruceMat.material : wxOakMat.material);
  tr.position.set(tx, 0, tz); tr.scale.setScalar(sc); tr.rotation.y = ry;
  tr.castShadow = true;
  scene.add(tr);
}
// Low timber fence along the driveway edge
const fenceDual = makeDualWeathered({ recipeId: 'wood_old_planks', color: 0x7b634a, groundY: 0, rustBandY: -99, phone: isPhone });
for (let fz = -1.5; fz <= 8.5; fz += 2.5) {
  const post = trackDual(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.14), fenceDual.matAged), fenceDual);
  post.position.set(-7.1, 0.475, fz); scene.add(post);
}
const rail = trackDual(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 10.2), fenceDual.matAged), fenceDual);
rail.position.set(-7.1, 0.72, 3.5); scene.add(rail);
const water = new THREE.Mesh(
  new THREE.PlaneGeometry(6.8, 54),
  new THREE.MeshPhysicalMaterial({ color: 0x2e7594, roughness: 0.08, metalness: 0.12, transparent: true, opacity: 0.76 }),
);
water.rotation.x = -Math.PI / 2;
water.position.set(8.2, 0.12, 0);
scene.add(water);

// ── 1. BRICK HOUSE (x = -2.2, z = -2.6) — Split Line Cuts Straight Down the Front! ──
const houseGrp = new THREE.Group();
houseGrp.position.set(-2.2, 0, -2.6);
scene.add(houseGrp);

const brickDual = makeDualWeathered({
  recipeId: 'brick',
  color: 0xffffff,
  map: makeBrickTex(),
  dripLineY: 2.38, // streaks anchor cleanly beneath the upper window sills!
  sootOrigin: [-2.2 + 1.9, 6.2, -2.6 - 0.5],
  sootRadius: 3.1,
  susceptibility: { mossGain: 1.35, streakGain: 1.45, sootGain: 1.35, fadeGain: 1.0 },
  phone: isPhone,
});
const roofDual = makeDualWeathered({
  recipeId: 'concrete',
  color: 0xffffff,
  map: makeSlateTex(),
  sootOrigin: [-2.2 + 1.9, 5.2, -2.6 - 0.5],
  sootRadius: 4.0,
  susceptibility: { mossGain: 1.35, fadeGain: 1.0, sootGain: 1.35, rustGain: 0 },
  phone: isPhone,
});
const plinthDual = makeDualWeathered({
  recipeId: 'concrete',
  color: 0xa2a09a,
  susceptibility: { mossGain: 1.35, streakGain: 1.25, rustGain: 0 },
  phone: isPhone,
});
const trimDual = makeDualWeathered({
  recipeId: 'wood_painted',
  color: 0xebe6db,
  susceptibility: { fadeGain: 1.0, mossGain: 0.95, streakGain: 1.15, rustGain: 0 },
  phone: isPhone,
});
const doorDual = makeDualWeathered({ recipeId: 'wood_old_planks', color: 0x6f4024, phone: isPhone });
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x1c3248, roughness: 0.08, metalness: 0.4, reflectivity: 0.9 });

const hBase = trackDual(new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.55, 6.2), plinthDual.matAged), plinthDual);
hBase.position.y = 0.275; hBase.castShadow = true; hBase.receiveShadow = true;
houseGrp.add(hBase);

const hWalls = trackDual(new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.4, 5.8), brickDual.matAged), brickDual);
hWalls.position.y = 2.75; hWalls.castShadow = true; hWalls.receiveShadow = true;
houseGrp.add(hWalls);

// Gabled slate roof with overhanging eaves
const roofShape = new THREE.Shape();
roofShape.moveTo(-4.15, 0);
roofShape.lineTo(0, 2.35);
roofShape.lineTo(4.15, 0);
roofShape.closePath();
const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 6.7, bevelEnabled: false });
roofGeo.translate(0, 0, -3.35);
const roof = trackDual(new THREE.Mesh(roofGeo, roofDual.matAged), roofDual);
roof.position.y = 4.9; roof.castShadow = true; roof.receiveShadow = true;
houseGrp.add(roof);

// Brick chimney with dark flue + soot plume origin on roof slope (right = 65 yrs half!)
const chimney = trackDual(new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.3, 1.05), brickDual.matAged), brickDual);
chimney.position.set(1.9, 6.35, -0.5); chimney.castShadow = true; chimney.receiveShadow = true;
houseGrp.add(chimney);
const cap = trackDual(new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 1.25), plinthDual.matAged), plinthDual);
cap.position.set(1.9, 7.55, -0.5);
houseGrp.add(cap);

// Front door & protruding sill windows (rain streaks pour straight below sills!)
const door = trackDual(new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.15, 0.12), doorDual.matAged), doorDual);
door.position.set(0, 1.62, 2.91);
houseGrp.add(door);
const step = trackDual(new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 1.05), plinthDual.matAged), plinthDual);
step.position.set(0, 0.12, 3.35); step.receiveShadow = true;
houseGrp.add(step);
for (const wxPos of [-2.2, 2.2]) {
  for (const wyPos of [2.1, 3.8]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.08, 0.08), glassMat);
    win.position.set(wxPos, wyPos, 2.91);
    houseGrp.add(win);
    const frame = trackDual(new THREE.Mesh(new THREE.BoxGeometry(1.28, 1.20, 0.04), trimDual.matAged), trimDual);
    frame.position.set(wxPos, wyPos, 2.90);
    houseGrp.add(frame);
    const sill = trackDual(new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.12, 0.22), plinthDual.matAged), plinthDual);
    sill.position.set(wxPos, wyPos - 0.56, 2.97); sill.castShadow = true;
    houseGrp.add(sill);
    const barV = trackDual(new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.08, 0.06), trimDual.matAged), trimDual);
    barV.position.set(wxPos, wyPos, 2.94); houseGrp.add(barV);
    const barH = trackDual(new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.05, 0.06), trimDual.matAged), trimDual);
    barH.position.set(wxPos, wyPos, 2.94); houseGrp.add(barH);
  }
}
// Side windows facing the sun (sunny fade!) & opposite shaded wall (moss!)
for (const side of [-1, 1]) {
  for (const wz of [-1.2, 1.2]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 1.1), glassMat);
    win.position.set(side * 3.61, 2.8, wz);
    houseGrp.add(win);
    const sill = trackDual(new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.12, 1.32), plinthDual.matAged), plinthDual);
    sill.position.set(side * 3.67, 2.24, wz);
    houseGrp.add(sill);
  }
}

// ── 2. REAL JOB 151 CURVED SEDAN (x = -2.2, z = 4.6) — Split: New Gloss vs Dull Paint, Sill Rust & Flat Tire! ──
const carGrp = new THREE.Group();
carGrp.position.set(-2.2, 0.06, 4.6);
carGrp.rotation.y = Math.PI * 0.54;
scene.add(carGrp);

const carGen = buildVehicle('sedan', { paintHex: 0xc22a26, seed: 154 }, { look: 'realistic', lod: isPhone ? 'far' : 'near' });
const carGeo = new THREE.BufferGeometry();
carGeo.setAttribute('position', new THREE.BufferAttribute(carGen.body.positions, 3));
carGeo.setAttribute('normal', new THREE.BufferAttribute(carGen.body.normals, 3));
carGeo.setAttribute('color', new THREE.BufferAttribute(carGen.body.colors, 3));
carGeo.setIndex(new THREE.BufferAttribute(carGen.body.indices, 1));
const carBodyDual = makeDualWeathered(
  {
    recipeId: 'paint_metallic',
    color: 0xffffff,
    useVertexColors: true,
    groundY: 0.06,
    rustBandY: 0.48,
    sootOrigin: [-2.2 + 1.4, 0.35, 4.6 + 0.4],
    sootRadius: 1.5,
    susceptibility: { fadeGain: 1.0, rustGain: 1.0, dustGain: 0.95 },
    roughnessOverride: 0.14,
    metalnessOverride: 0.52,
    phone: isPhone,
  },
  {
    color: 0xd8a69e, // visibly chalky sun-faded clearcoat next to crisp showroom red on 0 yrs half!
    rustBandY: 0.62, // bold oxidized rust bleeding along lower sills, rockers & wheel wells!
    susceptibility: { fadeGain: 1.85, rustGain: 2.35, dustGain: 1.55, streakGain: 1.35 },
    roughnessOverride: 0.90, // dull oxidized paint on the 65-yr side!
    metalnessOverride: 0.04,
  },
);
const carMesh = trackDual(new THREE.Mesh(carGeo, carBodyDual.matAged), carBodyDual);
carMesh.castShadow = true; carMesh.receiveShadow = true;
carGrp.add(carMesh);
if (carGen.glass.triangleCount > 0) {
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.BufferAttribute(carGen.glass.positions, 3));
  cg.setAttribute('normal', new THREE.BufferAttribute(carGen.glass.normals, 3));
  cg.setIndex(new THREE.BufferAttribute(carGen.glass.indices, 1));
  carGrp.add(new THREE.Mesh(cg, new THREE.MeshPhysicalMaterial({ color: 0x0b1624, roughness: 0.06, metalness: 0.35, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide })));
}
// Visible deflated flat rubber tire & slumped alloy rim on the aged front-right axle (`carGen.metadata.axles[0]`)!
const frontAxle = carGen.metadata.axles[0];
const flatTireGrp = new THREE.Group();
flatTireGrp.position.set(frontAxle.halfTrack + 0.03, frontAxle.radius * 0.58, frontAxle.z);
const flatRubber = new THREE.Mesh(
  new THREE.CylinderGeometry(frontAxle.radius * 1.04, frontAxle.radius * 1.04, frontAxle.width * 1.15, 18),
  new THREE.MeshStandardMaterial({ color: 0x161618, roughness: 0.96 }),
);
flatRubber.rotation.z = Math.PI / 2;
flatRubber.scale.set(0.54, 1.0, 1.22); // visibly squashed flat along vertical axis!
const flatRim = new THREE.Mesh(
  new THREE.CylinderGeometry(frontAxle.radius * 0.56, frontAxle.radius * 0.56, frontAxle.width * 1.2, 14),
  new THREE.MeshStandardMaterial({ color: 0x8b7e72, roughness: 0.62, metalness: 0.45 }),
);
flatRim.rotation.z = Math.PI / 2;
flatRim.position.y = -0.02;
flatTireGrp.add(flatRubber, flatRim);
carGrp.add(flatTireGrp);

// ── 3. RIVETED STEEL TRUSS BRIDGE (x = 8.2, z = -0.6) — Bolt Rust Tears, Pier Moss & Deck Soot! ──
const bridgeGrp = new THREE.Group();
bridgeGrp.position.set(8.2, 0, -0.6);
scene.add(bridgeGrp);

const bridgeSteelDual = makeDualWeathered({
  recipeId: 'steel',
  color: 0x3b6e78, // crisp painted steel teal-slate at 0 yr -> rusty oxidized iron at 80 yr!
  rustBandY: 2.05, // rust bleeds downward from bolt gusset plates & bottom chord!
  sootOrigin: [8.2, 1.45, -0.6],
  sootRadius: 3.4,
  roughnessOverride: 0.36,
  metalnessOverride: 0.85,
  phone: isPhone,
});
const bridgeConcDual = makeDualWeathered({
  recipeId: 'concrete',
  color: 0xb6b4ac,
  dripLineY: 2.02, // streaks drip directly off the bridge deck slab!
  sootOrigin: [8.2, 1.35, -0.6],
  sootRadius: 3.6,
  susceptibility: { mossGain: 1.0, streakGain: 1.0, rustGain: 0 },
  phone: isPhone,
});
const bridgeDeckDual = makeDualWeathered({ recipeId: 'wood_old_planks', color: 0x876a4a, phone: isPhone });

// Concrete abutments & shaded creek piers
for (const side of [-1, 1]) {
  const pier = trackDual(new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.3, 5.2), bridgeConcDual.matAged), bridgeConcDual);
  pier.position.set(side * 4.5, 1.05, 0); pier.castShadow = true; pier.receiveShadow = true;
  bridgeGrp.add(pier);
  // Wing wall steps
  const ramp = trackDual(new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.75, 4.4), bridgeConcDual.matAged), bridgeConcDual);
  ramp.position.set(side * 6.4, 0.85, 0); ramp.receiveShadow = true;
  bridgeGrp.add(ramp);
}

// Timber & asphalt bridge deck
const deck = trackDual(new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.38, 4.4), bridgeDeckDual.matAged), bridgeDeckDual);
deck.position.set(0, 2.05, 0); deck.castShadow = true; deck.receiveShadow = true;
bridgeGrp.add(deck);

// Pratt steel side trusses with raised gusset plates & bolt heads!
const boltDual = makeDualWeathered({
  recipeId: 'steel',
  color: 0x4c5864,
  rustBandY: 2.1,
  susceptibility: { rustGain: 1.0 },
  phone: isPhone,
});
const boltGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.14, 6);
boltGeo.rotateX(Math.PI / 2);

for (const tz of [-2.12, 2.12]) {
  const botChord = trackDual(new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.28, 0.28), bridgeSteelDual.matAged), bridgeSteelDual);
  botChord.position.set(0, 2.02, tz); botChord.castShadow = true;
  bridgeGrp.add(botChord);
  const topChord = trackDual(new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.26, 0.26), bridgeSteelDual.matAged), bridgeSteelDual);
  topChord.position.set(0, 4.35, tz); topChord.castShadow = true;
  bridgeGrp.add(topChord);

  for (let i = -3; i <= 3; i++) {
    const px = i * 1.45;
    if (Math.abs(i) < 3) {
      const post = trackDual(new THREE.Mesh(new THREE.BoxGeometry(0.20, 2.35, 0.22), bridgeSteelDual.matAged), bridgeSteelDual);
      post.position.set(px, 3.18, tz); post.castShadow = true;
      bridgeGrp.add(post);
    }
    // Diagonal truss struts
    if (i < 3) {
      const d = trackDual(new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.82, 0.18), bridgeSteelDual.matAged), bridgeSteelDual);
      d.position.set(px + 0.725, 3.18, tz);
      d.rotation.z = i >= 0 ? 0.56 : -0.56;
      d.castShadow = true;
      bridgeGrp.add(d);
    }
    // Riveted gusset plate + bolts
    const gusset = trackDual(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.34), bridgeSteelDual.matAged), bridgeSteelDual);
    gusset.position.set(px, 2.12, tz);
    bridgeGrp.add(gusset);
    for (const bx of [-0.14, 0.14]) {
      const bolt = trackDual(new THREE.Mesh(boltGeo, boltDual.matAged), boltDual);
      bolt.position.set(px + bx, 2.12, tz + Math.sign(tz) * 0.18);
      bridgeGrp.add(bolt);
    }
  }
}
// Overhead steel portal cross-braces
for (const px of [-3.4, 0, 3.4]) {
  const beam = trackDual(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 4.4), bridgeSteelDual.matAged), bridgeSteelDual);
  beam.position.set(px, 4.35, 0); beam.castShadow = true;
  bridgeGrp.add(beam);
}

// ── UI Bindings ──
const ageSlider = document.getElementById('ageSlider') as HTMLInputElement;
const ageLbl = document.getElementById('ageLbl') as HTMLSpanElement;
const statsEl = document.getElementById('stats') as HTMLDivElement;
const btnRain = document.getElementById('btnRain') as HTMLButtonElement;
const btnPlay = document.getElementById('btnPlay') as HTMLButtonElement;

let lastAgedFlat = ageYears >= 25;
function applyState(): void {
  const p = computeWeatheringProfile(ageYears, climate, {
    rainWash: rainOverride ?? undefined,
    sunDir: [sunDirVec.x, sunDirVec.y, sunDirVec.z],
  });
  wx.applyProfile(p);
  const agedFlat = ageYears >= 25;
  if (agedFlat !== lastAgedFlat) {
    lastAgedFlat = agedFlat;
    sun.shadow.needsUpdate = true;
  }
  ageSlider.value = String(Math.round(ageYears));
  ageLbl.textContent = `${Math.round(ageYears)} yrs`;
  document.querySelectorAll('[data-age]').forEach((el) => {
    el.classList.toggle('on', Number((el as HTMLElement).dataset.age) === Math.round(ageYears));
  });
  document.querySelectorAll('[data-clim]').forEach((el) => {
    el.classList.toggle('on', (el as HTMLElement).dataset.clim === climate);
  });
  btnRain.textContent = rainOverride === null ? 'Rain Wash: Auto' : rainOverride > 0.5 ? 'Rain Wash: On' : 'Rain Wash: Dry';
  btnRain.className = rainOverride === 0 ? '' : 'on';
  statsEl.textContent =
    `streaks ${p.rainStreaks.toFixed(2)} · moss ${p.moss.toFixed(2)} · rust ${p.rust.toFixed(2)}\n` +
    `sunFade ${p.sunFade.toFixed(2)} · soot ${p.soot.toFixed(2)} · dust ${p.dust.toFixed(2)} (wash ${p.rainWash.toFixed(2)})`;
}

ageSlider.oninput = () => { autoPlay = false; btnPlay.className = ''; ageYears = Number(ageSlider.value); applyState(); };
document.querySelectorAll('[data-age]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => { autoPlay = false; btnPlay.className = ''; ageYears = Number((el as HTMLElement).dataset.age); applyState(); };
});
document.querySelectorAll('[data-clim]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => { climate = (el as HTMLElement).dataset.clim as WeatherClimate; applyState(); };
});
btnRain.onclick = () => {
  rainOverride = rainOverride === null ? 0.0 : rainOverride === 0.0 ? 1.0 : null;
  applyState();
};
btnPlay.onclick = () => {
  autoPlay = !autoPlay;
  btnPlay.className = autoPlay ? 'on' : '';
  btnPlay.textContent = autoPlay ? 'Pause' : 'Play: 0→80';
};

const CAM_PRESETS: Record<string, { p: [number, number, number]; t: [number, number, number] }> = {
  overview: { p: [-2.2, 3.65, 15.6], t: [-2.2, 2.3, -1.6] },
  house: { p: [-2.2, 3.4, 8.6], t: [-2.2, 2.8, -2.6] },
  car: { p: [2.2, 1.85, 8.4], t: [-2.2, 0.9, 4.6] },
  bridge: { p: [9.8, 3.4, 9.6], t: [8.2, 2.3, -0.6] },
  phone: { p: [-2.2, 4.4, 20.5], t: [-2.2, 2.3, -1.6] },
};
function setCam(id: string): void {
  const c = CAM_PRESETS[id] ?? CAM_PRESETS.overview;
  camera.position.set(...c.p);
  controls.target.set(...c.t);
  controls.update();
}
document.querySelectorAll('[data-cam]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => setCam((el as HTMLElement).dataset.cam || 'overview');
});

applyState();

// Crisp side-by-side split divider (`0 yrs` new on left vs live `ageYears` on right in opening frame!)
const splitLine = document.createElement('div');
splitLine.style.cssText = 'position:fixed;top:0;bottom:0;left:50%;width:2px;background:rgba(255,255,255,0.82);box-shadow:0 0 8px rgba(0,0,0,0.6);pointer-events:none;z-index:10;';
const splitLblL = document.createElement('div');
splitLblL.textContent = '0 yrs · New';
splitLblL.style.cssText = 'position:fixed;bottom:14px;right:calc(50% + 10px);padding:3px 8px;border-radius:4px;background:rgba(10,14,22,0.78);color:#e2e8f0;font:600 12px/1.2 system-ui,sans-serif;pointer-events:none;z-index:10;';
const splitLblR = document.createElement('div');
splitLblR.style.cssText = 'position:fixed;bottom:14px;left:calc(50% + 10px);padding:3px 8px;border-radius:4px;background:rgba(10,14,22,0.78);color:#fde68a;font:600 12px/1.2 system-ui,sans-serif;pointer-events:none;z-index:10;';
document.body.append(splitLine, splitLblL, splitLblR);

const profileNew = computeWeatheringProfile(0, climate, { rainWash: 0, sunDir: [sunDirVec.x, sunDirVec.y, sunDirVec.z] });
wxNew.applyProfile(profileNew);
function setSplitPass(aged: boolean): void {
  for (const p of dualPairs) p.mesh.material = aged ? p.matAged : p.matNew;
  const flat = aged && ageYears >= 25;
  flatTireGrp.visible = flat;
  carGrp.position.y = flat ? -0.025 : 0.06;
  carGrp.rotation.x = flat ? 0.032 : 0;
  carGrp.rotation.z = flat ? -0.048 : 0;
}
let frames = 0;
let lastNow = performance.now();
function tick(nowArg?: number): void {
  const now = measuring && nowArg !== undefined ? nowArg : performance.now();
  const dt = measuring ? 1 / 60 : Math.min(0.05, (now - lastNow) * 0.001);
  lastNow = now;
  if (autoPlay) {
    ageYears = (ageYears + dt * 11.5) % 81;
    applyState();
  }
  controls.update();
  const w = window.innerWidth, h = window.innerHeight;
  splitLine.style.display = splitView ? 'block' : 'none';
  splitLblL.style.display = splitView ? 'block' : 'none';
  splitLblR.style.display = splitView ? 'block' : 'none';
  splitLblR.textContent = `${Math.round(ageYears)} yrs · ${climate}`;
  if (splitView) {
    const mid = Math.floor(w * 0.5);
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, mid, h);
    setSplitPass(false);
    renderer.render(scene, camera);
    renderer.setScissor(mid, 0, w - mid, h);
    setSplitPass(true);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
  } else {
    setSplitPass(true);
    renderer.render(scene, camera);
  }
  frames++;
  (window as unknown as Record<string, unknown>).__wxFrames = frames;
  if (!measuring) requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  fitFacade();
  renderer.setSize(w, h);
});

const win = window as unknown as Record<string, unknown>;
win.__wxSet = (opts: Partial<{ age: number; climate: WeatherClimate; rainWash: number | null; cam: string; split: boolean }>) => {
  autoPlay = false;
  if (opts.age !== undefined) ageYears = opts.age;
  if (opts.climate !== undefined) climate = opts.climate;
  if (opts.rainWash !== undefined) rainOverride = opts.rainWash;
  if (opts.split !== undefined) splitView = opts.split;
  if (opts.cam) setCam(opts.cam);
  applyState();
};
win.__wxStats = () => computeWeatheringProfile(ageYears, climate, { rainWash: rainOverride ?? undefined });
win.__wxReady = true;
if (measuring) meter({ renderer })!(tick);
else requestAnimationFrame(tick);
