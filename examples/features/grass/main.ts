/**
 * Feature showcase: Stylized Standing Grass (`examples/features/grass/main.ts`, Job 105 Round 3).
 *
 * Uses Fresnel Engine's own:
 *   - Procedural tree generator (`DesignedTree` + `grove` from `src/experimental/trees/`)
 *   - Hillaire 2020 physical sky dome (`buildAtmosphere` from `src/webgpu/sky/atmosphere.ts`)
 *   - Warm low golden sun, aerial haze, weathered wooden split-rail fence & gravel path
 *   - Interactive wind & height sliders, `lawn` / `verge` / `meadow` / `beach` buttons,
 *     and drag-to-press grass flattening (blades lie flat above the soil with zero hole).
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { backendFromUrl, tierFromUrlOrDevice } from '../../../src/index';
import { inSteps } from '../../../src/core/steps';
import { DesignedTree } from '../../../src/experimental/trees/grow';
import { grove, treeMaps, type Plant } from '../../../src/experimental/trees/grove';
import { buildAtmosphere } from '../../../src/webgpu/sky/atmosphere';
import {
  createStylizedGrass,
  GRASS_KIND_CODE,
  type GrassKindName,
  type GrassTier,
} from '../../../src/experimental/grass/stylizedGrass';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { clamp, dot, float, floor, fract, mix, positionWorld, sin, smoothstep, texture, uniform, vec2, vec3, vec4 } = TSL as any;

type DemoKind = 'lawn' | 'verge' | 'meadow' | 'beach';

const params = new URLSearchParams(location.search);
const rawTier = (params.get('tier') || tierFromUrlOrDevice()) as GrassTier;
const tier: GrassTier = ['phone', 'low', 'medium', 'high', 'ultra'].includes(rawTier) ? rawTier : 'high';
const forceWebGL = backendFromUrl() === 'webgl';
const initKindRaw = params.get('kind') || 'meadow';
let activeKind: DemoKind = ['lawn', 'verge', 'meadow', 'beach'].includes(initKindRaw) ? (initKindRaw as DemoKind) : 'meadow';
let camMode: 'standing' | 'chase' = params.get('cam') === 'chase' ? 'chase' : 'standing';
let windSpeed = Math.max(0, Math.min(8, Number(params.get('wind') ?? 3.0) || 3.0));
let heightScale = Math.max(0.4, Math.min(1.8, Number(params.get('height') ?? 1.0) || 1.0));

const canvas = document.getElementById('c') as HTMLCanvasElement;
const hudEl = document.getElementById('hud') as HTMLDivElement;
const windInput = document.getElementById('wind') as HTMLInputElement;
const heightInput = document.getElementById('height') as HTMLInputElement;
const windVal = document.getElementById('windVal') as HTMLElement;
const heightVal = document.getElementById('heightVal') as HTMLElement;

const MASK_MIN_X = -56, MASK_MIN_Z = -84, MASK_W = 112, MASK_D = 112;
const MASK_RES = 256;

function pathCenterZAt(wx: number): number {
  return -14.5 + Math.sin(wx * 0.13) * 3.4;
}

function paintMask(rgba: Uint8Array, mode: DemoKind): void {
  for (let r = 0; r < MASK_RES; r++) {
    const wz = MASK_MIN_Z + ((r + 0.5) / MASK_RES) * MASK_D;
    for (let c = 0; c < MASK_RES; c++) {
      const wx = MASK_MIN_X + ((c + 0.5) / MASK_RES) * MASK_W;
      const idx = (r * MASK_RES + c) * 4;

      // Asphalt road + concrete curb on the far right (`wx >= 5.2`)
      if (wx >= 5.15) { rgba[idx] = 0; continue; }

      // Curved gravel park path bisecting foreground field and back grove
      const pz = pathCenterZAt(wx);
      if (Math.abs(wz - pz) < 1.25) { rgba[idx] = 0; continue; }

      let allow = 255;
      let kindCode = GRASS_KIND_CODE[mode as GrassKindName];
      let edge = 255;

      if (mode === 'beach') {
        // Sandy coastal dunes with organic clustered beach-grass tufts!
        const clump = Math.sin(wx * 0.65 + wz * 0.52) * Math.cos(wx * 0.41 - wz * 0.77);
        allow = clump > -0.18 ? 255 : 0;
        edge = Math.round(Math.min(1, Math.max(0.35, (5.15 - wx) / 1.5)) * 255);
      } else if (mode === 'verge') {
        edge = Math.round(Math.min(1, Math.max(0.28, (5.15 - wx) / 1.1)) * 255);
      } else if (mode === 'meadow') {
        // Beyond the gravel path transitions cleanly into clipped lawn near the trees!
        if (wz < pz - 1.25) kindCode = GRASS_KIND_CODE.verge;
        edge = Math.round(Math.min(1, Math.max(0.32, (5.15 - wx) / 1.2)) * 255);
      }

      rgba[idx + 0] = allow;
      rgba[idx + 1] = Math.round(kindCode * 255);
      rgba[idx + 2] = edge;
      rgba[idx + 3] = Math.round((Math.sin(wx * 0.29 + wz * 0.41) * 0.5 + 0.5) * 255);
    }
  }
}

function makeWoodenFence(): THREE.Group {
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardNodeMaterial({ color: 0x6f563d, roughness: 0.94 });
  const railMat = new THREE.MeshStandardNodeMaterial({ color: 0x856a4b, roughness: 0.90 });
  const xs: number[] = [];
  for (let x = -22; x <= 4.2; x += 2.65) xs.push(x);
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const z = pathCenterZAt(x) - 1.65;
    const tilt = Math.sin(i * 2.13) * 0.035;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.16, 0.14), postMat);
    post.position.set(x, 0.55, z);
    post.rotation.set(tilt * 0.6, Math.sin(i * 1.4) * 0.08, tilt);
    post.castShadow = true;
    post.receiveShadow = true;
    g.add(post);
    if (i < xs.length - 1) {
      const nx = xs[i + 1];
      const nz = pathCenterZAt(nx) - 1.65;
      const dx = nx - x, dz = nz - z;
      const len = Math.hypot(dx, dz) + 0.1;
      const yaw = -Math.atan2(dz, dx);
      for (const ry of [0.42, 0.88]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.10, 0.055), railMat);
        rail.position.set((x + nx) * 0.5, ry + Math.sin(i * 3.1) * 0.015, (z + nz) * 0.5 + 0.07);
        rail.rotation.y = yaw;
        rail.castShadow = true;
        rail.receiveShadow = true;
        g.add(rail);
      }
    }
  }
  return g;
}

function makeParkedCar(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.72, 3.9),
    new THREE.MeshStandardNodeMaterial({ color: 0xc9623b, roughness: 0.36, metalness: 0.28 }),
  );
  body.position.y = 0.62;
  body.castShadow = true;
  g.add(body);
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.56, 2.0),
    new THREE.MeshStandardNodeMaterial({ color: 0xf1e8d6, roughness: 0.28, metalness: 0.15 }),
  );
  cab.position.set(0, 1.24, 0.15);
  cab.castShadow = true;
  g.add(cab);
  const wMat = new THREE.MeshStandardNodeMaterial({ color: 0x24262b, roughness: 0.85 });
  for (const sx of [-0.88, 0.88]) {
    for (const sz of [-1.25, 1.25]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12), wMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(sx, 0.32, sz);
      w.castShadow = true;
      g.add(w);
    }
  }
  return g;
}

async function boot(): Promise<void> {
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL,
  });
  const dpr = Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.94;
  await renderer.init();

  const scene = new THREE.Scene();

  // Engine's own Hillaire 2020 physical sky dome + warm low golden side-light behind the grass
  const skySunDir = new THREE.Vector3(-0.74, 0.28, -0.61).normalize();
  const atmosphere = buildAtmosphere(scene, 0);
  atmosphere.update({
    dt: 0,
    time: 0,
    sunDir: skySunDir,
    night: 0,
    mode: 'physical (Hillaire)',
    rayleighSpace: 'LMS',
    weatherMode: 'Clear',
    manualRain: 0,
    manualWind: windSpeed * 0.25,
    manualCloudCov: 0.22,
    manualCloudType: 0.45,
    manualSnow: 0,
    aerosol: 1.05,
    underwater: 0,
    autoExposureOn: false,
    manualExposure: 0.88,
  });
  const hazeColor = atmosphere.horizonColor.clone().lerp(new THREE.Color(0xcfdce3), 0.30);
  scene.fog = new THREE.FogExp2(hazeColor.getHex(), 0.0055);

  const sun = new THREE.DirectionalLight(0xffdfb0, 2.95);
  sun.position.copy(skySunDir).multiplyScalar(48);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 110;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const hemi = new THREE.HemisphereLight(0xaad0f5, 0x625a34, 1.05);
  scene.add(hemi);

  // Live drag-to-press grass deformation field (128x128 RGBA8, recovers softly over ~8 s)
  const PRESS_RES = 128;
  const PRESS_MIN_X = -24, PRESS_MIN_Z = -38, PRESS_W = 48, PRESS_D = 48;
  const pressBytes = new Uint8Array(PRESS_RES * PRESS_RES * 4);
  const pressTex = new THREE.DataTexture(pressBytes, PRESS_RES, PRESS_RES, THREE.RGBAFormat);
  pressTex.minFilter = THREE.LinearFilter;
  pressTex.magFilter = THREE.LinearFilter;
  pressTex.wrapS = THREE.ClampToEdgeWrapping;
  pressTex.wrapT = THREE.ClampToEdgeWrapping;
  pressTex.needsUpdate = true;

  const stampPress = (wx: number, wz: number, radius = 1.05) => {
    const cx = ((wx - PRESS_MIN_X) / PRESS_W) * PRESS_RES;
    const cz = ((wz - PRESS_MIN_Z) / PRESS_D) * PRESS_RES;
    const rp = (radius / PRESS_W) * PRESS_RES;
    const x0 = Math.max(0, Math.floor(cx - rp));
    const x1 = Math.min(PRESS_RES - 1, Math.ceil(cx + rp));
    const z0 = Math.max(0, Math.floor(cz - rp));
    const z1 = Math.min(PRESS_RES - 1, Math.ceil(cz + rp));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, z - cz) / rp;
        if (d < 1) {
          const val = Math.round(Math.min(1, (1 - d * d) * 1.15) * 255);
          const idx = (z * PRESS_RES + x) * 4;
          if (val > pressBytes[idx]) pressBytes[idx] = val;
        }
      }
    }
    pressTex.needsUpdate = true;
  };

  // Uniform switch for ground tone so `lawn` / `verge` / `meadow` / `beach` match blade roots seamlessly!
  const uBeach = uniform(activeKind === 'beach' ? 1 : 0);
  const uLawnTone = uniform(activeKind === 'lawn' ? 1 : 0);

  const groundColorFn = (w: any) => {
    const i = floor(w.mul(0.08));
    const f = fract(w.mul(0.08));
    const u = f.mul(f).mul(float(3).sub(f.mul(2)));
    const h = (p: any) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.545));
    const n = mix(mix(h(i), h(i.add(vec2(1, 0))), u.x), mix(h(i.add(vec2(0, 1))), h(i.add(vec2(1, 1))), u.x), u.y);
    const grassLush = mix(vec3(0.14, 0.25, 0.055), vec3(0.27, 0.36, 0.085), n);
    const meadowCol = mix(grassLush, vec3(0.42, 0.36, 0.14), smoothstep(0.55, 0.88, n).mul(0.28));
    const lawnCol = mix(vec3(0.16, 0.31, 0.075), vec3(0.21, 0.36, 0.092), n);
    const ripple = sin(w.x.mul(1.9).add(w.y.mul(0.75)).add(n.mul(3.5))).mul(0.035);
    const sandCol = mix(vec3(0.56, 0.47, 0.30), vec3(0.67, 0.57, 0.37), n).add(vec3(ripple));
    return mix(mix(meadowCol, lawnCol, uLawnTone), sandCol, uBeach);
  };
  const groundMat = new THREE.MeshLambertNodeMaterial();
  groundMat.colorNode = (() => {
    const w = positionWorld.xz;
    const pz = float(-14.5).add(sin(w.x.mul(0.13)).mul(3.4));
    const onPath = smoothstep(1.5, 0.95, w.y.sub(pz).abs());
    const gravel = mix(vec3(0.48, 0.43, 0.34), vec3(0.58, 0.52, 0.41), fract(sin(dot(floor(w.mul(6)), vec2(12.9, 78.2))).mul(43758.5)));
    return vec4(mix(groundColorFn(w), gravel, onPath), float(1));
  })();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Subtle stone curb + country lane along right edge
  const curb = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.17, 130),
    new THREE.MeshStandardNodeMaterial({ color: 0xbfb399, roughness: 0.90 }),
  );
  curb.position.set(5.35, 0.085, -24);
  curb.castShadow = true;
  curb.receiveShadow = true;
  scene.add(curb);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(8.5, 130),
    new THREE.MeshStandardNodeMaterial({ color: 0x45484f, roughness: 0.88 }),
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(9.75, 0.015, -24);
  road.receiveShadow = true;
  scene.add(road);
  const roadLine = new THREE.Mesh(
    new THREE.PlaneGeometry(0.14, 130),
    new THREE.MeshBasicNodeMaterial({ color: 0xe3dcc8 }),
  );
  roadLine.rotation.x = -Math.PI / 2;
  roadLine.position.set(5.88, 0.022, -24);
  scene.add(roadLine);

  scene.add(makeWoodenFence());

  const car = makeParkedCar();
  car.position.set(7.6, 0, -2.5);
  car.visible = camMode === 'chase';
  scene.add(car);

  // Engine's own procedural trees (`DesignedTree` + `grove` from `src/experimental/trees/`).
  const maps = treeMaps(tier !== 'phone');
  const treeTier = tier === 'phone' ? 'phone' : 'high';
  const rest = () => Promise.resolve();
  const specs: { preset: 'oak_medium' | 'pine_large' | 'aspen_medium' | 'bush_1'; years: number; seed: number; plants: Plant[] }[] = [
    { preset: 'oak_medium', years: 75, seed: 401, plants: [{ x: -11.5, y: 0, z: -22.5, yaw: 0.6, scale: 1.05 }, { x: 16.5, y: 0, z: -23.0, yaw: 2.1, scale: 1.06 }, { x: -24.0, y: 0, z: -34.0, yaw: 1.4, scale: 1.15 }] },
    { preset: 'pine_large', years: 80, seed: 509, plants: [{ x: -19.0, y: 0, z: -26.5, yaw: 0.3, scale: 1.08 }, { x: 1.5, y: 0, z: -31.5, yaw: 1.8, scale: 1.02 }, { x: 22.0, y: 0, z: -35.0, yaw: 2.7, scale: 1.12 }, { x: -6.5, y: 0, z: -39.0, yaw: 0.9, scale: 1.18 }] },
    { preset: 'aspen_medium', years: 65, seed: 617, plants: [{ x: -3.2, y: 0, z: -23.5, yaw: 1.1, scale: 0.98 }, { x: 18.8, y: 0, z: -29.5, yaw: 2.9, scale: 0.96 }] },
    { preset: 'bush_1', years: 35, seed: 733, plants: [{ x: -7.8, y: 0, z: -17.0, yaw: 0.4, scale: 0.95 }, { x: 3.4, y: 0, z: -17.8, yaw: 1.7, scale: 0.85 }, { x: -15.5, y: 0, z: -18.2, yaw: 2.5, scale: 1.05 }] },
  ];
  const stand: { tree: DesignedTree; plants: Plant[] }[] = [];
  for (const s of specs) {
    const tree = await inSteps(DesignedTree.steps({ preset: s.preset, years: s.years, seed: s.seed }, treeTier), rest);
    await inSteps(maps.steps(tree.shape), rest);
    stand.push({ tree, plants: s.plants });
  }
  const forest = grove(stand, maps);
  scene.add(forest.group);

  // Build grass mask & stylized grass system wired to live drag-press texture!
  const maskRgba = new Uint8Array(MASK_RES * MASK_RES * 4);
  paintMask(maskRgba, activeKind);
  const maskTex = new THREE.DataTexture(maskRgba, MASK_RES, MASK_RES, THREE.RGBAFormat);
  maskTex.type = THREE.UnsignedByteType;
  maskTex.colorSpace = THREE.NoColorSpace;
  maskTex.needsUpdate = true;

  const deformNode = (wz: any) => {
    const uvP = vec2(
      wz.x.sub(PRESS_MIN_X).div(PRESS_W),
      wz.y.sub(PRESS_MIN_Z).div(PRESS_D),
    );
    const inside = uvP.x.greaterThan(0).and(uvP.x.lessThan(1)).and(uvP.y.greaterThan(0)).and(uvP.y.lessThan(1));
    const s = texture(pressTex).sample(clamp(uvP, 0, 1));
    return { deform: s, fade: float(1), enabled: inside.select(float(1), float(0)) };
  };

  const grass = createStylizedGrass({
    tier,
    mask: { texture: maskTex, minX: MASK_MIN_X, minZ: MASK_MIN_Z, width: MASK_W, depth: MASK_D },
    groundColorNode: groundColorFn,
    deformNode,
    season: 'Summer',
    heightScale,
    baseY: 0.004,
    receiveShadow: true,
    painterly: true,
  });
  scene.add(grass.group);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.15, 6000);
  const applyCam = () => {
    car.visible = camMode === 'chase';
    if (camMode === 'chase') {
      camera.position.set(4.5, 2.25, 3.6);
      camera.lookAt(1.4, 0.8, -15.0);
    } else {
      camera.position.set(2.4, 1.42, 1.2);
      camera.lookAt(-0.8, 0.72, -16.0);
    }
    camera.updateMatrixWorld();
    for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-cam]')) {
      b.classList.toggle('active', b.dataset.cam === camMode);
    }
  };
  const applyKind = (k: DemoKind) => {
    activeKind = k;
    paintMask(maskRgba, k);
    maskTex.needsUpdate = true;
    uBeach.value = k === 'beach' ? 1 : 0;
    uLawnTone.value = k === 'lawn' ? 1 : 0;
    for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-kind]')) {
      b.classList.toggle('active', b.dataset.kind === k);
    }
  };
  applyCam();
  applyKind(activeKind);

  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-cam]')) {
    b.addEventListener('click', () => { camMode = b.dataset.cam as 'standing' | 'chase'; applyCam(); });
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-kind]')) {
    b.addEventListener('click', () => applyKind(b.dataset.kind as DemoKind));
  }
  windInput.value = String(windSpeed);
  windVal.textContent = `${windSpeed.toFixed(1)} m/s`;
  windInput.addEventListener('input', () => {
    windSpeed = Number(windInput.value);
    windVal.textContent = `${windSpeed.toFixed(1)} m/s`;
  });
  heightInput.value = String(heightScale);
  heightVal.textContent = `${heightScale.toFixed(2)}×`;
  heightInput.addEventListener('input', () => {
    heightScale = Number(heightInput.value);
    heightVal.textContent = `${heightScale.toFixed(2)}×`;
    grass.setHeightScale(heightScale);
  });

  // Drag-to-press raycaster against y = 0 ground plane
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPt = new THREE.Vector3();
  let dragging = false;
  const pressAtEvent = (e: PointerEvent) => {
    ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
    ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    if (raycaster.ray.intersectPlane(groundPlane, hitPt)) {
      stampPress(hitPt.x, hitPt.z, 1.15);
    }
  };
  canvas.addEventListener('pointerdown', (e) => { dragging = true; pressAtEvent(e); });
  window.addEventListener('pointermove', (e) => { if (dragging) pressAtEvent(e); });
  window.addEventListener('pointerup', () => { dragging = false; });

  window.addEventListener('resize', () => {
    const r = Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 2);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(r);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  await forest.warm(renderer, scene, camera);

  const env = {
    time: 0,
    windX: windSpeed * 0.96,
    windZ: windSpeed * 0.28,
    rain: 0,
    dew: 0.22,
    snowCover: 0,
    night: 0,
    season: 'Summer' as const,
    heightScale,
    sunDir: skySunDir,
    sunColor: new THREE.Color(1.0, 0.90, 0.72),
  };

  let tPrev = performance.now();
  let frameCount = 0;
  let lastHud = 0;
  let decayAcc = 0;
  const dtSamples: number[] = [];
  const backendName = forceWebGL ? 'WebGL 2' : (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';

  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - tPrev) / 1000);
    tPrev = now;
    env.time += dt;
    env.windX = windSpeed * 0.96;
    env.windZ = windSpeed * 0.28;
    env.heightScale = heightScale;

    // Gentle spring recovery for trodden grass (~8 s)
    decayAcc += dt;
    if (decayAcc > 0.12) {
      let dirty = false;
      const stepSub = Math.max(1, Math.round(decayAcc * 32));
      decayAcc = 0;
      for (let i = 0; i < pressBytes.length; i += 4) {
        if (pressBytes[i] > 0) {
          pressBytes[i] = Math.max(0, pressBytes[i] - stepSub);
          dirty = true;
        }
      }
      if (dirty) pressTex.needsUpdate = true;
    }

    forest.update(camera, dt, Math.max(0.1, windSpeed * 0.25), 1, -1);
    grass.update(camera, env);
    renderer.render(scene, camera);
    dtSamples.push(dt * 1000);
    if (dtSamples.length > 60) dtSamples.shift();
    frameCount++;
    if (now - lastHud > 250) {
      lastHud = now;
      const sorted = [...dtSamples].sort((a, b) => a - b);
      const med = sorted[sorted.length >> 1] ?? 0;
      hudEl.innerHTML =
        `<b>Stylized Standing Grass</b>` +
        `${backendName} · ${tier} · ${activeKind}<br>` +
        `${grass.drawCount} draws · ${grass.triangleCount.toLocaleString()} tris<br>` +
        `frame ${med.toFixed(1)} ms` +
        `<span class="hint">Drag across the grass to press it flat</span>`;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  (window as unknown as Record<string, unknown>).__grassLab = {
    ready: () => frameCount >= 8,
    setCam: (m: 'standing' | 'chase') => { camMode = m; applyCam(); },
    setKind: (k: DemoKind) => applyKind(k),
    setWind: (v: number) => { windSpeed = v; windInput.value = String(v); windVal.textContent = `${v.toFixed(1)} m/s`; },
    setHeight: (v: number) => { heightScale = v; heightInput.value = String(v); heightVal.textContent = `${v.toFixed(2)}×`; grass.setHeightScale(v); },
    pressLine: (x0: number, z0: number, x1: number, z1: number, r = 1.05) => {
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        stampPress(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, r);
      }
    },
    stats: () => {
      const sorted = [...dtSamples].sort((a, b) => a - b);
      return {
        backend: backendName,
        tier,
        kind: activeKind,
        cam: camMode,
        draws: grass.drawCount,
        tris: grass.triangleCount,
        clumps: grass.instanceCount,
        frameMedMs: +(sorted[sorted.length >> 1] ?? 0).toFixed(2),
      };
    },
  };

  window.addEventListener('beforeunload', () => {
    grass.dispose();
    forest.dispose();
    atmosphere.dispose();
    maskTex.dispose();
    pressTex.dispose();
    renderer.dispose();
  });
}

void boot();
