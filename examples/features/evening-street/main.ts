import { measuring, meter } from '../compare/measure';
/**
 * Walkable blue-hour evening street feature page (`examples/features/evening-street/`).
 *
 * Combines weathered historic masonry, recessed brick & granite-sett parallax shading, real planar
 * wet-pavement reflections, a street mirror & coastal doorway portal, refracting pub window glass,
 * procedural trees/vehicles/context buildings, and a subtle AgX film finish through `THREE.RenderPipeline`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  abs, cameraPosition, clamp, dFdx, dFdy, dot, float, Fn, fract, If, Loop, max, mix,
  normalWorld, normalize, pass, positionLocal, positionWorld, pow,
  renderOutput, screenUV, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { inSteps } from '../../../src/core/steps';
import { applyColourSpaceAndWb, kelvinWhiteBalanceGain } from '../../../src/webgpu/post/cameraOptics';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry, createHyperTreeMaterial } from '../../../src/webgpu/foliage/hyperTrees';
import { apartment } from '../../../src/experimental/buildings/city';
import { districtSteps } from '../../../src/experimental/buildings/district';
import { buildVehicle, type CloseMaterialRole, type VehicleMeshArrays } from '../../../src/experimental/vehicles';
import { computeWeatheringProfile, createWeatheringUniforms, makeWeatheredMaterial } from '../../../src/experimental/weathering';
import {
  createDeepSurfaceTextures, createDeepSurfaceUniforms, makeDeepSurfaceMaterial, type DeepSurfacePack,
} from '../../../src/experimental/deepSurfaces';
import { PortalSystem } from '../../../src/experimental/portals';
import { createOpticalGlassUniforms, makeOpticalGlassMaterial } from '../../../src/experimental/glass';
import { watchGraphics } from '../graphicsStopped';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type DetailLevel = 'phone' | 'balanced' | 'detailed';
type LookMode = 'warm' | 'clean';

const params = new URLSearchParams(location.search);
const legacyDetail = (raw: string | null): DetailLevel | null => {
  if (raw === 'phone' || raw === 'low') return 'phone';
  if (raw === 'balanced' || raw === 'medium') return 'balanced';
  if (raw === 'detailed' || raw === 'high' || raw === 'ultra') return 'detailed';
  return null;
};
let detail: DetailLevel = legacyDetail(params.get('detail') ?? params.get('tier'))
  ?? (Math.min(window.innerWidth, window.innerHeight) <= 520 ? 'phone' : 'detailed');
let look: LookMode = (params.get('look') === 'clean' || params.get('stock') === 'plain') ? 'clean' : 'warm';
let ageYears = params.has('age') ? Math.max(0, Math.min(80, Number(params.get('age')) || 0)) : 28;
const startView = params.get('view') || 'street';
const forceWebGL = params.get('backend') === 'webgl';

const isPhone = () => detail === 'phone';
const usePortraitFraming = () => window.innerHeight > window.innerWidth * 1.1;

// Standard modular running-bond brick size (225 x 75 mm -> 8 x 16 bricks per tile).
const BRICK_TILE_W = 1.80;
const BRICK_TILE_H = 1.20;

const FOG_HEX = 0x1e2842;
const FOG_DENSITY = 0.0090;

function makeBoxWorldUv(w: number, h: number, d: number, tileW: number, tileH: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    if (nx > 0.5) uvAttr.setXY(i, (pz + d * 0.5) / tileW, (py + h * 0.5) / tileH);
    else if (ny > 0.5) uvAttr.setXY(i, (px + w * 0.5) / tileW, (pz + d * 0.5) / tileH);
    else uvAttr.setXY(i, (px + w * 0.5) / tileW, (py + h * 0.5) / tileH);
  }
  uvAttr.needsUpdate = true;
  return geo;
}

function flipPlaneUv(geo: THREE.PlaneGeometry, flipX: boolean, flipY: boolean): THREE.PlaneGeometry {
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) {
    const u = flipX ? 1 - uvAttr.getX(i) : uvAttr.getX(i);
    const v = flipY ? 1 - uvAttr.getY(i) : uvAttr.getY(i);
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;
  return geo;
}

function mergeStatic(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    if (!out.attributes.normal) out.computeVertexNormals();
    if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    return out;
  });
  const merged = mergeGeometries(norm, false);
  norm.forEach((g) => g.dispose());
  geos.forEach((g) => g.dispose());
  if (!merged) throw new Error('Failed to merge static geometries');
  return merged;
}

function placeGeo(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(m);
  return geo;
}

const renderer = new THREE.WebGPURenderer({
  antialias: !isPhone(),
  forceWebGL,
  powerPreference: 'high-performance',
});
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = detail === 'detailed';
renderer.shadowMap.type = THREE.PCFShadowMap;
const pixelRatioFor = (d: DetailLevel) => (d === 'detailed' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.0);
renderer.setPixelRatio(pixelRatioFor(detail));
renderer.setSize(window.innerWidth, window.innerHeight, true);
await renderer.init();
watchGraphics(renderer);
const maxAniso = Math.min(4, renderer.getMaxAnisotropy?.() || 1);
document.body.appendChild(renderer.domElement);

const isWebGpu = Boolean((renderer.backend as { isWebGPUBackend?: boolean } | undefined)?.isWebGPUBackend);

const scene = new THREE.Scene();
scene.background = new THREE.Color(FOG_HEX);
scene.fog = new THREE.FogExp2(FOG_HEX, FOG_DENSITY);

const camera = new THREE.PerspectiveCamera(usePortraitFraming() ? 56 : 45, window.innerWidth / window.innerHeight, 0.15, 220);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 1.5;
controls.maxDistance = 38;

const VIEWS_LANDSCAPE: Record<string, { pos: [number, number, number]; tgt: [number, number, number] }> = {
  street: { pos: [1.5, 2.2, 13.8], tgt: [-1.1, 3.0, -8.2] },
  bar: { pos: [-2.6, 1.95, 0.2], tgt: [-12.2, 2.15, -5.0] },
  brick: { pos: [-3.6, 1.85, 3.2], tgt: [-9.2, 2.05, -2.2] },
  mirror: { pos: [1.4, 1.85, 0.3], tgt: [9.4, 1.9, -1.3] },
};
const VIEWS_PORTRAIT: Record<string, { pos: [number, number, number]; tgt: [number, number, number] }> = {
  street: { pos: [2.4, 2.15, 16.5], tgt: [-1.6, 3.1, -7.8] },
  bar: { pos: [-1.2, 2.0, 0.8], tgt: [-12.2, 2.25, -5.0] },
  brick: { pos: [-3.4, 1.65, 4.4], tgt: [-9.2, 2.0, 0.5] },
  mirror: { pos: [-1.8, 1.85, 1.3], tgt: [9.4, 1.95, -1.1] },
};
let activeView = startView;
const setView = (name: string) => {
  activeView = VIEWS_LANDSCAPE[name] ? name : 'street';
  const table = usePortraitFraming() ? VIEWS_PORTRAIT : VIEWS_LANDSCAPE;
  const v = table[activeView];
  camera.fov = usePortraitFraming() ? 56 : 45;
  camera.updateProjectionMatrix();
  camera.position.set(...v.pos);
  controls.target.set(...v.tgt);
  controls.update();
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.view === activeView));
};
setView(activeView);

// ---- Folding menu ----
const menuEl = document.getElementById('menu')!;
const menuBtn = document.getElementById('menuBtn')!;
const setMenuOpen = (open: boolean) => {
  menuEl.hidden = !open;
  menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
};
menuBtn.onclick = () => setMenuOpen(menuEl.hidden);
if (params.get('hud') === '1') setMenuOpen(true);

// ---- Luminous civil-twilight dusk sky dome ----
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
(skyMat as N).colorNode = Fn(() => {
  const d: N = normalize(positionLocal);
  const h: N = clamp(d.y, float(0.0), float(1.0));
  const westGlow: N = pow(clamp(dot(d, normalize(vec3(-0.35, 0.14, -0.92))), float(0.0), float(1.0)), float(3.2));
  const horCool: N = vec3(0.20, 0.26, 0.46);
  const horWarm: N = vec3(0.50, 0.32, 0.38);
  const hor: N = mix(horCool, horWarm, westGlow.mul(0.90));
  const mid: N = vec3(0.075, 0.14, 0.32);
  const zen: N = vec3(0.028, 0.056, 0.16);
  const grad: N = mix(mix(hor, mid, smoothstep(float(0.0), float(0.25), h)), zen, pow(h, float(0.56)));
  return grad;
})() as N;
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(170, 28, 16), skyMat);
scene.add(skyDome);

// Luminous gradient environment map so brick sheen, car paint, brass & glass read cleanly between lamps.
const pmrem = new THREE.PMREMGenerator(renderer);
const envSc = new THREE.Scene();
const envSkyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
(envSkyMat as N).colorNode = Fn(() => {
  const d: N = normalize(positionLocal);
  const h: N = clamp(d.y.mul(0.5).add(0.5), float(0.0), float(1.0));
  const ground: N = vec3(0.06, 0.07, 0.10);
  const horizon: N = vec3(0.22, 0.21, 0.34);
  const zenith: N = vec3(0.09, 0.16, 0.34);
  return mix(mix(ground, horizon, smoothstep(float(0.2), float(0.52), h)), zenith, smoothstep(float(0.5), float(0.95), h));
})() as N;
envSc.add(new THREE.Mesh(new THREE.SphereGeometry(20, 16, 10), envSkyMat));
const envWarmBar = new THREE.Mesh(new THREE.BoxGeometry(6, 2.2, 1), new THREE.MeshBasicMaterial({ color: 0xffb866 }));
envWarmBar.position.set(-12, 4, -5); envWarmBar.lookAt(0, 1, -5);
envSc.add(envWarmBar);
scene.environment = pmrem.fromScene(envSc, 0.04).texture;
pmrem.dispose();

// ---- Balanced blue-hour lighting: sky lights every wall, stone & tree; lamps are warm accents ----
const hemi = new THREE.HemisphereLight(0x7695cc, 0x302e32, 0.56);
const keySky = new THREE.DirectionalLight(0x90aed9, 0.32);
keySky.position.set(16, 24, 20);
keySky.castShadow = true;
keySky.shadow.autoUpdate = false;
keySky.shadow.needsUpdate = true;
keySky.shadow.mapSize.set(1024, 1024);
keySky.shadow.camera.near = 2;
keySky.shadow.camera.far = 75;
keySky.shadow.camera.left = -22;
keySky.shadow.camera.right = 22;
keySky.shadow.camera.top = 24;
keySky.shadow.camera.bottom = -24;
keySky.shadow.bias = -0.0005;
keySky.shadow.normalBias = 0.03;
const westFill = new THREE.DirectionalLight(0xe0966c, 0.13);
westFill.position.set(-18, 9, -22);
scene.add(hemi, keySky, westFill);

const streetLightCoords: [number, number][] = [[-5.6, 5.5], [5.6, 3.0], [-5.6, -12.5], [5.6, -14.0]];
const lampPositions: [number, number, number][] = [];
for (let i = 0; i < streetLightCoords.length; i++) {
  const [lx, lz] = streetLightCoords[i];
  const bx = lx + (lx < 0 ? 1.42 : -1.42);
  lampPositions.push([bx, 5.22, lz]);
  const pl = new THREE.PointLight(0xffa942, i < 2 ? 56 : 44, 26, 1.38);
  pl.position.set(bx, 5.22, lz);
  scene.add(pl);
}

// Warm pub interior lamps + gentle cool-sky fill bounce on the opposite shopfront
const barLight1 = new THREE.PointLight(0xffa942, 42, 16, 1.32);
barLight1.position.set(-12.5, 3.0, -6.6);
const barLight2 = new THREE.PointLight(0xffb85e, 32, 14, 1.32);
barLight2.position.set(-14.2, 2.5, -3.4);
const barPorchFill = new THREE.PointLight(0xffb052, 16, 13, 1.42);
barPorchFill.position.set(-7.6, 2.4, -4.8);
const rightFill = new THREE.PointLight(0x7e9bc9, 3.2, 15, 1.4);
rightFill.position.set(6.0, 3.2, -1.2);
const doorLampLight = new THREE.PointLight(0xffb052, 15.0, 11, 1.42);
doorLampLight.position.set(8.6, 3.25, 1.6);
scene.add(barLight1, barLight2, barPorchFill, rightFill, doorLampLight);

// ---- Quiet multi-tone running-bond brick pack (shared across facade, shop & recessed pilasters!) ----
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period, fy = v * period;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = fx - ix, ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash2(ix, iy, period, seed), b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed), d = hash2(ix + 1, iy + 1, period, seed);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

function createQuietBrickPack(size = 512): DeepSurfacePack {
  const rows = 16, cols = 8;
  // Muted historic masonry palette: clay, taupe, ochre, faded rose-umber, warm grey-brown, clinker.
  const palette: [number, number, number][] = [
    [0.44, 0.33, 0.28], // warm clay-taupe
    [0.49, 0.34, 0.27], // muted terracotta
    [0.39, 0.30, 0.27], // weathered umber
    [0.52, 0.41, 0.33], // muted buff ochre
    [0.36, 0.28, 0.27], // soft plum-grey clinker
    [0.46, 0.36, 0.30], // sandy brown-clay
    [0.42, 0.32, 0.28], // dusty rose-brown
    [0.33, 0.29, 0.28], // muted slate-brown
  ];
  const hFloat = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const heightRgba = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / Math.max(1e-5, b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const ry = v * rows;
    const ri = Math.floor(ry);
    const fy = ry - ri;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const rx = u * cols + (ri % 2) * 0.5;
      const ci = Math.floor(rx);
      const fx = rx - ci;
      const n1 = pNoise(u, v, 16, 7);
      const n2 = pNoise(u, v, 48, 29);
      const warp = (n1 - 0.5) * 0.022;
      const ex = Math.min(fx, 1 - fx) + warp;
      const ey = Math.min(fy, 1 - fy) + warp * 1.45;
      // Distinct recessed pale lime mortar (~10% vertical joint width so courses read clearly from afar).
      const mask = smooth(0.036, 0.072, ex) * smooth(0.072, 0.135, ey);
      const pick = hash2(ci, ri, cols * 2, 101);
      const pal = palette[Math.floor(pick * palette.length) % palette.length];
      const shift = (hash2(ci, ri, cols * 2, 211) - 0.5) * 0.10;
      const speckle = (n2 - 0.5) * 0.07 + (n1 - 0.5) * 0.05;
      const edgeBurn = (1 - smooth(0.07, 0.22, Math.min(ex, ey))) * -0.035;
      const br = Math.max(0.08, Math.min(0.92, pal[0] + shift + speckle + edgeBurn));
      const bg = Math.max(0.08, Math.min(0.92, pal[1] + shift * 0.88 + speckle * 0.9 + edgeBurn));
      const bb = Math.max(0.08, Math.min(0.92, pal[2] + shift * 0.78 + speckle * 0.8 + edgeBurn));
      // Warm-grey weathered lime mortar
      const mTone = 0.62 + (n1 - 0.5) * 0.08 + (n2 - 0.5) * 0.06;
      const mr = mTone * 1.02, mg = mTone * 0.99, mb = mTone * 0.94;
      const h = mask * (0.80 + 0.10 * n1 + 0.06 * n2 + (pick - 0.5) * 0.06) + (1 - mask) * (0.14 + 0.06 * n2);
      const idx = y * size + x;
      hFloat[idx] = h;
      const i4 = idx * 4;
      albedo[i4] = Math.round((mr + (br - mr) * mask) * 255);
      albedo[i4 + 1] = Math.round((mg + (bg - mg) * mask) * 255);
      albedo[i4 + 2] = Math.round((mb + (bb - mb) * mask) * 255);
      albedo[i4 + 3] = 255;
      const hv = Math.round(h * 255);
      heightRgba[i4] = hv; heightRgba[i4 + 1] = hv; heightRgba[i4 + 2] = hv; heightRgba[i4 + 3] = 255;
    }
  }
  const nStrength = 3.2;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size, yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size;
      const dx = (hFloat[y * size + xp] - hFloat[y * size + xm]) * nStrength;
      const dy = (hFloat[yp * size + x] - hFloat[ym * size + x]) * nStrength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i4 = (y * size + x) * 4;
      normal[i4] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      normal[i4 + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      normal[i4 + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      normal[i4 + 3] = 255;
    }
  }
  const mk = (buf: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const albedoTex = mk(albedo, true);
  const normalTex = mk(normal, false);
  const heightTex = mk(heightRgba, false);
  return {
    kind: 'brick',
    albedoTex,
    normalTex,
    heightTex,
    dispose() { albedoTex.dispose(); normalTex.dispose(); heightTex.dispose(); },
  };
}

function makeWindowTex(lit: boolean, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 224;
  const g = c.getContext('2d')!;
  let s = seed >>> 0;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  if (lit) {
    const gr = g.createLinearGradient(0, 0, 0, 224);
    gr.addColorStop(0.0, '#3a2d24');
    gr.addColorStop(0.32, '#9c6e42');
    gr.addColorStop(0.65, '#f2c987');
    gr.addColorStop(0.90, '#c0874c');
    gr.addColorStop(1.0, '#442e1d');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 224);
    const lamp = g.createRadialGradient(54 + rn() * 24, 118, 6, 64, 118, 56);
    lamp.addColorStop(0.0, 'rgba(255,245,215,0.90)');
    lamp.addColorStop(0.48, 'rgba(255,198,125,0.34)');
    lamp.addColorStop(1.0, 'rgba(40,26,16,0.0)');
    g.fillStyle = lamp; g.fillRect(0, 0, 128, 224);
    g.fillStyle = 'rgba(54,40,32,0.52)';
    g.fillRect(0, 0, 20 + rn() * 10, 224);
    g.fillRect(102 - rn() * 8, 0, 28, 224);
    g.fillStyle = 'rgba(38,26,20,0.30)';
    for (let y = 10; y < 74; y += 9) g.fillRect(16, y, 96, 3);
  } else {
    const gr = g.createLinearGradient(0, 0, 0, 224);
    gr.addColorStop(0.0, '#5a739c');
    gr.addColorStop(0.55, '#334564');
    gr.addColorStop(1.0, '#222e44');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 224);
    g.fillStyle = 'rgba(182,204,236,0.22)';
    g.beginPath(); g.moveTo(14, 0); g.lineTo(62, 0); g.lineTo(0, 128); g.lineTo(0, 56); g.closePath(); g.fill();
  }
  g.fillStyle = '#24262b';
  g.fillRect(0, 108, 128, 8);
  g.fillRect(61, 0, 6, 224);
  g.strokeStyle = '#24262b'; g.lineWidth = 8; g.strokeRect(2, 2, 124, 220);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSidewalkTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#383635'; g.fillRect(0, 0, 256, 256);
  let s = 8821;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const v = Math.round(64 + rn() * 14);
    g.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
    g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
  }
  for (let i = 0; i < 2400; i++) {
    g.fillStyle = rn() > 0.5 ? 'rgba(255,250,240,0.06)' : 'rgba(24,22,20,0.07)';
    g.fillRect(rn() * 256, rn() * 256, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 26);
  t.anisotropy = maxAniso;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makePierPlankTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#332a22'; g.fillRect(0, 0, 256, 256);
  let s = 5109;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  for (let r = 0; r < 8; r++) {
    const base = 92 + rn() * 28;
    g.fillStyle = `rgb(${Math.round(base * 1.12)},${Math.round(base * 0.90)},${Math.round(base * 0.72)})`;
    g.fillRect(0, r * 32 + 2, 256, 28);
    g.fillStyle = 'rgba(20,16,12,0.18)';
    for (let k = 0; k < 4; k++) g.fillRect(0, r * 32 + 6 + rn() * 18, 256, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 4);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSignTex(text: string, bg: string, fg: string, trim: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = trim; g.lineWidth = 8; g.strokeRect(10, 10, 492, 108);
  g.fillStyle = fg; g.font = 'bold 56px Georgia, serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 66);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = maxAniso;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- Weathering + deep surface packs ----
const weatherPack = createWeatheringUniforms();
const applyAge = (yrs: number) => {
  ageYears = Math.max(0, Math.min(80, yrs));
  weatherPack.applyProfile(computeWeatheringProfile(ageYears, 'temperate', { sunDir: [0.55, 0.62, 0.56] }));
};
applyAge(ageYears);

const deepU = createDeepSurfaceUniforms(isPhone() ? 'shade' : 'pom', 0.036);
deepU.uSunDir.value.set(0.42, 0.58, 0.70).normalize();
const cobblePack = createDeepSurfaceTextures('cobbles', 256);
cobblePack.albedoTex.anisotropy = maxAniso;
cobblePack.normalTex.anisotropy = maxAniso;
const brickPack = createQuietBrickPack(512);

// ---- 1. WET GRANITE SETTS ROAD WITH REAL PLANAR REFLECTION (dedicated mirrored camera, exact on WebGPU & WebGL 2!) ----
const roadReflW = () => (detail === 'detailed' ? 640 : detail === 'balanced' ? 480 : 320);
const roadReflH = () => Math.max(180, Math.round(roadReflW() * (window.innerHeight / Math.max(1, window.innerWidth))));
const roadReflectRT = new THREE.RenderTarget(roadReflW(), roadReflH(), {
  depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
});
const roadReflectCam = camera.clone();
const roadReflectTexNode = texture(roadReflectRT.texture);

const fogColLin = new THREE.Color(FOG_HEX);
const uFogColor = uniform(new THREE.Vector3(fogColLin.r, fogColLin.g, fogColLin.b));
const uFogDensity = uniform(FOG_DENSITY);

const roadMat = new THREE.MeshBasicNodeMaterial();
roadMat.lights = false;
const roadRep = vec2(6.0, 24.0);
(roadMat as N).fragmentNode = Fn(() => {
  const wp = positionWorld.toVar();
  const wn = normalWorld.normalize().toVar();
  const vWorld = cameraPosition.sub(wp).normalize().toVar();
  const baseUv = uv().mul(roadRep).toVar();

  // Tangent basis from screen-space derivatives
  const dp1 = dFdx(wp).toVar();
  const dp2 = dFdy(wp).toVar();
  const duv1 = dFdx(baseUv).toVar();
  const duv2 = dFdy(baseUv).toVar();
  const invDet = float(1.0).div(max(abs(duv1.x.mul(duv2.y).sub(duv2.x.mul(duv1.y))), float(1e-5)));
  const rawT = dp1.mul(duv2.y).sub(dp2.mul(duv1.y)).mul(invDet);
  const rawB = dp2.mul(duv1.x).sub(dp1.mul(duv2.x)).mul(invDet);
  const T = rawT.sub(wn.mul(dot(wn, rawT))).normalize().toVar();
  const B = rawB.sub(wn.mul(dot(wn, rawB))).normalize().toVar();

  const pUv = baseUv.toVar();
  const vTan = vec3(dot(vWorld, T), dot(vWorld, B), max(float(0.38), abs(dot(vWorld, wn)))).toVar();
  If(deepU.uMode.greaterThan(1.5), () => {
    const steps = float(8.0);
    const dLayer = float(1.0).div(steps);
    const deltaUv = vTan.xy.negate().div(vTan.z).mul(float(0.014)).div(steps).toVar();
    const curUv = baseUv.toVar();
    const curD = float(0.0).toVar();
    const hMap = float(1.0).sub(texture(cobblePack.heightTex, curUv).level(float(0)).r).toVar();
    Loop({ start: 0, end: 8 }, () => {
      If(curD.lessThan(hMap), () => {
        curUv.addAssign(deltaUv);
        curD.addAssign(dLayer);
        hMap.assign(float(1.0).sub(texture(cobblePack.heightTex, curUv).level(float(0)).r));
      });
    });
    pUv.assign(curUv);
  });

  // Smooth harmonic wetness map (zero hard contour seams): broad damp puddles pooling near curbs.
  const gutter = smoothstep(float(1.6), float(5.4), abs(wp.x));
  const h1 = sin(wp.x.mul(0.55).add(wp.z.mul(0.24)).add(0.8)).mul(0.5).add(0.5);
  const h2 = sin(wp.x.mul(-0.34).add(wp.z.mul(0.41)).add(2.1)).mul(0.5).add(0.5);
  const h3 = sin(wp.x.mul(1.15).add(wp.z.mul(0.88))).mul(0.5).add(0.5);
  const wetRaw = h1.mul(0.40).add(h2.mul(0.32)).add(h3.mul(0.12)).add(gutter.mul(0.32));
  const puddleMask = smoothstep(float(0.24), float(0.88), wetRaw).toVar();
  const wetness = clamp(float(0.50).add(puddleMask.mul(0.50)), float(0.0), float(1.0)).toVar();

  const rawAlb = texture(cobblePack.albedoTex, pUv).rgb;
  const stoneAlb = mix(vec3(0.075, 0.082, 0.105), rawAlb.mul(vec3(0.56, 0.60, 0.70)), float(0.65)).mul(mix(float(1.0), float(0.72), wetness)).toVar();
  const rawH = texture(cobblePack.heightTex, pUv).r;
  const tn = texture(cobblePack.normalTex, pUv).rgb.mul(2.0).sub(1.0).toVar();
  const flatBias = mix(float(0.64), float(0.12), puddleMask);
  const surfN = T.mul(tn.x.mul(flatBias)).add(B.mul(tn.y.mul(flatBias))).add(wn.mul(max(tn.z, float(0.35)))).normalize().toVar();

  const ao = smoothstep(float(0.0), float(0.62), rawH).mul(0.20).add(0.80);
  const nDotKey = max(float(0.0), dot(surfN, deepU.uSunDir));
  const skyFill = vec3(0.16, 0.22, 0.36).mul(ao);
  const keyFill = vec3(0.14, 0.16, 0.22).mul(nDotKey).mul(ao);
  const lit = stoneAlb.mul(skyFill.add(keyFill)).toVar();

  // Real physical lamp + storefront + sedan headlight/taillight bounce on the wet granite setts (no decals!).
  const addLamp = (lp: [number, number, number], col: [number, number, number], power: number, rad: number) => {
    const toL = vec3(lp[0], lp[1], lp[2]).sub(wp);
    const dist = toL.length();
    const lDir = toL.div(max(dist, float(0.05)));
    const att = float(power).div(dist.mul(dist).add(rad));
    const ndl = max(float(0.0), dot(surfN, lDir));
    const hv = lDir.add(vWorld).normalize();
    const shin = mix(float(20.0), float(88.0), wetness);
    const sp = pow(max(float(0.0), dot(surfN, hv)), shin).mul(mix(float(0.26), float(0.95), wetness));
    lit.addAssign(stoneAlb.mul(vec3(...col)).mul(ndl.mul(att)).add(vec3(...col).mul(sp.mul(att).mul(0.62))));
  };
  for (const lp of lampPositions) addLamp(lp, [1.0, 0.68, 0.34], 24.0, 4.0);
  addLamp([-9.0, 2.5, -5.0], [1.0, 0.72, 0.40], 18.0, 5.0);
  addLamp([-3.2, 0.72, -1.0], [1.0, 0.88, 0.66], 4.2, 1.8);
  addLamp([-3.2, 0.80, -6.0], [0.95, 0.16, 0.12], 2.0, 1.4);

  // True planar reflection from `roadReflectCam`, perturbed gently by granite relief + Fresnel grazing boost.
  // Both WebGPU and WebGL backends in `three/webgpu` store RT rows top-down -> sample (screenUV.x, screenUV.y) directly?
  // Note: `roadReflectCam` mirrors Y -> pixel (x, y) on screen matches (screenUV.x, screenUV.y) in `roadReflectRT`!
  const reflPerturb = mix(float(0.012), float(0.0028), puddleMask);
  const reflUv = vec2(screenUV.x, float(1.0).sub(screenUV.y)).add(vec2(tn.x.mul(reflPerturb), tn.y.mul(reflPerturb).mul(1.4))).clamp(vec2(0.002), vec2(0.998));
  const seen = roadReflectTexNode.sample(reflUv as unknown as N).rgb.toVar();
  const seenSoft = roadReflectTexNode.sample(reflUv.add(vec2(0.004, 0.006)).clamp(vec2(0.002), vec2(0.998)) as unknown as N).rgb;
  const reflCol = mix(seen.add(seenSoft).mul(0.5), seen, puddleMask);

  const ndotv = clamp(dot(surfN, vWorld), float(0.02), float(1.0));
  const fresnel = float(0.06).add(float(0.94).mul(pow(float(1.0).sub(ndotv), float(3.2))));
  const reflAmount = clamp(fresnel.mul(mix(float(0.28), float(0.72), puddleMask)).add(puddleMask.mul(0.12)), float(0.0), float(0.70));
  const wetCol = mix(lit, reflCol.mul(mix(float(0.68), float(0.88), puddleMask)), reflAmount);

  // Match scene exponential twilight haze so the far road recedes seamlessly.
  const eyeDist = cameraPosition.sub(wp).length();
  const fogF = float(1.0).sub(pow(float(2.71828), eyeDist.mul(eyeDist).mul(uFogDensity.mul(uFogDensity)).negate()));
  return vec4(mix(wetCol, uFogColor, clamp(fogF, float(0.0), float(1.0))), 1.0);
})() as N;

const road = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 60), roadMat);
road.rotation.x = -Math.PI * 0.5;
road.position.set(0, 0.0, -4);
scene.add(road);

// Extended ground apron beneath sidewalks & lots so mirror reflections and block gaps never reveal void sky.
const groundApron = new THREE.Mesh(
  new THREE.PlaneGeometry(90, 100),
  new THREE.MeshStandardMaterial({ color: 0x242832, roughness: 0.78 }),
);
groundApron.rotation.x = -Math.PI * 0.5;
groundApron.position.set(0, -0.02, -6);
scene.add(groundApron);

// Crosswalk stripes merged (1 draw)
const stripeGeos: THREE.BufferGeometry[] = [];
for (let i = -4; i <= 4; i++) stripeGeos.push(placeGeo(new THREE.BoxGeometry(0.58, 0.018, 2.3), i * 1.15, 0.01, -17.5));
scene.add(new THREE.Mesh(mergeStatic(stripeGeos), new THREE.MeshStandardMaterial({ color: 0xbcb5aa, roughness: 0.78 })));

// Sidewalks & limestone curbs merged
const walkMat = new THREE.MeshStandardMaterial({ map: makeSidewalkTex(), roughness: 0.56 });
const curbMat = makeWeatheredMaterial(weatherPack, { recipeId: 'granite', color: 0x847f78, groundY: 0.0, phone: isPhone() });
const swGeos: THREE.BufferGeometry[] = [], curbGeos: THREE.BufferGeometry[] = [];
for (const side of [-1, 1]) {
  swGeos.push(placeGeo(new THREE.BoxGeometry(4.4, 0.16, 60), side * 7.7, 0.08, -4));
  curbGeos.push(placeGeo(new THREE.BoxGeometry(0.24, 0.18, 60), side * 5.5, 0.09, -4));
}
const treeDefs: [number, number, 'oak' | 'maple'][] = [[-7.6, 5.2, 'oak'], [7.2, -9.2, 'maple'], [-7.9, -15.2, 'oak']];
for (const [tx, tz] of treeDefs) curbGeos.push(placeGeo(new THREE.BoxGeometry(1.7, 0.34, 1.7), tx, 0.24, tz));
const swMesh = new THREE.Mesh(mergeStatic(swGeos), walkMat);
swMesh.receiveShadow = true;
scene.add(swMesh, new THREE.Mesh(mergeStatic(curbGeos), curbMat));

// Vintage streetlamp posts & warm amber globes merged
const ironMat = makeWeatheredMaterial(weatherPack, { recipeId: 'steel', color: 0x232830, rustBandY: 0.4, roughnessOverride: 0.44, phone: isPhone() });
const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 2.3, 1.05) });
const lampIronGeos: THREE.BufferGeometry[] = [], lampBulbGeos: THREE.BufferGeometry[] = [];
for (const [lx, lz] of streetLightCoords) {
  lampIronGeos.push(
    placeGeo(new THREE.CylinderGeometry(0.065, 0.11, 5.4, 10), lx, 2.86, lz),
    placeGeo(new THREE.BoxGeometry(1.6, 0.09, 0.09), lx + (lx < 0 ? 0.72 : -0.72), 5.5, lz),
    placeGeo(new THREE.ConeGeometry(0.32, 0.22, 10), lx + (lx < 0 ? 1.42 : -1.42), 5.42, lz),
  );
  lampBulbGeos.push(placeGeo(new THREE.SphereGeometry(0.16, 10, 8), lx + (lx < 0 ? 1.42 : -1.42), 5.26, lz));
}

// ---- 2. LEFT BLOCK: HARBOR BAR + QUIET MULTI-TONE BRICK + REFRACTING GLASS ----
const weatheredBrickMat = makeWeatheredMaterial(weatherPack, {
  recipeId: 'brick',
  map: brickPack.albedoTex,
  color: 0xcfc2b6,
  groundY: 0.16,
  dripLineY: 8.6,
  rustBandY: 4.3,
  susceptibility: { mossGain: 0.12, streakGain: 0.55, sootGain: 0.35 },
  phone: isPhone(),
});
const darkTimberMat = makeWeatheredMaterial(weatherPack, {
  recipeId: 'wood_painted',
  color: 0x1a4231,
  groundY: 0.16,
  rustBandY: 0.2,
  roughnessOverride: 0.46,
  susceptibility: { mossGain: 0.12 },
  phone: isPhone(),
});
const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a84c, metalness: 0.85, roughness: 0.26 });

// Enclosed Harbor Bar room
const barFloor = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.16, 13.0), new THREE.MeshStandardMaterial({ color: 0x614229, roughness: 0.58 }));
barFloor.position.set(-12.9, 0.08, -5.0);
const barCeil = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.2, 13.0), new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.90 }));
barCeil.position.set(-12.9, 4.18, -5.0);
const barBackWall = new THREE.Mesh(
  makeBoxWorldUv(0.28, 4.2, 13.0, BRICK_TILE_W, BRICK_TILE_H),
  new THREE.MeshStandardMaterial({ map: brickPack.albedoTex, color: 0xc2a896, roughness: 0.84 }),
);
barBackWall.position.set(-16.1, 2.2, -5.0);
const barWallGeos = [
  placeGeo(makeBoxWorldUv(6.8, 4.2, 0.28, BRICK_TILE_W, BRICK_TILE_H), -12.9, 2.2, -11.4),
  placeGeo(makeBoxWorldUv(6.8, 4.2, 0.28, BRICK_TILE_W, BRICK_TILE_H), -12.9, 2.2, 1.4),
  placeGeo(makeBoxWorldUv(0.45, 8.2, 13.0, BRICK_TILE_W, BRICK_TILE_H), -9.75, 8.3, -5.0),
];
scene.add(barFloor, barCeil, barBackWall);

// Walnut bar counter, brass footrail, dark paneled back-bar & 3 wooden shelves
const walnutMat = new THREE.MeshStandardMaterial({ color: 0x3b2213, roughness: 0.28, metalness: 0.06 });
const woodGeos: THREE.BufferGeometry[] = [
  placeGeo(new THREE.BoxGeometry(1.15, 1.08, 9.2), -13.1, 0.70, -5.0),
  placeGeo(new THREE.BoxGeometry(0.16, 2.5, 8.9), -15.86, 2.05, -5.0),
  placeGeo(new THREE.BoxGeometry(0.42, 0.06, 8.6), -15.62, 1.32, -5.0),
  placeGeo(new THREE.BoxGeometry(0.42, 0.06, 8.6), -15.62, 1.92, -5.0),
  placeGeo(new THREE.BoxGeometry(0.42, 0.06, 8.6), -15.62, 2.52, -5.0),
];
scene.add(new THREE.Mesh(mergeStatic(woodGeos), walnutMat));
const barTop = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.09, 9.4), new THREE.MeshStandardMaterial({ color: 0x2a170c, roughness: 0.18, metalness: 0.12 }));
barTop.position.set(-13.05, 1.28, -5.0);
const footRail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 9.0, 8), brassMat);
footRail.rotation.x = Math.PI * 0.5;
footRail.position.set(-12.35, 0.34, -5.0);
scene.add(barTop, footRail);

const shelfStripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.35, 0.52) });
const shelfStripGeos = [1.86, 2.46, 3.06].map((sy) => placeGeo(new THREE.BoxGeometry(0.05, 0.035, 8.4), -15.72, sy, -5.0));
scene.add(new THREE.Mesh(mergeStatic(shelfStripGeos), shelfStripMat));

const pendantShadeMat = new THREE.MeshStandardMaterial({ color: 0x265438, roughness: 0.34, side: THREE.DoubleSide });
const pendantGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 1.95, 0.96) });
const stoolSeatMat = new THREE.MeshStandardMaterial({ color: 0x8a3228, roughness: 0.60 });
const shadeGeos: THREE.BufferGeometry[] = [], bulbGeos: THREE.BufferGeometry[] = [], seatGeos: THREE.BufferGeometry[] = [];
for (const pz of [-8.2, -5.0, -1.8]) {
  lampIronGeos.push(
    placeGeo(new THREE.CylinderGeometry(0.015, 0.015, 1.25, 6), -12.7, 3.55, pz),
    placeGeo(new THREE.CylinderGeometry(0.04, 0.07, 0.76, 8), -11.85, 0.54, pz),
  );
  shadeGeos.push(placeGeo(new THREE.ConeGeometry(0.28, 0.24, 10, 1, true), -12.7, 2.86, pz));
  bulbGeos.push(placeGeo(new THREE.SphereGeometry(0.11, 10, 8), -12.7, 2.74, pz));
  seatGeos.push(placeGeo(new THREE.CylinderGeometry(0.22, 0.21, 0.08, 12), -11.85, 0.96, pz));
}
scene.add(new THREE.Mesh(mergeStatic(shadeGeos), pendantShadeMat));
scene.add(new THREE.Mesh(mergeStatic(bulbGeos), pendantGlowMat));
scene.add(new THREE.Mesh(mergeStatic(seatGeos), stoolSeatMat));

// 21 Beer-Lambert glass bottles (body + tapered neck!) standing on the three shelves
const glassU = createOpticalGlassUniforms();
glassU.uSunDir.value.set(0.45, 0.42, 0.78).normalize();
const emeraldBottleMat = new THREE.MeshPhysicalMaterial({ color: 0x217a48, roughness: 0.14, metalness: 0.05, clearcoat: 0.9, transparent: true, opacity: 0.88 });
const amberBottleMat = new THREE.MeshPhysicalMaterial({ color: 0xc0681e, roughness: 0.14, metalness: 0.05, clearcoat: 0.9, transparent: true, opacity: 0.88 });
const sodaBotGeos: THREE.BufferGeometry[] = [], amberBotGeos: THREE.BufferGeometry[] = [];
for (let shelf = 0; shelf < 3; shelf++) {
  const baseY = 1.35 + shelf * 0.60;
  for (let i = 0; i < 7; i++) {
    const bz = -8.4 + i * 1.1 + shelf * 0.22;
    const target = (shelf + i) % 2 === 0 ? amberBotGeos : sodaBotGeos;
    target.push(
      placeGeo(new THREE.CylinderGeometry(0.056, 0.062, 0.26, 10), -15.56, baseY + 0.13, bz),
      placeGeo(new THREE.CylinderGeometry(0.022, 0.056, 0.07, 10), -15.56, baseY + 0.295, bz),
      placeGeo(new THREE.CylinderGeometry(0.020, 0.022, 0.09, 8), -15.56, baseY + 0.375, bz),
    );
  }
}
scene.add(new THREE.Mesh(mergeStatic(amberBotGeos), amberBottleMat));
scene.add(new THREE.Mesh(mergeStatic(sodaBotGeos), emeraldBottleMat));

// Facade timber trim, upper window transom, cornice & HOLLOW doorway casing (never blocks doorMesh!).
const timberGeos: THREE.BufferGeometry[] = [
  placeGeo(new THREE.BoxGeometry(0.42, 0.92, 12.8), -9.65, 0.62, -5.0),
  placeGeo(new THREE.BoxGeometry(0.48, 0.78, 13.0), -9.60, 4.18, -5.0),
];
for (const [pz, pw] of [[-7.8, 5.1], [-2.0, 4.4]] as [number, number][]) {
  timberGeos.push(placeGeo(new THREE.BoxGeometry(0.06, 0.06, pw), -9.47, 3.16, pz));
}
const doorFrameGroup = new THREE.Group();
const dfLeft = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.86, 0.16), darkTimberMat);
dfLeft.position.set(9.46, 1.65, 0.61);
const dfRight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.86, 0.16), darkTimberMat);
dfRight.position.set(9.46, 1.65, 2.59);
const dfLintel = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 2.26), darkTimberMat);
dfLintel.position.set(9.44, 3.14, 1.6);
doorFrameGroup.add(dfLeft, dfRight, dfLintel);
scene.add(doorFrameGroup);
lampIronGeos.push(
  placeGeo(new THREE.BoxGeometry(0.75, 0.34, 13.2), -9.42, 12.45, -5.0),
  // Small wrought-iron wall sconce over the coastal doorway
  placeGeo(new THREE.BoxGeometry(0.24, 0.08, 0.08), 9.36, 3.36, 1.6),
  placeGeo(new THREE.ConeGeometry(0.16, 0.12, 8), 9.22, 3.32, 1.6),
);
lampBulbGeos.push(placeGeo(new THREE.SphereGeometry(0.085, 8, 6), 9.22, 3.22, 1.6));

// Illuminated Harbor Bar sign above storefront
const barSign = new THREE.Mesh(
  new THREE.BoxGeometry(0.14, 0.72, 4.4),
  new THREE.MeshBasicMaterial({ map: makeSignTex('HARBOR BAR', '#1c3e30', '#ffe7b3', '#d0a454') }),
);
barSign.position.set(-9.32, 4.18, -5.0);
scene.add(barSign);

// Recessed parallax brick pilasters using the EXACT SAME quiet multi-tone brick pack & mortar!
const pilasterMat = makeDeepSurfaceMaterial(brickPack, deepU, {
  repeat: [1, 1],
  depthScale: 0.024,
  tint: [0.84, 0.81, 0.79],
  ambient: [0.30, 0.34, 0.42],
  sunColor: [0.34, 0.32, 0.32],
  aoStrength: 0.26,
  selfShadowStrength: 0.30,
  specGain: 0.08,
});
const pilasterGeos = [
  placeGeo(makeBoxWorldUv(0.48, 4.1, 1.45, BRICK_TILE_W, BRICK_TILE_H), -9.50, 2.2, 0.72),
  placeGeo(makeBoxWorldUv(0.46, 4.1, 0.9, BRICK_TILE_W, BRICK_TILE_H), -9.60, 2.2, -10.8),
  placeGeo(makeBoxWorldUv(0.46, 4.1, 0.9, BRICK_TILE_W, BRICK_TILE_H), -9.60, 2.2, -4.8),
];
scene.add(new THREE.Mesh(mergeStatic(pilasterGeos), pilasterMat));

// Upstairs apartment windows
const winLitMatA = new THREE.MeshBasicMaterial({ map: makeWindowTex(true, 101), color: new THREE.Color(1.16, 1.08, 0.96) });
const winLitMatB = new THREE.MeshBasicMaterial({ map: makeWindowTex(true, 207), color: new THREE.Color(1.04, 0.98, 0.88) });
const winDarkMat = new THREE.MeshStandardMaterial({ map: makeWindowTex(false, 309), roughness: 0.16, metalness: 0.42 });
const sillGeos: THREE.BufferGeometry[] = [
  placeGeo(new THREE.BoxGeometry(0.32, 0.16, 2.24), 9.40, 0.20, 1.6), // doorway stone threshold
];
const wAGeos: THREE.BufferGeometry[] = [], wBGeos: THREE.BufferGeometry[] = [], wDGeos: THREE.BufferGeometry[] = [];
for (const wy of [6.3, 9.6]) {
  for (const wz of [-8.8, -6.2, -3.6, -1.0]) {
    timberGeos.push(placeGeo(new THREE.BoxGeometry(0.16, 2.05, 1.25), -9.48, wy, wz));
    sillGeos.push(placeGeo(new THREE.BoxGeometry(0.28, 0.14, 1.42), -9.40, wy - 1.04, wz));
    const pane = placeGeo(new THREE.BoxGeometry(0.18, 1.72, 0.96), -9.44, wy, wz);
    const key = Math.abs(Math.round(wy * 10 + wz));
    if (key % 3 === 0) wDGeos.push(pane);
    else if (key % 2 === 0) wAGeos.push(pane);
    else wBGeos.push(pane);
  }
}
scene.add(new THREE.Mesh(mergeStatic(sillGeos), curbMat));
scene.add(new THREE.Mesh(mergeStatic(wAGeos), winLitMatA));
scene.add(new THREE.Mesh(mergeStatic(wBGeos), winLitMatB));
scene.add(new THREE.Mesh(mergeStatic(wDGeos), winDarkMat));

// Bar storefront glass: screen-space refraction on Balanced/Detailed, Beer-Lambert Fresnel on Phone
let refractSize = detail === 'detailed' ? 640 : detail === 'balanced' ? 512 : 256;
const refractH = () => Math.max(180, Math.round(refractSize * (window.innerHeight / Math.max(1, window.innerWidth))));
const refractRT = new THREE.RenderTarget(refractSize, refractH(), {
  depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
});
const barGlassMatRefract = makeOpticalGlassMaterial('clear_soda', glassU, {
  thickness: 1.35,
  isDoubleSide: true,
  refractTex: refractRT.texture,
  refractStrength: 0.0022,
  refractChroma: 0.0005,
  dispersionGain: 0.06,
});
const barGlassMatPhone = makeOpticalGlassMaterial('clear_soda', glassU, {
  thickness: 1.15,
  isDoubleSide: true,
  dispersionGain: 0.08,
});
const barPanes: THREE.Mesh[] = [];
for (const [pz, pw] of [[-7.8, 5.1], [-2.0, 4.4]] as [number, number][]) {
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(pw, 2.86, 1, 1), isPhone() ? barGlassMatPhone : barGlassMatRefract);
  pane.rotation.y = Math.PI * 0.5;
  pane.position.set(-9.50, 2.48, pz);
  scene.add(pane);
  barPanes.push(pane);
}

// ---- 3. Context apartment blocks (blue-hour dusk matching foreground masonry) ----
const contextDist = await inSteps(districtSteps([
  { building: apartment({ kind: 'brick', seed: 23, floors: 4, width: 13.0, depth: 11.0, bays: 5 }), x: -15.5, z: -18.5, turn: Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 19, floors: 3, width: 12.0, depth: 10.0, bays: 4 }), x: -14.8, z: 7.6, turn: Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 41, floors: 3, width: 14.0, depth: 11.0, bays: 5 }), x: 15.5, z: -12.0, turn: -Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 77, floors: 3, width: 18.0, depth: 12.0, bays: 6 }), x: 0.0, z: -30.5, turn: 0 },
], 20.4, { shade: vec3(0.76, 0.79, 0.88) }));
contextDist.update(camera, 0);
scene.add(contextDist.mesh);

// Right sidewalk shopfront bay (same multi-tone brick & mortar)
const shopWall = new THREE.Mesh(makeBoxWorldUv(0.45, 5.2, 13.6, BRICK_TILE_W, BRICK_TILE_H), weatheredBrickMat);
shopWall.position.set(9.75, 2.75, -1.0);
shopWall.receiveShadow = true;
const shopSign = new THREE.Mesh(
  new THREE.BoxGeometry(0.14, 0.65, 4.2),
  new THREE.MeshBasicMaterial({ map: makeSignTex('MIRROR & CO.', '#2b2c3b', '#f7ebd1', '#c7a46b') }),
);
shopSign.position.set(9.35, 4.25, -3.6);
scene.add(shopWall, shopSign);

const barWallMesh = new THREE.Mesh(mergeStatic(barWallGeos), weatheredBrickMat);
barWallMesh.receiveShadow = true;
scene.add(barWallMesh);
scene.add(new THREE.Mesh(mergeStatic(timberGeos), darkTimberMat));
scene.add(new THREE.Mesh(mergeStatic(lampIronGeos), ironMat));
scene.add(new THREE.Mesh(mergeStatic(lampBulbGeos), bulbMat));

// ---- 4. Live Street Mirror & Blue-Hour Harbor Doorway Portal ----
const portals = new PortalSystem(isPhone() ? 'phone' : 'high');
const mirrorPlaneMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
// Both WebGPU and WebGL backends in `three/webgpu` share the same RenderTarget V-origin here.
const mirrorMesh = new THREE.Mesh(flipPlaneUv(new THREE.PlaneGeometry(2.45, 2.75), true, true), mirrorPlaneMat);
mirrorMesh.rotation.y = -Math.PI * 0.5;
mirrorMesh.position.set(9.41, 1.85, -3.8);
const mFrame = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.02, 2.76), brassMat);
mFrame.position.set(9.49, 1.85, -3.8);
scene.add(mFrame, mirrorMesh);

// Calm blue-hour harbor terrace behind the doorway (matches the street's luminous twilight sky!).
const portalScene = new THREE.Scene();
portalScene.background = new THREE.Color(0x3a4d6d);
const pSky = new THREE.Mesh(new THREE.SphereGeometry(45, 18, 12), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, lights: false }));
(pSky.material as N).colorNode = Fn(() => {
  const d: N = normalize(positionWorld);
  const h: N = clamp(d.y, float(0.0), float(1.0));
  const glow: N = pow(clamp(dot(d, normalize(vec3(-0.08, 0.08, -1.0))), float(0.0), float(1.0)), float(4.2));
  const hor: N = mix(vec3(0.26, 0.32, 0.52), vec3(0.56, 0.38, 0.42), glow.mul(0.75));
  const mid: N = vec3(0.10, 0.17, 0.36);
  const zen: N = vec3(0.035, 0.072, 0.19);
  return mix(mix(hor, mid, smoothstep(float(0.0), float(0.26), h)), zen, pow(h, float(0.6)));
})() as N;
const pDeck = new THREE.Mesh(
  new THREE.BoxGeometry(9.6, 0.3, 9.6),
  new THREE.MeshStandardMaterial({ map: makePierPlankTex(), roughness: 0.72 }),
);
pDeck.position.set(0, 0, -4.6);
const pSea = new THREE.Mesh(
  new THREE.PlaneGeometry(70, 50),
  new THREE.MeshStandardMaterial({ color: 0x1c3452, roughness: 0.24, metalness: 0.35 }),
);
pSea.rotation.x = -Math.PI * 0.5;
pSea.position.set(0, -0.35, -24);
const pMoonPath = new THREE.Mesh(
  new THREE.PlaneGeometry(1.1, 22),
  new THREE.MeshBasicMaterial({ color: 0xe6caa0, transparent: true, opacity: 0.34 }),
);
pMoonPath.rotation.x = -Math.PI * 0.5;
pMoonPath.position.set(-0.5, -0.33, -18);
const pHeadland = new THREE.Mesh(
  new THREE.BoxGeometry(38, 2.8, 3.0),
  new THREE.MeshBasicMaterial({ color: 0x2a3954 }),
);
pHeadland.position.set(6.0, 0.8, -32);
const pRail = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.88, 0.20), new THREE.MeshStandardMaterial({ color: 0xcbc4b8, roughness: 0.74 }));
pRail.position.set(0, 0.58, -9.1);
const pRailCap = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.12, 0.28), new THREE.MeshStandardMaterial({ color: 0xdad4c9, roughness: 0.68 }));
pRailCap.position.set(0, 1.06, -9.1);
const pLanternMat = new THREE.MeshBasicMaterial({ color: 0xffd796 });
for (const lx of [-2.2, 2.2]) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.25, 8), new THREE.MeshStandardMaterial({ color: 0x262b34, roughness: 0.5 }));
  post.position.set(lx, 1.62, -9.1);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), pLanternMat);
  bulb.position.set(lx, 2.28, -9.1);
  const glow = new THREE.PointLight(0xffbd6b, 6.5, 10, 1.5);
  glow.position.set(lx, 2.1, -8.5);
  portalScene.add(post, bulb, glow);
}
const pMoon = new THREE.Mesh(new THREE.CircleGeometry(1.1, 20), new THREE.MeshBasicMaterial({ color: 0xf4e8d2 }));
pMoon.position.set(-0.8, 5.2, -34);
portalScene.add(pSky, pDeck, pSea, pMoonPath, pHeadland, pRail, pRailCap, pMoon, new THREE.HemisphereLight(0xa4bcdf, 0x3b3532, 1.45));
const portalCam = new THREE.PerspectiveCamera(48, 1.82 / 2.75, 0.2, 80);
portalCam.position.set(0, 1.65, -0.5);
portalCam.lookAt(0, 1.25, -14);

const doorPlaneMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const doorMesh = new THREE.Mesh(flipPlaneUv(new THREE.PlaneGeometry(1.82, 2.75), false, true), doorPlaneMat);
doorMesh.rotation.y = -Math.PI * 0.5;
doorMesh.position.set(9.39, 1.65, 1.6);
scene.add(doorMesh);

const reflectCam = new THREE.PerspectiveCamera(54, 1, 0.25, 120);

// ---- 5. Hero Parked Vehicles ----
const CLOSE_MATS: Record<CloseMaterialRole, THREE.Material> = {
  paint: new THREE.MeshPhysicalMaterial({ color: 0x26486c, metalness: 0.30, roughness: 0.32, clearcoat: 0.70, clearcoatRoughness: 0.14 }),
  secondary: new THREE.MeshPhysicalMaterial({ color: 0x2c3949, metalness: 0.22, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.20 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x252a32, roughness: 0.72 }),
  black: new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.84 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.76 }),
  under: new THREE.MeshStandardMaterial({ color: 0x12151a, roughness: 0.92 }),
  satin: new THREE.MeshStandardMaterial({ color: 0x424a56, metalness: 0.28, roughness: 0.52 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0x8a939e, metalness: 0.80, roughness: 0.28 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.90 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x171a1f, roughness: 0.92 }),
  alloy: new THREE.MeshStandardMaterial({ color: 0x9aa3ae, metalness: 0.76, roughness: 0.32 }),
  alloydark: new THREE.MeshStandardMaterial({ color: 0x444b56, metalness: 0.70, roughness: 0.38 }),
  disc: new THREE.MeshStandardMaterial({ color: 0x6a707a, metalness: 0.78, roughness: 0.40 }),
  caliper: new THREE.MeshStandardMaterial({ color: 0x8a2c2c, metalness: 0.38, roughness: 0.45 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x243444, roughness: 0.10, metalness: 0.1, clearcoat: 0.8, transparent: true, opacity: 0.76 }),
  glassdark: new THREE.MeshPhysicalMaterial({ color: 0x182330, roughness: 0.12, clearcoat: 0.8 }),
  lens: new THREE.MeshStandardMaterial({ color: 0x808c9c, roughness: 0.18, transparent: true, opacity: 0.36 }),
  lensred: new THREE.MeshStandardMaterial({ color: 0x8e1e22, roughness: 0.20 }),
  led: new THREE.MeshBasicMaterial({ color: 0x5c6674 }),
  lowbeam: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.24, 0.86) }),
  tail: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.35, 0.22, 0.16) }),
  amber: new THREE.MeshBasicMaterial({ color: 0xd08826 }),
  reflector: new THREE.MeshStandardMaterial({ color: 0x98261c, roughness: 0.26, metalness: 0.2 }),
  mirror: new THREE.MeshStandardMaterial({ color: 0xaab2be, metalness: 0.92, roughness: 0.10 }),
  plate: new THREE.MeshStandardMaterial({ color: 0x949088, roughness: 0.85 }),
  interior: new THREE.MeshStandardMaterial({ color: 0x262222, roughness: 0.92 }),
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
const sedanNearBuilt = buildVehicle('sedan', { seed: 12, paintHex: 0x3b638a }, { lod: 'near' });
const sedanNearMesh = new THREE.Mesh(makeGeoFromArrays(sedanNearBuilt.combined), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.32 }));
sedanNearMesh.castShadow = sedanNearMesh.receiveShadow = true;

const sedanCloseBuilt = buildVehicle('sedan', { seed: 12, paintHex: 0x3b638a }, { lod: 'close' });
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

const suvGroup = new THREE.Group();
const suvNearBuilt = buildVehicle('suv', { seed: 28, paintHex: 0x384d44 }, { lod: 'near' });
const suvNearMesh = new THREE.Mesh(makeGeoFromArrays(suvNearBuilt.combined), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.32 }));
suvNearMesh.castShadow = suvNearMesh.receiveShadow = true;
const suvBuilt = buildVehicle('suv', { seed: 28, paintHex: 0x384d44 }, { lod: 'close' });
const suvCloseSub = new THREE.Group();
const suvCloseMats: Record<CloseMaterialRole, THREE.Material> = {
  ...CLOSE_MATS,
  paint: new THREE.MeshPhysicalMaterial({ color: 0x384d44, metalness: 0.28, roughness: 0.36, clearcoat: 0.65, clearcoatRoughness: 0.16 }),
};
if (suvBuilt.closeParts) {
  for (const [role, arr] of Object.entries(suvBuilt.closeParts)) {
    if (!arr) continue;
    const m = new THREE.Mesh(makeGeoFromArrays(arr), suvCloseMats[role as CloseMaterialRole]);
    m.castShadow = m.receiveShadow = true;
    suvCloseSub.add(m);
  }
} else {
  suvCloseSub.add(new THREE.Mesh(makeGeoFromArrays(suvBuilt.combined), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.32 })));
}
suvGroup.add(suvNearMesh, suvCloseSub);
suvGroup.position.set(3.4, 0.0, -11.5);
suvGroup.rotation.y = Math.PI;
scene.add(suvGroup);

const syncCarLod = () => {
  const useClose = detail === 'detailed';
  sedanCloseSub.visible = useClose;
  sedanNearMesh.visible = !useClose;
  suvCloseSub.visible = useClose;
  suvNearMesh.visible = !useClose;
};
syncCarLod();

// ---- 6. Street planter trees (`oak`, `maple`) lit softly by the dusk sky ----
const treeLib = buildHyperTextureLibrary(256, 256);
const oakGeo = buildHyperSpeciesGeometry('oak', 0);
const mapleGeo = buildHyperSpeciesGeometry('maple', 0);
const treeMats = {
  oak: createHyperTreeMaterial('oak', treeLib, {
    sunDir: new THREE.Vector3(0.42, 0.58, 0.70).normalize(),
    sunColor: new THREE.Color(0x9fb8de),
    sssStrength: 0.85,
    aoFloor: 0.64,
  }),
  maple: createHyperTreeMaterial('maple', treeLib, {
    sunDir: new THREE.Vector3(0.42, 0.58, 0.70).normalize(),
    sunColor: new THREE.Color(0x9fb8de),
    sssStrength: 0.85,
    aoFloor: 0.64,
  }),
};
const treeMeshes: { m: THREE.Mesh; sp: 'oak' | 'maple' }[] = [];
// Use lod[1] on Phone (still lush & full silhouette for 3 hero street trees!), lod[0] on Balanced/Detailed.
const initTreeLod = detail === 'phone' ? 1 : 0;
for (const [tx, tz, sp] of treeDefs) {
  const tm = new THREE.Mesh(sp === 'oak' ? oakGeo.lod[initTreeLod] : mapleGeo.lod[initTreeLod], treeMats[sp].material);
  tm.position.set(tx, 0.28, tz);
  tm.scale.setScalar(0.74);
  tm.castShadow = true;
  scene.add(tm);
  treeMeshes.push({ m: tm, sp });
}

// ---- 7. `THREE.RenderPipeline` with smooth AgX roll-off & barely noticeable film texture ----
const pipeline = new THREE.RenderPipeline(renderer);
pipeline.outputColorTransform = false;
const scenePass = pass(scene, camera);

const uToneSpace = uniform(look === 'warm' ? 2 : 0);
const uContrast = uniform(look === 'warm' ? 1.03 : 1.0);
const uSat = uniform(look === 'warm' ? 1.01 : 1.0);
const uGrain = uniform(look === 'warm' ? 0.0018 : 0.0);
const uVig = uniform(look === 'warm' ? 0.11 : 0.0);
const uShadowT = uniform(new THREE.Vector3(0.0, 0.0, 0.0));
const uHighT = uniform(new THREE.Vector3(0.012, 0.006, -0.005));
const uWbGain = uniform(kelvinWhiteBalanceGain(look === 'warm' ? 5950 : 6500, new THREE.Vector3()));
const uTime = uniform(0);

const applyLook = (next: LookMode) => {
  look = next;
  const warm = look === 'warm';
  uToneSpace.value = warm ? 2 : 0;
  uContrast.value = warm ? 1.03 : 1.0;
  uSat.value = warm ? 1.01 : 1.0;
  uGrain.value = warm ? 0.0018 : 0.0;
  uVig.value = warm ? 0.11 : 0.0;
  uShadowT.value.set(0.0, 0.0, 0.0);
  uHighT.value.set(warm ? 0.012 : 0.0, warm ? 0.006 : 0.0, warm ? -0.005 : 0.0);
  kelvinWhiteBalanceGain(warm ? 5950 : 6500, uWbGain.value);
  document.querySelectorAll('#looks button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.look === look));
};
applyLook(look);

pipeline.outputNode = Fn(() => {
  const sUv: N = screenUV;
  const raw: N = scenePass.getTextureNode('output').rgb;
  const balanced: N = applyColourSpaceAndWb(raw, uToneSpace, uWbGain);
  const srgb: N = renderOutput(vec4(balanced, 1.0), THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb;
  const graded: N = srgb.sub(float(0.5)).mul(uContrast).add(float(0.5)).max(float(0.0));
  const luma: N = dot(graded, vec3(0.2126, 0.7152, 0.0722));
  const satCol: N = mix(vec3(luma, luma, luma), graded, uSat);
  const tinted: N = satCol
    .add(uShadowT.mul(float(1.0).sub(smoothstep(float(0.0), float(0.45), luma))))
    .add(uHighT.mul(smoothstep(float(0.55), float(1.0), luma)));
  // Luminance-weighted subtle grain: virtually invisible in sky & dark corners, zero harsh digital fizz.
  const midMask: N = smoothstep(float(0.06), float(0.32), luma).mul(float(1.0).sub(smoothstep(float(0.75), float(0.98), luma)));
  const gNoise: N = fract(sin(dot(sUv.mul(vec2(127.1, 311.7)).add(uTime.mul(7.3)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
  const withGrain: N = clamp(tinted.add(gNoise.mul(uGrain).mul(midMask)), float(0.0), float(1.0));
  const vd: N = sUv.sub(vec2(0.5, 0.5)).length();
  const vig: N = float(1.0).sub(smoothstep(float(0.54), float(1.04), vd).mul(uVig));
  return vec4(withGrain.mul(vig), 1.0);
})() as N;

// ---- Detail switcher ----
const syncDetailButtons = () => {
  document.querySelectorAll('#details button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.detail === detail));
};
syncDetailButtons();

let passesDirty = true;
let doorDirty = true;
const prevCamPos = new THREE.Vector3(NaN, NaN, NaN);
const prevTarget = new THREE.Vector3(NaN, NaN, NaN);
const markDirty = () => { passesDirty = true; };

const applyDetail = (next: DetailLevel) => {
  detail = next;
  renderer.setPixelRatio(pixelRatioFor(detail));
  renderer.setSize(window.innerWidth, window.innerHeight, true);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = detail === 'detailed';
  if (detail === 'detailed') keySky.shadow.needsUpdate = true;
  deepU.setMode(isPhone() ? 'shade' : 'pom');
  portals.setTier(isPhone() ? 'phone' : 'high');
  const nextRefr = detail === 'detailed' ? 640 : detail === 'balanced' ? 512 : 256;
  if (nextRefr !== refractSize) {
    refractSize = nextRefr;
    refractRT.setSize(refractSize, refractH());
  }
  roadReflectRT.setSize(roadReflW(), roadReflH());
  const treeLodIdx = detail === 'phone' ? 1 : 0;
  for (const tm of treeMeshes) tm.m.geometry = (tm.sp === 'oak' ? oakGeo : mapleGeo).lod[treeLodIdx];
  const paneMat = isPhone() ? barGlassMatPhone : barGlassMatRefract;
  for (const p of barPanes) p.material = paneMat;
  syncCarLod();
  syncDetailButtons();
  passesDirty = true;
  doorDirty = true;
};

const onResize = () => {
  renderer.setSize(window.innerWidth, window.innerHeight, true);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.fov = usePortraitFraming() ? 56 : 45;
  camera.updateProjectionMatrix();
  refractRT.setSize(refractSize, refractH());
  roadReflectRT.setSize(roadReflW(), roadReflH());
  passesDirty = true;
  doorDirty = true;
};
window.addEventListener('resize', onResize);

// ---- Walk & menu bindings ----
const keys = new Set<string>();
window.addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
document.querySelectorAll('#views button').forEach((b) => ((b as HTMLElement).onclick = () => { setView((b as HTMLElement).dataset.view!); markDirty(); }));
document.querySelectorAll('#looks button').forEach((b) => ((b as HTMLElement).onclick = () => { applyLook((b as HTMLElement).dataset.look as LookMode); markDirty(); }));
document.querySelectorAll('#details button').forEach((b) => ((b as HTMLElement).onclick = () => applyDetail((b as HTMLElement).dataset.detail as DetailLevel)));
const ageSlider = document.getElementById('ageSlider') as HTMLInputElement;
const ageVal = document.getElementById('ageVal')!;
ageSlider.value = String(ageYears);
ageVal.textContent = `${ageYears} years`;
ageSlider.oninput = () => {
  const y = Number(ageSlider.value);
  ageVal.textContent = `${y} years`;
  applyAge(y);
  markDirty();
};

const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
let frames = 0, lastMs = measuring ? 0 : performance.now();

function updateMirrorCamera(): void {
  const mPos = mirrorMesh.position;
  reflectCam.position.set(2 * mPos.x - camera.position.x, camera.position.y, camera.position.z);
  const dx = controls.target.x - camera.position.x;
  const dy = controls.target.y - camera.position.y;
  const dz = controls.target.z - camera.position.z;
  reflectCam.lookAt(reflectCam.position.x - dx, reflectCam.position.y + dy, reflectCam.position.z + dz);
  reflectCam.updateMatrixWorld();
}

const eveningApi = {
  frames: 0,
  get detail() { return detail; },
  get look() { return look; },
  backend: isWebGpu ? 'webgpu' : 'webgl',
  draws: 0,
  tris: 0,
  setView: (v: string) => { setView(v); markDirty(); },
  setDetail: applyDetail,
  setLook: (l: LookMode) => { applyLook(l); markDirty(); },
  setAge: (y: number) => {
    ageSlider.value = String(y);
    ageVal.textContent = `${y} years`;
    applyAge(y);
    markDirty();
  },
};
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles }),
};
(window as unknown as Record<string, unknown>).__evening = eveningApi;

function loop(stamp: number): void {
  const now = measuring ? stamp : performance.now();
  const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
  lastMs = now;
  uTime.value = now * 0.001;

  const moveSpd = 6.0 * dt;
  camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  right.crossVectors(fwd, up).normalize();
  if (keys.has('w') || keys.has('arrowup')) { camera.position.addScaledVector(fwd, moveSpd); controls.target.addScaledVector(fwd, moveSpd); }
  if (keys.has('s') || keys.has('arrowdown')) { camera.position.addScaledVector(fwd, -moveSpd); controls.target.addScaledVector(fwd, -moveSpd); }
  if (keys.has('a') || keys.has('arrowleft')) { camera.position.addScaledVector(right, -moveSpd); controls.target.addScaledVector(right, -moveSpd); }
  if (keys.has('d') || keys.has('arrowright')) { camera.position.addScaledVector(right, moveSpd); controls.target.addScaledVector(right, moveSpd); }
  controls.update();

  const moved = prevCamPos.distanceToSquared(camera.position) > 1e-8 || prevTarget.distanceToSquared(controls.target) > 1e-8;
  const needPasses = passesDirty || moved;
  if (needPasses) {
    prevCamPos.copy(camera.position);
    prevTarget.copy(controls.target);
    passesDirty = false;

    // 1. Live street mirror & harbor doorway portal (door only re-renders on init/resize/detail change)
    updateMirrorCamera();
    const portalJobs: Array<Parameters<PortalSystem['renderAll']>[1][number]> = [
      {
        desc: { id: 'mirror', kind: 'mirror', screenFraction: 0.14, distance: camera.position.distanceTo(mirrorMesh.position), visible: true },
        scene,
        camera: reflectCam,
        hide: [mirrorMesh, shopWall, shopSign, mFrame, doorFrameGroup, doorMesh, ...barPanes],
        onTexture: (tex) => {
          if (mirrorPlaneMat.map !== tex) {
            mirrorPlaneMat.map = tex;
            mirrorPlaneMat.needsUpdate = true;
          }
        },
      },
    ];
    if (doorDirty) {
      doorDirty = false;
      portalJobs.push({
        desc: { id: 'door', kind: 'door', screenFraction: 0.12, distance: camera.position.distanceTo(doorMesh.position), visible: true },
        scene: portalScene,
        camera: portalCam,
        onTexture: (tex) => {
          if (doorPlaneMat.map !== tex) {
            doorPlaneMat.map = tex;
            doorPlaneMat.needsUpdate = true;
          }
        },
      });
    }
    portals.renderAll(renderer, portalJobs, Math.max(window.innerWidth, window.innerHeight), true);

    // 2. Planar wet-pavement reflection (exact mirrored camera across y = 0, hides road & ground apron!)
    {
      const prevRT = renderer.getRenderTarget();
      roadReflectCam.fov = camera.fov;
      roadReflectCam.aspect = camera.aspect;
      roadReflectCam.near = camera.near;
      roadReflectCam.far = camera.far;
      roadReflectCam.updateProjectionMatrix();
      roadReflectCam.position.set(camera.position.x, -camera.position.y, camera.position.z);
      roadReflectCam.up.set(0, 1, 0);
      roadReflectCam.lookAt(controls.target.x, -controls.target.y, controls.target.z);
      roadReflectCam.updateMatrixWorld();
      const prevRoadVis = road.visible;
      const prevApronVis = groundApron.visible;
      road.visible = false;
      groundApron.visible = false;
      renderer.setRenderTarget(roadReflectRT);
      renderer.clear(true, true, false);
      renderer.render(scene, roadReflectCam);
      renderer.setRenderTarget(prevRT);
      road.visible = prevRoadVis;
      groundApron.visible = prevApronVis;
    }

    // 3. Opaque bar interior snapshot for window glass refraction on Balanced / Detailed
    if (!isPhone()) {
      const prevRT = renderer.getRenderTarget();
      barPanes.forEach((p) => { p.visible = false; });
      renderer.setRenderTarget(refractRT);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
      renderer.setRenderTarget(prevRT);
      barPanes.forEach((p) => { p.visible = true; });
    }
  }

  // Final frame through `THREE.RenderPipeline`
  pipeline.render();
  frames++;
  eveningApi.frames = frames;
  eveningApi.draws = renderer.info.render.drawCalls;
  eveningApi.tris = renderer.info.render.triangles;
  if (!measuring) requestAnimationFrame(loop);
}
if (measuring) meter({ renderer })!(loop);
else requestAnimationFrame(loop);
