/**
 * Job 164 — One Walkable Evening Street Combining Jobs 154–158 (`examples/features/evening-street/`).
 *
 * Brings all five systems into ONE cohesive historic city block built from real engine pieces:
 *   - **154 Weathering:** small realistic running-bond brick (`~4.4×13.5/m`), rain streaks, damp moss,
 *     iron-cornice rust & dust layered on `materialsShelf` recipes.
 *   - **155 Deep Surfaces:** flat-topped staggered granite street setts (`cobbles`, ZERO ball heap!)
 *     + fine `16×8` recessed brick pilaster POM at zero extra triangles.
 *   - **156 Portals & Mirrors:** live `PortalSystem` gilded street mirror reflecting the bar & cars
 *     + live twilight coastal terrace doorway portal.
 *   - **157 Optical Glass:** enclosed warm `HARBOR BAR` interior room (walnut counter, brass footrail,
 *     stools, backlit bottle shelf with emerald/amber Beer-Lambert bottles, amber pendant lamps) seen
 *     through front leaded plate glass with **real screen-space refraction (`refractRT`)** bending the
 *     lights & room behind the glass!
 *   - **158 Film Camera:** `cameraOptics` post pass with subtle `kodak_500t` grain (`0.009`) and
 *     neutral warm-charcoal shadows (`[0.004, 0.002, -0.002]`, ZERO blue shadow tint!).
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  attribute, clamp, dot, float, Fn, fract, mix, normalize, pass, positionLocal, positionWorld,
  pow, screenUV, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { inSteps } from '../../../src/core/steps';
import { applyColourSpaceAndWb, kelvinWhiteBalanceGain } from '../../../src/webgpu/post/cameraOptics';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry } from '../../../src/webgpu/foliage/hyperTrees';
import { apartment } from '../../../src/experimental/buildings/city';
import { districtSteps } from '../../../src/experimental/buildings/district';
import { buildVehicle, type CloseMaterialRole, type VehicleMeshArrays } from '../../../src/experimental/vehicles';
import { computeWeatheringProfile, createWeatheringUniforms, makeWeatheredMaterial } from '../../../src/experimental/weathering';
import { createDeepSurfaceTextures, createDeepSurfaceUniforms, makeDeepSurfaceMaterial } from '../../../src/experimental/deepSurfaces';
import { PortalSystem } from '../../../src/experimental/portals';
import { createOpticalGlassUniforms, makeOpticalGlassMaterial } from '../../../src/experimental/glass';
import { FILM_STOCKS, type FilmStockId } from '../../../src/experimental/filmCamera';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type QualityTier = 'phone' | 'medium' | 'high' | 'ultra';

const params = new URLSearchParams(location.search);
let tier: QualityTier = (['phone', 'medium', 'high', 'ultra'].includes(params.get('tier') || '')
  ? params.get('tier')
  : Math.min(window.innerWidth, window.innerHeight) <= 520 ? 'phone' : 'high') as QualityTier;
let stockId: FilmStockId = (params.get('stock') === 'plain' || params.get('stock') === 'news_eng')
  ? (params.get('stock') as FilmStockId)
  : 'kodak_500t';
let ageYears = params.has('age') ? Number(params.get('age')) : 38;
const startView = params.get('view') || 'street';

const isPhoneTier = () => tier === 'phone';
const wSize = () => (isPhoneTier() ? 390 : window.innerWidth);
const hSize = () => (isPhoneTier() ? 844 : window.innerHeight);

const renderer = new THREE.WebGPURenderer({ antialias: !isPhoneTier(), powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NoToneMapping; // Managed by `cameraOptics` post pass!
renderer.shadowMap.enabled = tier === 'high' || tier === 'ultra';
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setPixelRatio(tier === 'ultra' ? Math.min(window.devicePixelRatio || 1, 2.0) : tier === 'high' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.0);
renderer.setSize(wSize(), hSize(), !isPhoneTier());
await renderer.init();
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x161923);
scene.fog = new THREE.FogExp2(0x1e1d22, 0.014);

const camera = new THREE.PerspectiveCamera(46, wSize() / hSize(), 0.15, 220);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;

const VIEWS: Record<string, { pos: [number, number, number]; tgt: [number, number, number] }> = {
  street: { pos: [1.6, 2.25, 14.2], tgt: [-1.2, 3.25, -8.0] },
  bar: { pos: [-4.4, 1.80, -1.6], tgt: [-12.4, 1.85, -5.2] },
  brick: { pos: [-3.8, 1.45, 3.6], tgt: [-8.6, 1.20, 0.4] },
  mirror: { pos: [1.8, 1.85, 0.2], tgt: [9.5, 1.9, -1.8] },
};
const setView = (name: string) => {
  const v = VIEWS[name] ?? VIEWS.street;
  camera.position.set(...v.pos);
  controls.target.set(...v.tgt);
  controls.update();
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.view === name));
};
setView(startView);

// ---- Evening twilight sky dome + subtle PMREM environment so clearcoat car paint gleams! ----
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
(skyMat as N).colorNode = Fn(() => {
  const d: N = normalize(positionLocal);
  const h: N = clamp(d.y, float(0.0), float(1.0));
  const hor: N = vec3(0.56, 0.34, 0.22);
  const mid: N = vec3(0.16, 0.17, 0.24);
  const zen: N = vec3(0.05, 0.06, 0.10);
  return mix(mix(hor, mid, smoothstep(float(0.0), float(0.26), h)), zen, pow(h, float(0.55)));
})() as N;
const skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(160, 24, 14), skyMat);
scene.add(skyDomeMesh);

// Quick twilight PMREM env scene so clearcoat metals/paint catch warm streetlamp & sky sheen!
const pmrem = new THREE.PMREMGenerator(renderer);
const envSc = new THREE.Scene();
envSc.background = new THREE.Color(0x282b3a);
const eWarm = new THREE.Mesh(new THREE.BoxGeometry(10, 3, 1), new THREE.MeshBasicMaterial({ color: 0xffc078 }));
eWarm.position.set(-10, 5, -6); eWarm.lookAt(0, 0, 0);
const eSky = new THREE.Mesh(new THREE.SphereGeometry(20, 12, 8), new THREE.MeshBasicMaterial({ color: 0x3b4860, side: THREE.BackSide }));
const eGlow = new THREE.Mesh(new THREE.BoxGeometry(14, 4, 1), new THREE.MeshBasicMaterial({ color: 0xe6b084 }));
eGlow.position.set(0, 3, -18);
envSc.add(eSky, eWarm, eGlow);
scene.environment = pmrem.fromScene(envSc, 0.04).texture;
pmrem.dispose();

// ---- Balanced evening street lighting (warm amber sodium streetlamps + gentle twilight skylight) ----
const hemi = new THREE.HemisphereLight(0x889ab2, 0x382c20, 0.56);
const keyMoon = new THREE.DirectionalLight(0xa8b4c8, 0.42);
keyMoon.position.set(18, 28, 22);
scene.add(hemi, keyMoon);

const streetLightCoords: [number, number][] = [[-5.6, 5.5], [5.6, 3.0], [-5.6, -12.5], [5.6, -14.0]];
const lampLights: THREE.PointLight[] = [];
for (let i = 0; i < streetLightCoords.length; i++) {
  const [lx, lz] = streetLightCoords[i];
  const pl = new THREE.PointLight(0xffb466, i < 2 ? 22 : 16, 20, 1.8);
  pl.position.set(lx + (lx < 0 ? 1.4 : -1.4), 5.6, lz);
  scene.add(pl);
  lampLights.push(pl);
}

// Warm golden interior pub lights inside the real HARBOR BAR room!
const barLight1 = new THREE.PointLight(0xffa947, 24, 14, 1.4);
barLight1.position.set(-12.2, 3.1, -6.5);
const barLight2 = new THREE.PointLight(0xffba63, 18, 12, 1.4);
barLight2.position.set(-14.0, 2.7, -3.5);
scene.add(barLight1, barLight2);

// ---- Shared procedural textures ----
function makeSmallBrickTex(repX = 4, repY = 4): THREE.CanvasTexture {
  // Realistic physical brick scale: `16` courses high × `8` bricks wide per tile -> small crisp bricks!
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8b8378'; g.fillRect(0, 0, 512, 512); // lime mortar
  let s = 3011;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  const rows = 24, cols = 12;
  const bh = 512 / rows, bw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const shade = rn();
      const red = Math.round(118 + shade * 48);
      const grn = Math.round(54 + shade * 24);
      const blu = Math.round(42 + shade * 18);
      g.fillStyle = `rgb(${red},${grn},${blu})`;
      g.fillRect(col * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      if (rn() > 0.72) {
        g.fillStyle = 'rgba(40,26,20,0.22)';
        g.fillRect(col * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSidewalkTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5c5b58'; g.fillRect(0, 0, 256, 256);
  let s = 8821;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const v = Math.round(88 + rn() * 20);
    g.fillStyle = `rgb(${v},${v - 1},${v - 3})`;
    g.fillRect(x * 128 + 2, y * 128 + 2, 124, 124);
  }
  for (let i = 0; i < 2000; i++) {
    g.fillStyle = rn() > 0.5 ? 'rgba(255,250,240,0.06)' : 'rgba(18,16,14,0.09)';
    g.fillRect(rn() * 256, rn() * 256, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 26);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSignTex(text: string, bg: string, fg: string, trim: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = trim; g.lineWidth = 8; g.strokeRect(10, 10, 492, 108);
  g.fillStyle = fg; g.font = 'bold 58px Georgia, serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- Job 154 Weathering + Job 155 Deep Surfaces uniforms ----
const weatherPack = createWeatheringUniforms();
weatherPack.applyProfile(computeWeatheringProfile(ageYears, 'temperate', { sunDir: [0.65, 0.52, 0.55] }));

const deepU = createDeepSurfaceUniforms(tier === 'phone' ? 'shade' : 'pom', 0.042);
deepU.uSunDir.value.set(0.35, 0.48, 0.80).normalize();
const cobblePack = createDeepSurfaceTextures('cobbles', 256); // Flat staggered granite setts!
const brickDeepPack = createDeepSurfaceTextures('brick', 256); // Realistic 16×8 kiln bricks!

// ---- 1. ROADWAY (Job 155 flat granite setts!) + CURBS + SIDEWALKS ----
const roadMat = makeDeepSurfaceMaterial(cobblePack, deepU, {
  repeat: [5, 22],
  depthScale: 0.032,
  ambient: [0.16, 0.14, 0.12],
});
const road = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 56), roadMat);
road.rotation.x = -Math.PI * 0.5;
road.position.set(0, 0.0, -3);
road.receiveShadow = true;
scene.add(road);

// Subtle wet puddle reflection patch outside the bar curb
const puddle = new THREE.Mesh(
  new THREE.CircleGeometry(1.75, 20),
  new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.08, metalness: 0.45, transparent: true, opacity: 0.55 }),
);
puddle.rotation.x = -Math.PI * 0.5;
puddle.scale.set(1.3, 0.72, 1);
puddle.position.set(-4.0, 0.015, -3.5);
scene.add(puddle);

// Crosswalk stripes at far T-junction
const stripeMat = new THREE.MeshStandardMaterial({ color: 0xbcb6aa, roughness: 0.85 });
for (let i = -4; i <= 4; i++) {
  const s = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.02, 2.4), stripeMat);
  s.position.set(i * 1.15, 0.012, -17.5);
  scene.add(s);
}

const walkMat = new THREE.MeshStandardMaterial({ map: makeSidewalkTex(), roughness: 0.82 });
const curbMat = makeWeatheredMaterial(weatherPack, { recipeId: 'granite', color: 0x7a766e, groundY: 0.0 });
for (const side of [-1, 1]) {
  const sw = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 56), walkMat);
  sw.position.set(side * 7.7, 0.08, -3);
  sw.receiveShadow = true;
  const curb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 56), curbMat);
  curb.position.set(side * 5.5, 0.09, -3);
  scene.add(sw, curb);
}

// Vintage streetlamp posts & warm emissive globes
const ironMat = makeWeatheredMaterial(weatherPack, { recipeId: 'steel', color: 0x26292e, rustBandY: 0.4, roughnessOverride: 0.48 });
const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd79a });
for (const [lx, lz] of streetLightCoords) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.11, 5.4, 10), ironMat);
  pole.position.set(lx, 2.86, lz);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.09, 0.09), ironMat);
  arm.position.set(lx + (lx < 0 ? 0.72 : -0.72), 5.5, lz);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.22, 10), ironMat);
  hood.position.set(lx + (lx < 0 ? 1.42 : -1.42), 5.42, lz);
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), bulbMat);
  globe.position.set(lx + (lx < 0 ? 1.42 : -1.42), 5.26, lz);
  scene.add(pole, arm, hood, globe);
}

// ---- 2. LEFT BLOCK: ENCLOSED `HARBOR BAR` ROOM + REFRACTING GLASS (157) + WEATHERED SMALL BRICK (154) ----
const smallBrickTex = makeSmallBrickTex(4, 3);
const weatheredBrickMat = makeWeatheredMaterial(weatherPack, {
  recipeId: 'brick',
  map: smallBrickTex,
  color: 0xffffff,
  groundY: 0.16,
  dripLineY: 8.6,
  rustBandY: 4.3,
  phone: isPhoneTier(),
});
const darkTimberMat = makeWeatheredMaterial(weatherPack, {
  recipeId: 'wood_painted',
  color: 0x243b30, // classic dark green painted pub facade woodwork
  groundY: 0.16,
  rustBandY: 0.2,
  roughnessOverride: 0.54,
});
const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a44a, metalness: 0.88, roughness: 0.26 });

// Real enclosed HARBOR BAR interior room (`x = -16.2..-9.6, z = -11.5..+1.5, y = 0.16..4.16`)
const barFloor = new THREE.Mesh(
  new THREE.BoxGeometry(6.8, 0.16, 13.0),
  new THREE.MeshStandardMaterial({ color: 0x4b3320, roughness: 0.62 }),
);
barFloor.position.set(-12.9, 0.08, -5.0);
const barCeil = new THREE.Mesh(
  new THREE.BoxGeometry(6.8, 0.2, 13.0),
  new THREE.MeshStandardMaterial({ color: 0x2b2017, roughness: 0.90 }),
);
barCeil.position.set(-12.9, 4.18, -5.0);
const barBackWall = new THREE.Mesh(
  new THREE.BoxGeometry(0.28, 4.2, 13.0),
  new THREE.MeshStandardMaterial({ map: makeSmallBrickTex(5, 2), color: 0xd8a888, roughness: 0.86 }),
);
barBackWall.position.set(-16.1, 2.2, -5.0);
const barSideN = new THREE.Mesh(new THREE.BoxGeometry(6.8, 4.2, 0.28), weatheredBrickMat);
barSideN.position.set(-12.9, 2.2, -11.4);
const barSideS = new THREE.Mesh(new THREE.BoxGeometry(6.8, 4.2, 0.28), weatheredBrickMat);
barSideS.position.set(-12.9, 2.2, 1.4);
scene.add(barFloor, barCeil, barBackWall, barSideN, barSideS);

// Walnut bar counter, brass footrail & backlit liquor shelf
const walnutMat = new THREE.MeshStandardMaterial({ color: 0x5c361e, roughness: 0.36 });
const counter = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.08, 9.2), walnutMat);
counter.position.set(-13.1, 0.70, -5.0);
const barTop = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.09, 9.4), new THREE.MeshStandardMaterial({ color: 0x3b2112, roughness: 0.22, metalness: 0.08 }));
barTop.position.set(-13.05, 1.28, -5.0);
const footRail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 9.0, 8), brassMat);
footRail.rotation.x = Math.PI * 0.5;
footRail.position.set(-12.35, 0.34, -5.0);
const shelfBack = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.1, 8.6), new THREE.MeshStandardMaterial({ color: 0x26180f, emissive: 0x8f561c, emissiveIntensity: 0.65, roughness: 0.7 }));
shelfBack.position.set(-15.75, 2.15, -5.0);
scene.add(counter, barTop, footRail, shelfBack);

// Warm pendant lamps + bottles inside the bar (visibly bent through the front glass!)
const pendantGlow = new THREE.MeshBasicMaterial({ color: 0xffe0a6 });
for (const pz of [-8.2, -5.0, -1.8]) {
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.25, 6), ironMat);
  cord.position.set(-12.7, 3.55, pz);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0x2b5038, roughness: 0.4, side: THREE.DoubleSide }));
  shade.position.set(-12.7, 2.86, pz);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), pendantGlow);
  bulb.position.set(-12.7, 2.74, pz);
  // Bar stool along front of counter
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 0.76, 8), ironMat);
  leg.position.set(-11.85, 0.54, pz);
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.21, 0.08, 12), new THREE.MeshStandardMaterial({ color: 0x7a251c, roughness: 0.62 }));
  seat.position.set(-11.85, 0.96, pz);
  scene.add(cord, shade, bulb, leg, seat);
}

// Beer-Lambert glass bottles (`clear_soda` & `amber_bottle`) on backlit shelf!
const glassU = createOpticalGlassUniforms();
glassU.uSunDir.value.set(0.45, 0.42, 0.78).normalize();
const sodaBottleMat = makeOpticalGlassMaterial('clear_soda', glassU, { thickness: 1.5, isDoubleSide: true });
const amberBottleMat = makeOpticalGlassMaterial('amber_bottle', glassU, { thickness: 1.4, isDoubleSide: true });
const bottleGeo = new THREE.CylinderGeometry(0.07, 0.09, 0.42, 10);
for (let i = 0; i < 12; i++) {
  const b = new THREE.Mesh(bottleGeo, i % 2 === 0 ? amberBottleMat : sodaBottleMat);
  b.position.set(-15.35, i % 3 === 0 ? 1.52 : 2.15, -8.4 + i * 0.62);
  scene.add(b);
}

// Front facade timber framing + brick piers + upper weathered brick stories (`x = -9.6`)
const upperWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 8.2, 13.0), weatheredBrickMat);
upperWall.position.set(-9.75, 8.3, -5.0);
upperWall.castShadow = upperWall.receiveShadow = true;
const barBasePlinth = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.92, 12.8), darkTimberMat);
barBasePlinth.position.set(-9.65, 0.62, -5.0);
const barFascia = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.78, 13.0), darkTimberMat);
barFascia.position.set(-9.60, 4.18, -5.0);
const cornice = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.34, 13.2), ironMat);
cornice.position.set(-9.42, 12.45, -5.0);
scene.add(upperWall, barBasePlinth, barFascia, cornice);

// Illuminated `HARBOR BAR` sign above storefront
const barSign = new THREE.Mesh(
  new THREE.BoxGeometry(0.14, 0.72, 4.4),
  new THREE.MeshBasicMaterial({ map: makeSignTex('HARBOR BAR', '#183328', '#ffdfa0', '#c89b44') }),
);
barSign.position.set(-9.32, 4.18, -5.0);
scene.add(barSign);

// Recessed POM `16×8` deep-surface brick pilaster right beside the bar door (`Job 155` showcase!)
const pilasterMat = makeDeepSurfaceMaterial(brickDeepPack, deepU, {
  repeat: [0.9, 2.2],
  depthScale: 0.044,
  ambient: [0.16, 0.14, 0.12],
});
const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.48, 4.1, 1.45), pilasterMat);
pilaster.position.set(-9.50, 2.2, 0.72);
scene.add(pilaster);
for (const pz of [-10.8, -4.8]) {
  const pier = new THREE.Mesh(new THREE.BoxGeometry(0.46, 4.1, 0.9), weatheredBrickMat);
  pier.position.set(-9.60, 2.2, pz);
  scene.add(pier);
}

// Warm upstairs apartment windows on the weathered brick upper facade
const winLitMat = new THREE.MeshStandardMaterial({ color: 0xffd188, emissive: 0xd98e3b, emissiveIntensity: 0.65, roughness: 0.25 });
const winDarkMat = new THREE.MeshStandardMaterial({ color: 0x1c2530, roughness: 0.16, metalness: 0.4 });
for (const wy of [6.3, 9.6]) {
  for (const wz of [-8.8, -6.2, -3.6, -1.0]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.05, 1.25), darkTimberMat);
    frame.position.set(-9.48, wy, wz);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.72, 0.96), (wy + wz) % 3 === 0 ? winDarkMat : winLitMat);
    pane.position.set(-9.44, wy, wz);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 1.42), curbMat);
    sill.position.set(-9.40, wy - 1.04, wz);
    scene.add(frame, pane, sill);
  }
}

// **REAL SCREEN-SPACE REFRACTING `HARBOR BAR` FRONT GLASS PANES (`refractRT`)!**
let refractSize = tier === 'ultra' ? 1024 : tier === 'high' ? 640 : tier === 'medium' ? 512 : 256;
let refractRT = new THREE.RenderTarget(refractSize, refractSize, {
  depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
});
const barGlassMat = makeOpticalGlassMaterial('clear_soda', glassU, {
  thickness: 1.5,
  isDoubleSide: true,
  refractTex: refractRT.texture,
  refractStrength: 0.011,
  refractChroma: 0.0022,
});
const barPanes: THREE.Mesh[] = [];
for (const [pz, pw] of [[-7.8, 5.1], [-2.0, 4.4]] as [number, number][]) {
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(pw, 2.86, 1, 1), barGlassMat);
  pane.rotation.y = Math.PI * 0.5;
  pane.position.set(-9.50, 2.48, pz);
  scene.add(pane);
  barPanes.push(pane);
  // Crisp thin horizontal mullion rail
  const mul = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, pw), darkTimberMat);
  mul.position.set(-9.47, 2.45, pz);
  scene.add(mul);
}

// ---- 3. REAL `feat/buildings-4` CONTEXT BLOCKS closing left, right & far T-junction (tinted for evening!) ----
const contextDist = await inSteps(districtSteps([
  { building: apartment({ kind: 'brick', seed: 23, floors: 4, width: 13.0, depth: 11.0, bays: 5 }), x: -15.5, z: -18.5, turn: Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 19, floors: 3, width: 12.0, depth: 10.0, bays: 4 }), x: -14.8, z: 7.6, turn: Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 41, floors: 3, width: 14.0, depth: 11.0, bays: 5 }), x: 15.5, z: -12.0, turn: -Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 77, floors: 3, width: 18.0, depth: 12.0, bays: 6 }), x: 0.0, z: -30.5, turn: 0 },
]));
contextDist.update(camera, 0);
const ctxMat = contextDist.mesh.material as THREE.MeshStandardMaterial;
if (ctxMat?.color) ctxMat.color.setHex(0x6c6e78); // ground distant facade into moody evening light so HARBOR BAR leads the eye!
scene.add(contextDist.mesh);

// Right sidewalk shopfront bay hosting Job 156 live `PortalSystem` Mirror & Twilight Doorway!
const shopWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.8, 12.0), weatheredBrickMat);
shopWall.position.set(9.75, 2.55, -1.0);
const shopSign = new THREE.Mesh(
  new THREE.BoxGeometry(0.14, 0.65, 4.2),
  new THREE.MeshBasicMaterial({ map: makeSignTex('MIRROR & CO.', '#2b2433', '#f7e6c4', '#b8945e') }),
);
shopSign.position.set(9.35, 4.25, -3.6);
scene.add(shopWall, shopSign);

// **Job 156 live `PortalSystem` (1) Gilded Street Mirror + (2) Twilight Coastal Doorway**
// Place planes cleanly IN FRONT (`x = 9.42`) of their backing frames (`x = 9.50`) so frames never occlude them!
const portals = new PortalSystem(isPhoneTier() ? 'phone' : 'high');
const mirrorPlaneMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const mirrorMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.45, 2.75), mirrorPlaneMat);
mirrorMesh.rotation.y = -Math.PI * 0.5;
mirrorMesh.position.set(9.41, 1.85, -3.8);
const mFrame = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.02, 2.76), brassMat);
mFrame.position.set(9.49, 1.85, -3.8);
scene.add(mFrame, mirrorMesh);

// Mini distant coastal terrace scene visible INSIDE the live portal doorway!
const portalScene = new THREE.Scene();
portalScene.background = new THREE.Color(0x162b4d);
const pSky = new THREE.Mesh(new THREE.SphereGeometry(40, 16, 10), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, lights: false }));
(pSky.material as N).colorNode = Fn(() => mix(vec3(0.95, 0.54, 0.28), vec3(0.08, 0.16, 0.38), smoothstep(float(-1.0), float(12.0), positionWorld.y)))() as N;
const pDeck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.3, 10), new THREE.MeshStandardMaterial({ color: 0x8b6e50, roughness: 0.72 }));
pDeck.position.set(0, 0, -4);
const pSea = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), new THREE.MeshBasicMaterial({ color: 0x102845 }));
pSea.rotation.x = -Math.PI * 0.5; pSea.position.set(0, -0.35, -18);
const pRail = new THREE.Mesh(new THREE.BoxGeometry(10, 0.85, 0.16), new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.65 }));
pRail.position.set(0, 0.55, -8.5);
const pLanternMat = new THREE.MeshBasicMaterial({ color: 0xffd184 });
for (const lx of [-2.4, 0.0, 2.4]) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6), new THREE.MeshStandardMaterial({ color: 0x242830 }));
  post.position.set(lx, 1.25, -8.5);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), pLanternMat);
  bulb.position.set(lx, 2.02, -8.5);
  portalScene.add(post, bulb);
}
const pSun = new THREE.Mesh(new THREE.CircleGeometry(1.6, 18), new THREE.MeshBasicMaterial({ color: 0xffc478 }));
pSun.position.set(0, 2.2, -26);
portalScene.add(pSky, pDeck, pSea, pRail, pSun, new THREE.HemisphereLight(0xffcf9a, 0x182b48, 1.45));
const portalCam = new THREE.PerspectiveCamera(50, 1.8 / 2.75, 0.2, 60);
portalCam.position.set(0, 1.75, -0.8);
portalCam.lookAt(0, 1.35, -12);

const doorPlaneMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const doorMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.82, 2.75), doorPlaneMat);
doorMesh.rotation.y = -Math.PI * 0.5;
doorMesh.position.set(9.41, 1.65, 1.6);
const dFrame = new THREE.Mesh(new THREE.BoxGeometry(0.10, 3.04, 2.12), darkTimberMat);
dFrame.position.set(9.49, 1.65, 1.6);
scene.add(dFrame, doorMesh);

const reflectCam = new THREE.PerspectiveCamera(58, 1, 0.25, 120);

// ---- 4. HERO PARKED VEHICLES (`Job 159 / 165` `buildVehicle`, close B-spline on High/Ultra!) ----
const CLOSE_MATS: Record<CloseMaterialRole, THREE.Material> = {
  paint: new THREE.MeshPhysicalMaterial({ color: 0x3b6388, metalness: 0.42, roughness: 0.26, clearcoat: 1.0, clearcoatRoughness: 0.08 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.62 }),
  satin: new THREE.MeshStandardMaterial({ color: 0x3b424c, metalness: 0.35, roughness: 0.44 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xe6ecf2, metalness: 0.96, roughness: 0.14 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.88 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x151719, roughness: 0.90 }),
  alloy: new THREE.MeshStandardMaterial({ color: 0xc2c8d0, metalness: 0.88, roughness: 0.24 }),
  disc: new THREE.MeshStandardMaterial({ color: 0x808790, metalness: 0.85, roughness: 0.34 }),
  caliper: new THREE.MeshStandardMaterial({ color: 0xb22828, metalness: 0.45, roughness: 0.38 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x1f2d38, roughness: 0.06, metalness: 0.1, clearcoat: 1.0, transparent: true, opacity: 0.72 }),
  glassdark: new THREE.MeshPhysicalMaterial({ color: 0x101820, roughness: 0.08, clearcoat: 1.0 }),
  lens: new THREE.MeshStandardMaterial({ color: 0xeef4fa, roughness: 0.08, transparent: true, opacity: 0.45 }),
  lensred: new THREE.MeshStandardMaterial({ color: 0xa8161a, roughness: 0.12 }),
  led: new THREE.MeshBasicMaterial({ color: 0xffeed0 }),
  lowbeam: new THREE.MeshBasicMaterial({ color: 0xfff0cc }),
  tail: new THREE.MeshBasicMaterial({ color: 0xff281c }),
  amber: new THREE.MeshBasicMaterial({ color: 0xff9a1c }),
  mirror: new THREE.MeshStandardMaterial({ color: 0xeef2f6, metalness: 1.0, roughness: 0.05 }),
  plate: new THREE.MeshStandardMaterial({ color: 0xe6e4da, roughness: 0.55 }),
  interior: new THREE.MeshStandardMaterial({ color: 0x222020, roughness: 0.90 }),
};

function makeGeoFromArrays(a: VehicleMeshArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normals, 3));
  if (a.colors) g.setAttribute('color', new THREE.BufferAttribute(a.colors, 3));
  g.setIndex(new THREE.BufferAttribute(a.indices, 1));
  return g;
}

const sedanGroup = new THREE.Group();
const suvGroup = new THREE.Group();
const sedanNearBuilt = buildVehicle('sedan', { seed: 12, paintHex: 0x2e4c6b }, { lod: 'near' });
const sedanNearMesh = new THREE.Mesh(makeGeoFromArrays(sedanNearBuilt.combined), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.42 }));
sedanNearMesh.castShadow = sedanNearMesh.receiveShadow = true;

const sedanCloseBuilt = buildVehicle('sedan', { seed: 12, paintHex: 0x2e4c6b }, { lod: 'close' });
const sedanCloseSub = new THREE.Group();
if (sedanCloseBuilt.closeParts) {
  for (const [role, arr] of Object.entries(sedanCloseBuilt.closeParts)) {
    if (!arr) continue;
    const m = new THREE.Mesh(makeGeoFromArrays(arr), CLOSE_MATS[role as CloseMaterialRole]);
    m.castShadow = m.receiveShadow = true;
    sedanCloseSub.add(m);
  }
}
sedanGroup.add(sedanNearMesh, sedanCloseSub);
sedanGroup.position.set(-3.4, 0.0, -3.5);
scene.add(sedanGroup);

const suvBuilt = buildVehicle('suv', { seed: 28, paintHex: 0x3b4942 }, { lod: 'near' });
const suvMesh = new THREE.Mesh(makeGeoFromArrays(suvBuilt.combined), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.38 }));
suvGroup.add(suvMesh);
suvGroup.position.set(3.4, 0.0, -11.5);
suvGroup.rotation.y = Math.PI;
scene.add(suvGroup);

// Sync close/near LOD by tier
const syncCarLod = () => {
  const useClose = tier === 'high' || tier === 'ultra';
  sedanCloseSub.visible = useClose;
  sedanNearMesh.visible = !useClose;
};
syncCarLod();

// ---- 5. REAL `hyperTrees` STREET PLANTERS (`oak`, `maple`) ----
const treeLib = buildHyperTextureLibrary(256, 256);
const oakGeo = buildHyperSpeciesGeometry('oak', 0);
const mapleGeo = buildHyperSpeciesGeometry('maple', 0);
const treeMeshes: { m: THREE.Mesh; sp: 'oak' | 'maple' }[] = [];
for (const [tx, tz, sp] of [[-7.6, 5.2, 'oak'], [7.2, -9.2, 'maple'], [-7.9, -15.2, 'oak']] as [number, number, 'oak' | 'maple'][]) {
  const curbBox = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.34, 1.7), curbMat);
  curbBox.position.set(tx, 0.24, tz);
  scene.add(curbBox);
  const aFol: N = attribute('aFoliage', 'vec4');
  const vUV: N = uv();
  const tMat = new THREE.MeshLambertNodeMaterial({ vertexColors: false, side: THREE.DoubleSide });
  const leafM: N = aFol.x;
  const bS: N = texture(treeLib.bark[sp].albedo, vUV);
  const lS: N = texture(treeLib.foliage[sp].albedo, vUV);
  tMat.colorNode = mix(bS.rgb.mul(float(1.1)), lS.rgb.mul(float(1.65)).add(vec3(0.02, 0.03, 0.01)), leafM).mul(mix(float(0.62), float(1.05), aFol.w)) as N;
  tMat.alphaTestNode = float(0.36);
  tMat.opacityNode = mix(float(1.0), lS.a, leafM) as N;
  const tm = new THREE.Mesh(sp === 'oak' ? oakGeo.lod[1] : mapleGeo.lod[1], tMat);
  tm.position.set(tx, 0.28, tz);
  tm.scale.setScalar(0.72);
  scene.add(tm);
  treeMeshes.push({ m: tm, sp });
}

// ---- 6. `Job 158` FILM CAMERA POST (`cameraOptics.ts` — SUBTLE grain + ZERO blue shadows!) ----
const postProcessing = new THREE.PostProcessing(renderer);
const scenePass = pass(scene, camera);
const uContrast = uniform(FILM_STOCKS[stockId].contrast);
const uSat = uniform(FILM_STOCKS[stockId].saturation);
const uGrain = uniform(FILM_STOCKS[stockId].grain);
const uVig = uniform(FILM_STOCKS[stockId].vignette);
const uLetter = uniform(FILM_STOCKS[stockId].letterbox);
const uShadowT = uniform(new THREE.Vector3(...FILM_STOCKS[stockId].shadowTint));
const uHighT = uniform(new THREE.Vector3(...FILM_STOCKS[stockId].highlightTint));
const uWbGain = uniform(new THREE.Vector3(...kelvinWhiteBalanceGain(FILM_STOCKS[stockId].kelvin)));
const uTime = uniform(0);

const applyFilmStock = (id: FilmStockId) => {
  stockId = id;
  const s = FILM_STOCKS[id];
  uContrast.value = s.contrast;
  uSat.value = s.saturation;
  uGrain.value = s.grain;
  uVig.value = s.vignette;
  uLetter.value = s.letterbox;
  uShadowT.value.set(...s.shadowTint);
  uHighT.value.set(...s.highlightTint);
  uWbGain.value.set(...kelvinWhiteBalanceGain(s.kelvin));
  document.querySelectorAll('#stocks button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.stock === id));
};
applyFilmStock(stockId);

postProcessing.outputNode = Fn(() => {
  const sUv: N = screenUV;
  const raw: N = scenePass.getTextureNode('output').rgb;
  // Soft filmic tone curve + white balance from `src/webgpu/post/cameraOptics.ts`!
  const balanced: N = applyColourSpaceAndWb(raw.mul(float(1.05)), uWbGain, 2);
  const graded: N = balanced.sub(float(0.5)).mul(uContrast).add(float(0.5)).max(float(0.0));
  const luma: N = dot(graded, vec3(0.2126, 0.7152, 0.0722));
  const satCol: N = mix(vec3(luma, luma, luma), graded, uSat);
  // Fixed neutral warm-charcoal shadows (`uShadowT` has NO blue cast!) + subtle warm highlights
  const tinted: N = satCol
    .add(uShadowT.mul(float(1.0).sub(smoothstep(float(0.0), float(0.45), luma))))
    .add(uHighT.mul(smoothstep(float(0.55), float(1.0), luma)));
  // Subtle organic animated film grain (`0.009` on 35mm!)
  const gNoise: N = fract(sin(dot(sUv.mul(vec2(127.1, 311.7)).add(uTime.mul(13.7)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
  const withGrain: N = clamp(tinted.add(gNoise.mul(uGrain)), float(0.0), float(1.0));
  // Soft optical vignette
  const vd: N = sUv.sub(vec2(0.5, 0.5)).length();
  const vig: N = float(1.0).sub(smoothstep(float(0.45), float(0.95), vd).mul(uVig));
  const frame: N = withGrain.mul(vig);
  // Subtle letterbox bars only on 35mm mode
  const inBar: N = smoothstep(uLetter, uLetter.add(0.006), sUv.y).mul(smoothstep(uLetter, uLetter.add(0.006), float(1.0).sub(sUv.y)));
  return vec4(frame.mul(mix(float(1.0), inBar, smoothstep(float(0.01), float(0.04), uLetter))), 1.0);
})() as N;

// ---- Tier switcher & real cost telemetry ----
const applyTier = (next: QualityTier) => {
  tier = next;
  const pr = tier === 'ultra' ? Math.min(window.devicePixelRatio || 1, 2.0) : tier === 'high' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.0;
  renderer.setPixelRatio(pr);
  renderer.setSize(wSize(), hSize(), !isPhoneTier());
  camera.aspect = wSize() / hSize();
  camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = tier === 'high' || tier === 'ultra';
  deepU.setMode(tier === 'phone' ? 'shade' : 'pom');
  portals.setTier(tier === 'phone' ? 'phone' : 'high');
  const nextRefr = tier === 'ultra' ? 1024 : tier === 'high' ? 640 : tier === 'medium' ? 512 : 256;
  if (nextRefr !== refractSize) {
    refractSize = nextRefr;
    refractRT.setSize(refractSize, refractSize);
  }
  const treeLodIdx = tier === 'ultra' ? 0 : tier === 'phone' ? 2 : 1;
  for (const tm of treeMeshes) tm.m.geometry = (tm.sp === 'oak' ? oakGeo : mapleGeo).lod[treeLodIdx];
  syncCarLod();
  document.querySelectorAll('#tiers button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.tier === tier));
};

// ---- Walkable WASD / Arrow controls ----
const keys = new Set<string>();
window.addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
document.querySelectorAll('#views button').forEach((b) => ((b as HTMLElement).onclick = () => setView((b as HTMLElement).dataset.view!)));
document.querySelectorAll('#stocks button').forEach((b) => ((b as HTMLElement).onclick = () => applyFilmStock((b as HTMLElement).dataset.stock as FilmStockId)));
document.querySelectorAll('#tiers button').forEach((b) => ((b as HTMLElement).onclick = () => applyTier((b as HTMLElement).dataset.tier as QualityTier)));
const ageSlider = document.getElementById('ageSlider') as HTMLInputElement;
const ageVal = document.getElementById('ageVal')!;
ageSlider.oninput = () => {
  ageYears = Number(ageSlider.value);
  ageVal.textContent = `${ageYears} yr`;
  weatherPack.applyProfile(computeWeatheringProfile(ageYears, 'temperate', { sunDir: [0.65, 0.52, 0.55] }));
};

const statsEl = document.getElementById('stats')!;
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
let frames = 0, lastMs = performance.now(), emaMs = 16.7;

function updateMirrorCamera(): void {
  const mPos = mirrorMesh.position;
  reflectCam.position.set(2 * mPos.x - camera.position.x, camera.position.y, camera.position.z);
  const dx = controls.target.x - camera.position.x;
  const dy = controls.target.y - camera.position.y;
  const dz = controls.target.z - camera.position.z;
  reflectCam.lookAt(reflectCam.position.x - dx, reflectCam.position.y + dy, reflectCam.position.z + dz);
  reflectCam.updateMatrixWorld();
}

function loop(): void {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  const frameMs = now - lastMs;
  lastMs = now;
  emaMs = emaMs * 0.90 + frameMs * 0.10;
  uTime.value = now * 0.001;

  // Walkable WASD movement along the evening street!
  const moveSpd = 6.0 * dt;
  camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  right.crossVectors(fwd, up).normalize();
  if (keys.has('w') || keys.has('arrowup')) { camera.position.addScaledVector(fwd, moveSpd); controls.target.addScaledVector(fwd, moveSpd); }
  if (keys.has('s') || keys.has('arrowdown')) { camera.position.addScaledVector(fwd, -moveSpd); controls.target.addScaledVector(fwd, -moveSpd); }
  if (keys.has('a') || keys.has('arrowleft')) { camera.position.addScaledVector(right, -moveSpd); controls.target.addScaledVector(right, -moveSpd); }
  if (keys.has('d') || keys.has('arrowright')) { camera.position.addScaledVector(right, moveSpd); controls.target.addScaledVector(right, moveSpd); }
  controls.update();

  // 1. Render live `PortalSystem` (gilded mirror + twilight coastal doorway)
  updateMirrorCamera();
  const pStats = portals.renderAll(renderer, [
    {
      desc: { id: 'mirror', kind: 'mirror', screenFraction: 0.14, distance: camera.position.distanceTo(mirrorMesh.position), visible: true },
      scene,
      camera: reflectCam,
      hide: [mirrorMesh, ...barPanes],
      onTexture: (tex) => { mirrorPlaneMat.map = tex; mirrorPlaneMat.needsUpdate = true; },
    },
    {
      desc: { id: 'door', kind: 'door', screenFraction: 0.12, distance: camera.position.distanceTo(doorMesh.position), visible: true },
      scene: portalScene,
      camera: portalCam,
      onTexture: (tex) => { doorPlaneMat.map = tex; doorPlaneMat.needsUpdate = true; },
    },
  ], Math.max(wSize(), hSize()), true);

  // 2. Capture opaque scene backdrop (`refractRT`) with bar glass hidden for true refraction bending!
  const prevRT = renderer.getRenderTarget();
  barPanes.forEach((p) => { p.visible = false; });
  renderer.setRenderTarget(refractRT);
  renderer.clear(true, true, false);
  renderer.render(scene, camera);
  renderer.setRenderTarget(prevRT);
  barPanes.forEach((p) => { p.visible = true; });

  // 3. Final composited frame through `cameraOptics` (`kodak_500t` subtle grain + neutral shadows!)
  postProcessing.render();
  frames++;

  const draws = renderer.info.render.calls;
  const tris = renderer.info.render.triangles;
  statsEl.textContent =
    `tier: ${tier.toUpperCase()} · stock: ${FILM_STOCKS[stockId].label} (grain ${FILM_STOCKS[stockId].grain})\n` +
    `frame: ${emaMs.toFixed(1)} ms · draws: ${draws} · tris: ${tris.toLocaleString()}\n` +
    `portals drawn: ${pStats.drawnThisFrame} · refractRT: ${refractSize}px`;

  (window as unknown as Record<string, unknown>).__evening = {
    frames,
    tier,
    stockId,
    draws,
    tris,
    emaMs,
    refractSize,
    portalsDrawn: pStats.drawnThisFrame,
    setView,
    setTier: applyTier,
    setStock: applyFilmStock,
    setAge: (y: number) => {
      ageYears = y; ageSlider.value = String(y); ageVal.textContent = `${y} yr`;
      weatherPack.applyProfile(computeWeatheringProfile(y, 'temperate', { sunDir: [0.65, 0.52, 0.55] }));
    },
    stats: () => statsEl.textContent,
  };
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
