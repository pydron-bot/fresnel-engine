/**
 * Calm harbor promenade scene for the "Brighter than white" HDR feature page.
 *
 * Shows all four comparison subjects in a single steady view across phone portrait, phone landscape, and desktop:
 * - Low sun reflecting across calm bay water (day) / moonlit bay reflections (night)
 * - Clean sunlit white plaster walls and asphalt street (kept strictly <= 1.0 linear by day)
 * - Calm night street with headlights, hooded street lamps, and neon storefront tubes
 * - A small quay brazier fire with gently breathing flames and rising embers (zero sudden flashes)
 *
 * `pipeline.hdrLift` is wired directly into THIS page's own sun, water reflection glints, lamp cores,
 * headlight lenses, neon tubes, and fire materials — zero changes to shared engine or Curbside shaders.
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  max,
  mix,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';

type FloatUniform = ReturnType<typeof uniform<'float'>>;

export type HdrTimeOfDay = 'day' | 'night';

export interface HdrHarborScene {
  readonly scene: THREE.Scene;
  readonly sunDir: THREE.Vector3;
  readonly moonDir: THREE.Vector3;
  setTimeOfDay(mode: HdrTimeOfDay): void;
  update(time: number, dt: number, reducedMotion: boolean): void;
  /** Lightweight analytical estimate of mean HDR screen area for `HdrAreaLimiter`. */
  estimateAreaMean(camera: THREE.PerspectiveCamera, night: number): number;
  dispose(): void;
}

const SUN_AZIMUTH_RAD = THREE.MathUtils.degToRad(4.8);
const SUN_ELEVATION_RAD = THREE.MathUtils.degToRad(7.2);
const MOON_AZIMUTH_RAD = THREE.MathUtils.degToRad(-9.5);
const MOON_ELEVATION_RAD = THREE.MathUtils.degToRad(15.5);

function dirFromAngles(azimuthRad: number, elevationRad: number): THREE.Vector3 {
  const c = Math.cos(elevationRad);
  return new THREE.Vector3(Math.sin(azimuthRad) * c, Math.sin(elevationRad), -Math.cos(azimuthRad) * c).normalize();
}

export function buildHdrHarborScene(hdrLift: FloatUniform): HdrHarborScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c1018);

  const sunDir = dirFromAngles(SUN_AZIMUTH_RAD, SUN_ELEVATION_RAD);
  const moonDir = dirFromAngles(MOON_AZIMUTH_RAD, MOON_ELEVATION_RAD);

  const uNight = uniform(0);
  const uTime = uniform(0);
  const uSunDir = uniform(sunDir.clone());
  const uMoonDir = uniform(moonDir.clone());

  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  // ---- Sky dome (page-local TSL): daytime sky stays <= 0.78 linear; only sun disc + tight corona use hdrLift.
  const skyGeo = track(new THREE.SphereGeometry(420, 48, 28));
  const skyMat = track(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false }));
  skyMat.colorNode = Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition));
    const h = clamp(dir.y, float(0.0), float(1.0));
    const hCurve = pow(h, float(0.55));

    // Day sky gradient: calm, strictly below 0.78 linear away from the sun disc.
    const dayZenith = vec3(0.14, 0.3, 0.62);
    const dayHorizon = vec3(0.58, 0.56, 0.54);
    const dayBase = mix(dayHorizon, dayZenith, hCurve);
    const sunDot = max(dot(dir, uSunDir), float(0.0));
    const warmScatter = pow(sunDot, float(5.0)).mul(float(1.0).sub(smoothstep(float(0.0), float(0.35), h)));
    const daySky = dayBase.add(vec3(0.18, 0.1, 0.04).mul(warmScatter));

    // Tight sun disc + small Mie corona lifted directly by pipeline.hdrLift.
    const sunDisc = smoothstep(float(0.9985), float(0.9990), sunDot);
    const sunCorona = pow(sunDot, float(260.0)).mul(0.85);
    const sunLift = float(1.0).add(hdrLift.mul(8.6));
    const sunColor = vec3(1.0, 0.9, 0.72).mul(sunDisc.mul(1.25).mul(sunLift))
      .add(vec3(1.0, 0.76, 0.48).mul(sunCorona.mul(float(1.0).add(hdrLift.mul(2.8)))));

    // Night sky: dark calm navy with tiny stars and a gentle moon (never glaring).
    const nightZenith = vec3(0.008, 0.015, 0.036);
    const nightHorizon = vec3(0.024, 0.034, 0.062);
    const nightBase = mix(nightHorizon, nightZenith, hCurve);
    const starGrid = floor(dir.xz.div(max(abs(dir.y).add(0.25), float(0.25))).mul(95.0));
    const starHash = fract(sin(dot(starGrid, vec2(127.1, 311.7))).mul(43758.5453));
    const starMask = smoothstep(float(0.992), float(0.999), starHash).mul(smoothstep(float(0.06), float(0.22), dir.y));
    const nightStars = vec3(0.75, 0.84, 1.0).mul(starMask.mul(0.55));
    const moonDot = max(dot(dir, uMoonDir), float(0.0));
    const moonDisc = smoothstep(float(0.9992), float(0.9995), moonDot);
    const moonGlow = pow(moonDot, float(180.0)).mul(0.18);
    const moonColor = vec3(0.82, 0.9, 1.0).mul(moonDisc.mul(1.05).mul(float(1.0).add(hdrLift.mul(2.2))).add(moonGlow));

    const dayTotal = daySky.add(sunColor);
    const nightTotal = nightBase.add(nightStars).add(moonColor);
    return mix(dayTotal, nightTotal, uNight);
  })();
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  // ---- Distant harbor headlands (open center channel keeps low sun unobstructed across the water).
  const headlandMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x3b4552, roughness: 0.96, metalness: 0.0 }));
  const addRidge = (x: number, z: number, sx: number, sy: number, sz: number, ry: number) => {
    const geo = track(new THREE.ConeGeometry(1, 1, 7));
    const mesh = new THREE.Mesh(geo, headlandMat);
    mesh.position.set(x, sy * 0.42 - 0.5, z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.y = ry;
    scene.add(mesh);
  };
  addRidge(-68, -165, 58, 22, 26, 0.35);
  addRidge(-32, -172, 34, 11, 18, 0.9);
  addRidge(64, -162, 54, 19, 24, -0.4);
  addRidge(34, -175, 28, 9, 16, 1.2);

  // ---- Bay water plane (procedural ripples + sky reflection + hdrLift sun glitter / lamp & fire streaks).
  const waterGeo = track(new THREE.PlaneGeometry(360, 240, 1, 1));
  const waterMat = track(new THREE.MeshBasicNodeMaterial());
  waterMat.colorNode = Fn(() => {
    const p = positionWorld.xz;
    const t = uTime;
    const w1 = sin(p.x.mul(0.55).add(p.y.mul(1.15)).add(t.mul(0.95))).mul(0.032);
    const w2 = sin(p.x.mul(-0.92).add(p.y.mul(1.75)).sub(t.mul(0.72))).mul(0.022);
    const w3 = sin(p.x.mul(1.85).sub(p.y.mul(2.4)).add(t.mul(1.3))).mul(0.013);
    const nx = w1.add(w2.mul(0.7)).add(w3);
    const nz = w1.mul(0.6).sub(w2).add(w3.mul(0.8));
    const n = normalize(vec3(nx, float(1.0), nz));

    const v = normalize(cameraPosition.sub(positionWorld));
    const ndotv = max(dot(n, v), float(0.02));
    const fresnel = float(0.05).add(float(0.95).mul(pow(float(1.0).sub(ndotv), float(4.2))));

    // Base water & sky reflection (stays <= 0.65 linear).
    const dayDeep = vec3(0.04, 0.14, 0.24);
    const dayRefl = vec3(0.32, 0.44, 0.56);
    const nightDeep = vec3(0.008, 0.018, 0.036);
    const nightRefl = vec3(0.026, 0.044, 0.075);
    const baseCol = mix(mix(dayDeep, dayRefl, fresnel), mix(nightDeep, nightRefl, fresnel), uNight);

    // Day low-sun glitter path: broad warm sheen <= 0.85 + sharp sparkle crests boosted by hdrLift.
    const hSun = normalize(uSunDir.add(v));
    const nhSun = max(dot(n, hSun), float(0.0));
    const broadGlint = pow(nhSun, float(36.0)).mul(0.58);
    const sharpGlint = pow(nhSun, float(420.0)).mul(1.35);
    const daySunRefl = vec3(1.0, 0.82, 0.54).mul(broadGlint)
      .add(vec3(1.0, 0.88, 0.66).mul(sharpGlint.mul(float(1.0).add(hdrLift.mul(6.8)))));

    // Night calm reflection streaks from the lamps, fire, and neon signs.
    const streak = (x0: number, width: number, distScale: number) =>
      exp(abs(p.x.sub(float(x0)).add(nx.mul(2.4))).mul(float(-width))).mul(exp(p.y.mul(float(distScale))));
    const rippleMod = float(0.55).add(float(0.45).mul(sin(p.y.mul(2.6).add(t.mul(1.5)).add(nx.mul(14.0)))));
    const lampStreak = streak(-4.0, 1.5, 0.09)
      .add(streak(-2.3, 1.5, 0.09))
      .add(streak(3.3, 1.5, 0.09))
      .add(streak(5.2, 1.5, 0.09));
    const fireStreak = streak(-0.9, 1.9, 0.14);
    const neonCyan = streak(5.1, 1.1, 0.11);
    const neonPink = streak(-5.1, 1.1, 0.11);
    const nightLift = float(1.0).add(hdrLift.mul(5.2));
    const nightGlints = vec3(1.0, 0.72, 0.36).mul(lampStreak.mul(0.65).mul(rippleMod).mul(nightLift))
      .add(vec3(1.0, 0.56, 0.18).mul(fireStreak.mul(0.95).mul(rippleMod).mul(nightLift)))
      .add(vec3(0.14, 0.9, 1.0).mul(neonCyan.mul(0.58).mul(rippleMod).mul(nightLift)))
      .add(vec3(1.0, 0.24, 0.72).mul(neonPink.mul(0.58).mul(rippleMod).mul(nightLift)));

    return baseCol.add(mix(daySunRefl, nightGlints, uNight));
  })();
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0, -120);
  scene.add(water);

  // ---- Lighting: calibrated so white stucco walls & asphalt stay <= 1.0 linear by day and dark at night.
  const hemi = new THREE.HemisphereLight(0xaad0ff, 0x5c5852, 1.45);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffe1b8, 1.85);
  keyLight.position.copy(sunDir).multiplyScalar(42);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -18;
  keyLight.shadow.camera.right = 18;
  keyLight.shadow.camera.top = 14;
  keyLight.shadow.camera.bottom = -10;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 90;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  // Gentle sky-bounce fill from behind-left-above representing daylight off the plaza behind the camera.
  const fillLight = new THREE.DirectionalLight(0xdce8fa, 1.65);
  fillLight.position.set(-14, 24, 30);
  scene.add(fillLight);

  // ---- Quay deck, asphalt street, curbs, and crosswalk stripes.
  const roadMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x555961, roughness: 0.82, metalness: 0.0 }));
  const road = new THREE.Mesh(track(new THREE.BoxGeometry(80, 0.6, 18)), roadMat);
  road.position.set(0, 0.3, 12.2);
  road.receiveShadow = true;
  scene.add(road);

  const stripeMat = track(new THREE.MeshStandardNodeMaterial({ color: 0xd0cec6, roughness: 0.9, metalness: 0.0 }));
  for (let i = -3; i <= 3; i++) {
    const dash = new THREE.Mesh(track(new THREE.BoxGeometry(1.5, 0.02, 0.22)), stripeMat);
    dash.position.set(i * 3.1, 0.61, 8.8);
    dash.receiveShadow = true;
    scene.add(dash);
  }

  const quayMat = track(new THREE.MeshStandardNodeMaterial({ color: 0xb7b3aa, roughness: 0.88, metalness: 0.0 }));
  const quay = new THREE.Mesh(track(new THREE.BoxGeometry(80, 0.66, 3.8)), quayMat);
  quay.position.set(0, 0.33, 1.9);
  quay.receiveShadow = true;
  scene.add(quay);

  const seawallMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x8f8c85, roughness: 0.92, metalness: 0.0 }));
  const seawall = new THREE.Mesh(track(new THREE.BoxGeometry(80, 0.8, 0.55)), seawallMat);
  seawall.position.set(0, 0.32, 0.05);
  seawall.receiveShadow = true;
  scene.add(seawall);

  // ---- Sunlit white plaster walls & flanking waterfront buildings (<= 0.86 linear by day!).
  const whiteWallMat = track(new THREE.MeshStandardNodeMaterial({ color: 0xe4e2dc, roughness: 0.94, metalness: 0.0 }));
  const trimMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x3b424d, roughness: 0.72, metalness: 0.1 }));
  const darkWindowMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x202733, roughness: 0.25, metalness: 0.1 }));
  const warmWindowMat = track(new THREE.MeshBasicNodeMaterial());
  warmWindowMat.colorNode = mix(vec3(0.06, 0.09, 0.14), vec3(0.96, 0.72, 0.38).mul(0.88), uNight);

  // Low white stucco parapets framing the open bay (guaranteed visible even on narrow 390×844 portrait).
  const leftParapet = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.92, 0.46)), whiteWallMat);
  leftParapet.position.set(-3.4, 1.08, 0.42);
  leftParapet.castShadow = true;
  leftParapet.receiveShadow = true;
  scene.add(leftParapet);

  const rightParapet = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.92, 0.46)), whiteWallMat);
  rightParapet.position.set(3.4, 1.08, 0.42);
  rightParapet.castShadow = true;
  rightParapet.receiveShadow = true;
  scene.add(rightParapet);

  const addBuilding = (side: -1 | 1, height: number) => {
    const group = new THREE.Group();
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(6.8, height, 4.4)), whiteWallMat);
    body.position.set(0, height / 2, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(7.05, 0.26, 4.65)), trimMat);
    roof.position.set(0, height + 0.13, 0);
    group.add(roof);

    // Broad front-side doorway & glowing interior window
    const awning = new THREE.Mesh(track(new THREE.BoxGeometry(5.2, 0.18, 1.25)), trimMat);
    awning.position.set(-side * 0.4, 2.75, 2.45);
    awning.castShadow = true;
    group.add(awning);

    const win = new THREE.Mesh(track(new THREE.PlaneGeometry(2.6, 1.5)), warmWindowMat);
    win.position.set(-side * 1.1, 1.65, 2.22);
    group.add(win);

    // Inner-facing white plaster return window (catches daylight cleanly at both portrait & landscape angles).
    const innerWin = new THREE.Mesh(track(new THREE.PlaneGeometry(1.5, 1.25)), darkWindowMat);
    innerWin.position.set(-side * 3.41, 1.8, 0.25);
    innerWin.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    group.add(innerWin);

    // Position leaving a generous open center channel (x ∈ [-4.7, +4.7]) so sun & water stay unobstructed.
    group.position.set(side * 8.1, 0.66, 2.6);
    group.rotation.y = -side * 0.22;
    scene.add(group);
    return group;
  };
  const leftShop = addBuilding(-1, 4.6);
  const rightShop = addBuilding(1, 4.9);

  // ---- Neon signs mounted on storefronts (hdrLift wired directly so Phone Night hits > 1.25× easily!).
  const makeNeonMat = (rgb: [number, number, number]) => {
    const mat = track(new THREE.MeshBasicNodeMaterial());
    const base = vec3(rgb[0], rgb[1], rgb[2]);
    // Off/dim tinted glass by day; bright HDR neon tubes at night.
    const dayCol = mix(vec3(0.28, 0.3, 0.34), base, float(0.25));
    const nightCol = base.mul(float(1.22).add(hdrLift.mul(6.8)));
    mat.colorNode = mix(dayCol, nightCol, uNight);
    return mat;
  };
  const neonPinkMat = makeNeonMat([1.0, 0.22, 0.74]);
  const neonCyanMat = makeNeonMat([0.14, 0.94, 1.0]);
  const neonAmberMat = makeNeonMat([1.0, 0.62, 0.14]);

  const addNeonTube = (parent: THREE.Object3D, mat: THREE.Material, len: number, r: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = Math.PI / 2) => {
    const mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(r, r, len, 10)), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
  };
  // Left storefront neon: generous tube radii so Phone tier FXAA/FSR keeps solid HDR core pixels.
  addNeonTube(leftShop, neonPinkMat, 3.8, 0.11, 0.9, 3.35, 2.38);
  addNeonTube(leftShop, neonCyanMat, 3.1, 0.095, 1.15, 2.98, 2.38);
  addNeonTube(leftShop, neonAmberMat, 1.75, 0.1, 3.05, 2.15, 2.34, 0, 0, 0);
  // Inner corner vertical accent visible even on narrow 390×844 portrait
  addNeonTube(leftShop, neonPinkMat, 1.9, 0.11, 3.48, 3.25, 1.45, 0, 0, 0);

  // Right storefront neon: cyan + amber horizontal bars + vertical inner-edge bar
  addNeonTube(rightShop, neonCyanMat, 3.8, 0.11, -0.9, 3.55, 2.38);
  addNeonTube(rightShop, neonAmberMat, 3.1, 0.095, -1.15, 3.15, 2.38);
  addNeonTube(rightShop, neonPinkMat, 1.75, 0.1, -3.05, 2.25, 2.34, 0, 0, 0);
  addNeonTube(rightShop, neonCyanMat, 1.9, 0.11, -3.48, 3.45, 1.45, 0, 0, 0);

  // ---- Street lamps along the quay (4 poles; bulb core wired with hdrLift).
  const poleMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x2a303a, roughness: 0.55, metalness: 0.6 }));
  const lampCoreMat = track(new THREE.MeshBasicNodeMaterial());
  lampCoreMat.colorNode = mix(
    vec3(0.68, 0.66, 0.62),
    vec3(1.0, 0.8, 0.44).mul(float(1.25).add(hdrLift.mul(6.0))),
    uNight,
  );
  const lampLights: THREE.PointLight[] = [];
  for (const lx of [-4.0, -2.3, 3.3, 5.2]) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.085, 3.4, 8)), poleMat);
    pole.position.y = 1.7;
    pole.castShadow = true;
    g.add(pole);

    const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.1, 0.55)), poleMat);
    arm.position.set(0, 3.38, 0.24);
    g.add(arm);

    const hood = new THREE.Mesh(track(new THREE.ConeGeometry(0.32, 0.16, 12)), poleMat);
    hood.position.set(0, 3.42, 0.46);
    g.add(hood);

    // Bold bulb core so Phone tier hits well over 1.25× white.
    const bulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.21, 14, 10)), lampCoreMat);
    bulb.position.set(0, 3.24, 0.46);
    g.add(bulb);

    g.position.set(lx, 0.66, 0.85);
    scene.add(g);

    const pt = new THREE.PointLight(0xffb86c, 0, 14, 2);
    pt.position.set(lx, 3.65, 2.2);
    scene.add(pt);
    lampLights.push(pt);
  }

  // ---- Two calm parked cars on the road with generous HDR headlight lenses (and soft tail markers).
  const headlightMat = track(new THREE.MeshBasicNodeMaterial());
  headlightMat.colorNode = mix(
    vec3(0.76, 0.78, 0.8),
    vec3(1.0, 0.94, 0.82).mul(float(1.25).add(hdrLift.mul(7.75))),
    uNight,
  );
  const taillightMat = track(new THREE.MeshBasicNodeMaterial());
  taillightMat.colorNode = mix(
    vec3(0.42, 0.08, 0.08),
    vec3(1.0, 0.16, 0.1).mul(float(1.15).add(hdrLift.mul(4.5))),
    uNight,
  );
  const wheelMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x1a1d22, roughness: 0.9, metalness: 0.0 }));
  const glassMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x202a38, roughness: 0.18, metalness: 0.3 }));

  const carLights: THREE.PointLight[] = [];
  const addCar = (x: number, z: number, ry: number, bodyColor: number) => {
    const g = new THREE.Group();
    const paint = track(new THREE.MeshStandardNodeMaterial({ color: bodyColor, roughness: 0.38, metalness: 0.2 }));
    const lower = new THREE.Mesh(track(new THREE.BoxGeometry(1.78, 0.62, 3.8)), paint);
    lower.position.y = 0.56;
    lower.castShadow = true;
    lower.receiveShadow = true;
    g.add(lower);

    const cabin = new THREE.Mesh(track(new THREE.BoxGeometry(1.52, 0.52, 1.95)), paint);
    cabin.position.set(0, 1.08, -0.18);
    cabin.castShadow = true;
    g.add(cabin);

    const windshield = new THREE.Mesh(track(new THREE.BoxGeometry(1.44, 0.38, 0.08)), glassMat);
    windshield.position.set(0, 1.08, 0.78);
    g.add(windshield);

    for (const wx of [-0.82, 0.82]) {
      for (const wz of [-1.18, 1.18]) {
        const w = new THREE.Mesh(track(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 14)), wheelMat);
        w.rotation.z = Math.PI / 2;
        w.position.set(wx, 0.3, wz);
        g.add(w);
      }
    }

    // Large, clean headlight lenses facing +Z (towards camera).
    for (const hx of [-0.58, 0.58]) {
      const lamp = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.22, 0.08)), headlightMat);
      lamp.position.set(hx, 0.62, 1.92);
      g.add(lamp);

      const tail = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.14, 0.06)), taillightMat);
      tail.position.set(hx, 0.66, -1.91);
      g.add(tail);
    }

    g.position.set(x, 0.6, z);
    g.rotation.y = ry;
    scene.add(g);

    const beam = new THREE.PointLight(0xffe7c2, 0, 10, 2);
    beam.position.set(x + Math.sin(ry) * 2.5, 1.25, z + Math.cos(ry) * 2.5);
    scene.add(beam);
    carLights.push(beam);
  };
  // Car 1 on right half (ordinary-vs-HDR right side), Car 2 on left half (ordinary side).
  addCar(2.6, 8.6, -0.32, 0x3b4d5f);
  addCar(-3.0, 9.2, 0.3, 0x6b3a34);

  // ---- Small calm quay brazier fire (placed near center-left so divider sweep crosses it directly).
  const brazierGroup = new THREE.Group();
  const stoneMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x6d6a64, roughness: 0.92, metalness: 0.0 }));
  const ironMat = track(new THREE.MeshStandardNodeMaterial({ color: 0x25272d, roughness: 0.65, metalness: 0.65 }));

  const plinth = new THREE.Mesh(track(new THREE.CylinderGeometry(0.46, 0.56, 0.55, 10)), stoneMat);
  plinth.position.y = 0.275;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  brazierGroup.add(plinth);

  const bowl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.54, 0.34, 0.3, 14)), ironMat);
  bowl.position.y = 0.68;
  bowl.castShadow = true;
  brazierGroup.add(bowl);

  const emberMat = track(new THREE.MeshBasicNodeMaterial());
  emberMat.colorNode = Fn(() => {
    const pulse = float(0.94).add(sin(uTime.mul(1.8)).mul(0.06));
    const lift = float(1.0).add(hdrLift.mul(5.2));
    return vec3(1.0, 0.42, 0.08).mul(pulse.mul(1.15).mul(lift));
  })();
  const embers = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 12)), emberMat);
  embers.position.y = 0.8;
  brazierGroup.add(embers);

  // Layered calm flames (no sudden flashes; pure HDR emissive lift on inner core & outer tongues).
  const makeFlameMat = (inner: boolean, phase: number) => {
    const mat = track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const colA = inner ? vec3(1.0, 0.92, 0.64) : vec3(1.0, 0.46, 0.08);
    const colB = inner ? vec3(1.0, 0.72, 0.22) : vec3(0.9, 0.2, 0.04);
    const peakLift = inner ? float(7.8) : float(5.2);
    const baseGain = inner ? float(1.25) : float(1.12);
    mat.colorNode = Fn(() => {
      const p = uv();
      const sway = sin(p.y.mul(5.5).sub(uTime.mul(2.1)).add(float(phase))).mul(0.075).mul(p.y);
      const x = abs(p.x.sub(0.5).add(sway));
      const width = max(float(0.05), float(0.44).mul(float(1.0).sub(pow(p.y, float(0.75)))));
      const shape = smoothstep(width, width.mul(0.28), x).mul(smoothstep(float(0.0), float(0.12), p.y)).mul(smoothstep(float(1.0), float(0.72), p.y));
      const breathe = float(0.93).add(sin(uTime.mul(2.4).add(float(phase))).mul(0.07));
      const grad = mix(colA, colB, p.y);
      return grad.mul(baseGain.mul(breathe).mul(float(1.0).add(hdrLift.mul(peakLift))).mul(shape.mul(0.35).add(0.65)));
    })();
    mat.opacityNode = Fn(() => {
      const p = uv();
      const sway = sin(p.y.mul(5.5).sub(uTime.mul(2.1)).add(float(phase))).mul(0.075).mul(p.y);
      const x = abs(p.x.sub(0.5).add(sway));
      const width = max(float(0.05), float(0.44).mul(float(1.0).sub(pow(p.y, float(0.75)))));
      return smoothstep(width, width.mul(0.2), x).mul(smoothstep(float(0.0), float(0.1), p.y)).mul(smoothstep(float(1.0), float(0.66), p.y));
    })();
    return mat;
  };
  const outerFlameGeo = track(new THREE.PlaneGeometry(0.84, 1.05));
  const innerFlameGeo = track(new THREE.PlaneGeometry(0.52, 0.72));
  const outerFlameMatA = makeFlameMat(false, 0.0);
  const outerFlameMatB = makeFlameMat(false, 2.1);
  const innerFlameMat = makeFlameMat(true, 1.1);

  for (const ry of [0, 0.9, -0.9]) {
    const f = new THREE.Mesh(outerFlameGeo, ry === 0 ? outerFlameMatA : outerFlameMatB);
    f.position.y = 1.24;
    f.rotation.y = ry;
    brazierGroup.add(f);
  }
  const coreA = new THREE.Mesh(innerFlameGeo, innerFlameMat);
  coreA.position.y = 1.14;
  const coreB = new THREE.Mesh(innerFlameGeo, innerFlameMat);
  coreB.position.y = 1.14;
  coreB.rotation.y = 0.85;
  brazierGroup.add(coreA, coreB);

  // Subtle calm ember motes rising smoothly above the brazier.
  const moteGeo = track(new THREE.SphereGeometry(0.035, 6, 6));
  const moteMat = track(new THREE.MeshBasicNodeMaterial());
  moteMat.colorNode = vec3(1.0, 0.65, 0.22).mul(float(1.15).add(hdrLift.mul(4.5)));
  const motes = Array.from({ length: 6 }, (_, i) => {
    const m = new THREE.Mesh(moteGeo, moteMat);
    brazierGroup.add(m);
    return { mesh: m, seed: i * 1.13 };
  });

  brazierGroup.position.set(-0.9, 0.66, 0.9);
  scene.add(brazierGroup);

  const fireLight = new THREE.PointLight(0xff8f3d, 5.5, 8.5, 2);
  fireLight.position.set(-0.9, 1.85, 0.9);
  scene.add(fireLight);

  let mode: HdrTimeOfDay = 'day';
  let animTime = 0;

  function setTimeOfDay(next: HdrTimeOfDay): void {
    mode = next;
    const isNight = next === 'night';
    uNight.value = isNight ? 1 : 0;

    if (isNight) {
      hemi.color.setHex(0x3a5284);
      hemi.groundColor.setHex(0x1b1e28);
      hemi.intensity = 0.42;

      keyLight.color.setHex(0xa8c2ff);
      keyLight.position.copy(moonDir).multiplyScalar(42);
      keyLight.intensity = 0.36;

      fillLight.intensity = 0.12;

      for (const pt of lampLights) pt.intensity = 14.0;
      for (const beam of carLights) beam.intensity = 9.0;
      fireLight.intensity = 7.0;
    } else {
      hemi.color.setHex(0xaad0ff);
      hemi.groundColor.setHex(0x5c5852);
      hemi.intensity = 1.45;

      keyLight.color.setHex(0xffe1b8);
      keyLight.position.copy(sunDir).multiplyScalar(42);
      keyLight.intensity = 1.85;

      fillLight.intensity = 1.65;

      for (const pt of lampLights) pt.intensity = 0;
      for (const beam of carLights) beam.intensity = 0;
      fireLight.intensity = 4.5;
    }
  }

  function update(_time: number, dt: number, reducedMotion: boolean): void {
    const speed = reducedMotion ? 0.25 : 1.0;
    animTime += dt * speed;
    uTime.value = animTime;

    const breathe = reducedMotion ? 1.0 : 0.95 + 0.05 * Math.sin(animTime * 2.1);
    fireLight.intensity = (mode === 'night' ? 7.0 : 4.5) * breathe;

    for (const m of motes) {
      const cycle = (animTime * 0.42 + m.seed) % 1;
      const y = 0.95 + cycle * 1.45;
      const r = 0.08 + cycle * 0.22;
      const ang = m.seed * 4.0 + animTime * 0.65;
      m.mesh.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
      const s = Math.sin(cycle * Math.PI);
      m.mesh.scale.setScalar(Math.max(0.01, s));
    }
  }

  // Analytical area fraction of HDR emitters so GamePipeline's HdrAreaLimiter stays active without GPU readback.
  function estimateAreaMean(camera: THREE.PerspectiveCamera, night: number): number {
    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const screenSolid = Math.max(0.1, vFovRad * vFovRad * camera.aspect);
    if (night < 0.5) {
      // Sun disc (~2.9° radius) + tight corona + narrow water glitter path + small fire
      const sunR = THREE.MathUtils.degToRad(3.1);
      const sunArea = (Math.PI * sunR * sunR) / screenSolid;
      return Math.min(0.06, sunArea * 1.8 + 0.014);
    }
    // Night: 4 lamp bulbs + 4 headlights + neon strips + fire + small moon
    return 0.022;
  }

  setTimeOfDay('day');

  return {
    scene,
    sunDir,
    moonDir,
    setTimeOfDay,
    update,
    estimateAreaMean,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
