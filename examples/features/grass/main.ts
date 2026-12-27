/**
 * Feature showcase: Stylized Standing Grass (`examples/features/grass/main.ts`).
 *
 * Matches the warm painterly meadow/park target look:
 *   - Meadow (foreground left): tall sweeping 40–70 cm blades, dry straw clumps, daisies, buttercups & feathery seed plumes.
 *   - Verge (beside the stone curb & asphalt road): uneven 15–30 cm tufts catching low golden sunlight.
 *   - Mown park lawn (midground/background beyond the winding path): neat 4–7 cm grass with soft mower stripes.
 *   - Sculptural shade trees casting dappled shadows, warm coastal afternoon sky, rolling breeze waves.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { backendFromUrl, tierFromUrlOrDevice } from '../../../src/index';
import {
  createStylizedGrass,
  GRASS_KIND_CODE,
  type GrassTier,
} from '../../../src/experimental/grass/stylizedGrass';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { clamp, dot, float, floor, fract, mix, positionWorld, sin, smoothstep, vec2, vec3, vec4 } = TSL as any;

const params = new URLSearchParams(location.search);
const rawTier = (params.get('tier') || tierFromUrlOrDevice()) as GrassTier;
const tier: GrassTier = ['phone', 'low', 'medium', 'high', 'ultra'].includes(rawTier) ? rawTier : 'high';
const forceWebGL = backendFromUrl() === 'webgl';
let camMode: 'standing' | 'chase' = params.get('cam') === 'chase' ? 'chase' : 'standing';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const hudEl = document.getElementById('hud') as HTMLDivElement;

function buildParkMask(): { texture: THREE.DataTexture; minX: number; minZ: number; width: number; depth: number } {
  const minX = -60, minZ = -90, width = 120, depth = 120;
  const W = 256, H = 256;
  const rgba = new Uint8Array(W * H * 4);
  for (let r = 0; r < H; r++) {
    const wz = minZ + ((r + 0.5) / H) * depth;
    for (let c = 0; c < W; c++) {
      const wx = minX + ((c + 0.5) / W) * width;
      const idx = (r * W + c) * 4;

      // Asphalt road + concrete stone curb on the right edge (`wx >= 5.2`)
      if (wx >= 5.15) { rgba[idx] = 0; continue; }

      // Curved gravel park path separating foreground wild meadow/verge from mown park lawn
      const pathCenterZ = -13.5 + Math.sin(wx * 0.14) * 3.8;
      if (Math.abs(wz - pathCenterZ) < 1.35) { rgba[idx] = 0; continue; }

      let kind = GRASS_KIND_CODE.meadow;
      let allow = 255;
      let edge = 255;

      if (wz < pathCenterZ - 1.35) {
        // Neat mown park lawn beyond the winding path
        kind = GRASS_KIND_CODE.lawn;
      } else {
        // Smooth organic blend from tall wild meadow (left) into uneven verge beside the curb (right)!
        const edgeMix = Math.max(0, Math.min(1, (wx - 0.1) / 3.8));
        kind = GRASS_KIND_CODE.meadow * (1 - edgeMix) + GRASS_KIND_CODE.verge * edgeMix;
        edge = Math.round(Math.min(1, Math.max(0.30, (5.15 - wx) / 1.3)) * 255);
        // Organic bare sunlit dirt pockets right in the foreground meadow!
        const pocket = Math.sin(wx * 0.85 + wz * 0.65) * Math.cos(wx * 0.48 - wz * 0.72);
        if (pocket > 0.72 && wz > -7 && wz < -1.5 && wx > -2.5 && wx < 2.8) {
          allow = 100;
        }
      }
      rgba[idx + 0] = allow;
      rgba[idx + 1] = Math.round(kind * 255);
      rgba[idx + 2] = edge;
      rgba[idx + 3] = Math.round((Math.sin(wx * 0.29 + wz * 0.41) * 0.5 + 0.5) * 255);
    }
  }
  const tex = new THREE.DataTexture(rgba, W, H, THREE.RGBAFormat);
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return { texture: tex, minX, minZ, width, depth };
}

function makeShadeTree(x: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);

  const bark = new THREE.MeshStandardNodeMaterial({ color: 0x5c422c, roughness: 0.92 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.48, 4.2, 10), bark);
  trunk.position.y = 2.05;
  trunk.rotation.z = 0.05;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  // Connected limbs springing right out of the upper trunk (zero floating sticks!)
  const branchOffsets: [number, number, number, number, number, number][] = [
    [-0.9, 4.1, 0.25, 0.55, 0, -0.15],
    [1.0, 4.2, -0.35, -0.52, 0, 0.18],
    [0.08, 4.4, 0.85, 0.08, 0, -0.46],
    [-0.1, 4.3, -0.82, -0.12, 0, 0.42],
  ];
  for (const [bx, by, bz, rz, ry, rx] of branchOffsets) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.22, 2.8, 8), bark);
    b.position.set(bx, by, bz);
    b.rotation.set(rx, ry, rz);
    b.castShadow = true;
    g.add(b);
  }

  const leafA = new THREE.MeshStandardNodeMaterial({ color: 0x3f6428, roughness: 0.88 });
  const leafB = new THREE.MeshStandardNodeMaterial({ color: 0x5d822e, roughness: 0.84 });
  const leafC = new THREE.MeshStandardNodeMaterial({ color: 0x779636, roughness: 0.82 });
  const puffs: [number, number, number, number, number][] = [
    [0.0, 6.2, 0.0, 2.6, 1],
    [-2.1, 5.4, 0.6, 2.0, 0],
    [2.2, 5.5, -0.5, 2.1, 1],
    [-1.1, 5.8, -1.8, 1.9, 0],
    [1.2, 5.7, 1.6, 1.9, 1],
    [-0.6, 7.0, -0.2, 1.8, 2],
    [1.3, 6.8, -0.8, 1.6, 2],
    [-2.6, 6.0, -0.6, 1.5, 1],
    [2.7, 6.0, 0.8, 1.5, 2],
  ];
  for (const [px, py, pz, r, tierL] of puffs) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), tierL === 2 ? leafC : tierL === 1 ? leafB : leafA);
    m.scale.set(1.24, 0.68, 1.12);
    m.position.set(px, py, pz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

function makeParkedCar(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.72, 3.9),
    new THREE.MeshStandardNodeMaterial({ color: 0xd9683f, roughness: 0.34, metalness: 0.25 }),
  );
  body.position.y = 0.62;
  body.castShadow = true;
  g.add(body);
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.56, 2.0),
    new THREE.MeshStandardNodeMaterial({ color: 0xf4ead8, roughness: 0.28, metalness: 0.15 }),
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
  renderer.toneMappingExposure = 0.96;
  await renderer.init();

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xd9e1d8, 0.0048);

  // Warm coastal blue afternoon sky dome with soft cream cumulus puffs behind the meadow
  const skySunDir = new THREE.Vector3(-0.34, 0.28, -0.90).normalize();
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
  const dSky = positionWorld.normalize();
  const hSky = clamp(dSky.y, 0, 1);
  const sunDot = clamp(dot(dSky, vec3(skySunDir.x, skySunDir.y, skySunDir.z)), 0, 1);
  const baseSky = mix(vec3(0.84, 0.85, 0.74), vec3(0.24, 0.50, 0.82), smoothstep(0.0, 0.38, hSky));
  const cloudP = sin(dSky.x.mul(5.8).add(dSky.z.mul(2.1))).mul(sin(dSky.z.mul(6.4).sub(dSky.x.mul(1.8)))).mul(0.5).add(0.5);
  const clouds = smoothstep(0.46, 0.82, cloudP).mul(smoothstep(0.04, 0.20, hSky)).mul(0.68);
  skyMat.colorNode = vec4(
    mix(baseSky, vec3(1.0, 0.95, 0.84), clouds).add(vec3(1.15, 0.86, 0.48).mul(sunDot.pow(12.0).mul(0.75))),
    float(1),
  );
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(180, 24, 16), skyMat));

  // Warm low golden sun positioned behind the meadow for luminous blade translucency!
  const sun = new THREE.DirectionalLight(0xffe1a8, 2.85);
  sun.position.copy(skySunDir).multiplyScalar(42);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -28;
  sun.shadow.camera.right = 28;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -28;
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 96;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const hemi = new THREE.HemisphereLight(0x9bc0ea, 0x5c5328, 0.92);
  scene.add(hemi);

  // Softly painted ground plane (exact same colour function passed to StylizedGrass roots!)
  const groundColorFn = (w: any) => {
    const i = floor(w.mul(0.08));
    const f = fract(w.mul(0.08));
    const u = f.mul(f).mul(float(3).sub(f.mul(2)));
    const h = (p: any) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.545));
    const n = mix(mix(h(i), h(i.add(vec2(1, 0))), u.x), mix(h(i.add(vec2(0, 1))), h(i.add(vec2(1, 1))), u.x), u.y);
    const pathCenterZ = float(-13.5).add(sin(w.x.mul(0.14)).mul(3.8));
    const onPath = smoothstep(1.65, 1.0, w.y.sub(pathCenterZ).abs());
    const lush = mix(vec3(0.14, 0.24, 0.055), vec3(0.29, 0.36, 0.085), n);
    const dry = mix(lush, vec3(0.46, 0.37, 0.14), smoothstep(0.55, 0.85, n).mul(0.42));
    return mix(dry, vec3(0.64, 0.56, 0.42), onPath);
  };
  const groundMat = new THREE.MeshLambertNodeMaterial();
  groundMat.colorNode = vec4(groundColorFn(positionWorld.xz), float(1));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Beveled stone curb + sunlit asphalt road along the right edge
  const curbMat = new THREE.MeshStandardNodeMaterial({ color: 0xbfb399, roughness: 0.88 });
  const curb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 120), curbMat);
  curb.position.set(5.35, 0.09, -20);
  curb.castShadow = true;
  curb.receiveShadow = true;
  scene.add(curb);
  const roadMat = new THREE.MeshStandardNodeMaterial({ color: 0x4b4e54, roughness: 0.86 });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(8, 120), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(9.5, 0.02, -20);
  road.receiveShadow = true;
  scene.add(road);
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 120), new THREE.MeshBasicNodeMaterial({ color: 0xe9e2cf }));
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(5.88, 0.025, -20);
  scene.add(stripe);

  // Sculptural coastal town backdrop houses + shade trees casting crisp shadows across the lawn
  scene.add(makeShadeTree(7.8, -11.5, 1.35));
  scene.add(makeShadeTree(-8.5, -22.0, 1.25));
  scene.add(makeShadeTree(2.8, -31.0, 1.15));
  const houseColors = [0xe8d9bf, 0xdfb49b, 0xdfe4d8, 0xedd3a9];
  const roofMat = new THREE.MeshStandardNodeMaterial({ color: 0xb36947, roughness: 0.88 });
  const winMat = new THREE.MeshBasicNodeMaterial({ color: 0x3b4d63 });
  for (let i = 0; i < 6; i++) {
    const h = 4.6 + (i % 3) * 1.6;
    const x = -22 + i * 7.6, z = -48 - (i % 2) * 3.5;
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(5.8, h, 5.2),
      new THREE.MeshStandardNodeMaterial({ color: houseColors[i % houseColors.length], roughness: 0.86 }),
    );
    m.position.set(x, h * 0.5, z);
    m.receiveShadow = true;
    scene.add(m);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.5, 5.6), roofMat);
    roof.position.set(x, h + 0.25, z);
    scene.add(roof);
    for (let wx = -1.6; wx <= 1.61; wx += 1.6) {
      const wn = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.05), winMat);
      wn.position.set(x + wx, h * 0.62, z + 2.63);
      scene.add(wn);
    }
  }

  const car = makeParkedCar();
  car.position.set(7.6, 0, -2.5);
  car.visible = camMode === 'chase';
  scene.add(car);

  // Build our dense Round-2 Stylized Grass!
  const mask = buildParkMask();
  const grass = createStylizedGrass({
    tier,
    mask,
    groundColorNode: groundColorFn,
    season: 'Summer',
    baseY: 0.004,
    receiveShadow: true,
    painterly: true,
  });
  scene.add(grass.group);

  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.15, 260);
  const applyCam = () => {
    car.visible = camMode === 'chase';
    if (camMode === 'chase') {
      camera.position.set(4.6, 2.35, 3.6);
      camera.lookAt(1.8, 0.65, -14.0);
    } else {
      camera.position.set(2.8, 1.38, 1.2);
      camera.lookAt(-0.4, 0.55, -14.0);
    }
    camera.updateMatrixWorld();
    for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-cam]')) {
      b.classList.toggle('active', b.dataset.cam === camMode);
    }
  };
  applyCam();
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-cam]')) {
    b.addEventListener('click', () => {
      camMode = b.dataset.cam as 'standing' | 'chase';
      applyCam();
    });
  }

  window.addEventListener('resize', () => {
    const r = Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 2);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(r);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  const env = {
    time: 0,
    windX: 3.1,
    windZ: 0.85,
    rain: 0,
    dew: 0.25,
    snowCover: 0,
    night: 0,
    season: 'Summer' as const,
    sunDir: skySunDir,
    sunColor: new THREE.Color(1.0, 0.90, 0.70),
  };

  let tPrev = performance.now();
  let frameCount = 0;
  let lastHud = 0;
  const dtSamples: number[] = [];
  const backendName = forceWebGL ? 'WebGL 2' : (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';

  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - tPrev) / 1000);
    tPrev = now;
    env.time += dt;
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
        `${backendName} · ${tier} · ${camMode}<br>` +
        `${grass.drawCount} draws · ${grass.triangleCount.toLocaleString()} tris<br>` +
        `${grass.instanceCount.toLocaleString()} clumps · frame ${med.toFixed(1)} ms`;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  (window as unknown as Record<string, unknown>).__grassLab = {
    ready: () => frameCount >= 6,
    setCam: (m: 'standing' | 'chase') => { camMode = m; applyCam(); },
    stats: () => {
      const sorted = [...dtSamples].sort((a, b) => a - b);
      return {
        backend: backendName,
        tier,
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
    mask.texture.dispose();
    renderer.dispose();
  });
}

void boot();
