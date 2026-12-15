import * as THREE from 'three/webgpu';
import {
  LampStreakOverlay,
  SteamVentRenderer,
  WaterDisturbers,
  LAMP_HEIGHT,
  LAMP_COLOR_HEX,
  gpu,
  type LampHead,
  type SteamVent,
  type WaterBodyInput,
} from '../../src/index';

const statusEl = document.getElementById('status')!;
const btnNight = document.getElementById('btn-night') as HTMLButtonElement;
const btnDry = document.getElementById('btn-dry') as HTMLButtonElement;
const btnDay = document.getElementById('btn-day') as HTMLButtonElement;
const btnPlunge = document.getElementById('btn-plunge') as HTMLButtonElement;

async function main() {
  const params = new URLSearchParams(window.location.search);
  const forceWebGL = params.get('backend') === 'webgl';
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.appendChild(renderer.domElement);
  await renderer.init();

  const backend = (renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend
    ? 'webgpu'
    : 'webgl';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070a14);
  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.4, 240);
  camera.position.set(0, 9.5, 24);
  camera.lookAt(0, 1.2, -4);

  const hemi = new THREE.HemisphereLight(0x4b6399, 0x101420, 0.7);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe4c4, 0.55);
  sun.position.set(16, 26, 12);
  scene.add(sun);

  // --- 1. Wet road strip + street lamps + LampStreakOverlay ---
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 52),
    new THREE.MeshStandardNodeMaterial({ color: 0x161922, roughness: 0.48, metalness: 0.08 }),
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(-10, 0, -4);
  scene.add(road);

  const lampHeads: LampHead[] = [];
  const poleMat = new THREE.MeshStandardNodeMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.5 });
  const bulbMat = new THREE.MeshBasicNodeMaterial({ color: LAMP_COLOR_HEX });
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, LAMP_HEIGHT, 8);
  const bulbGeo = new THREE.SphereGeometry(0.24, 10, 8);
  for (let i = 0; i < 6; i++) {
    const z = 12 - i * 8;
    const x = i % 2 === 0 ? -15.5 : -4.5;
    lampHeads.push({ x, z });
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(x, LAMP_HEIGHT * 0.5, z);
    scene.add(pole);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(x, LAMP_HEIGHT, z);
    scene.add(bulb);
  }

  const lampStreaks = new LampStreakOverlay(lampHeads, 64);
  scene.add(lampStreaks.mesh);

  // --- 2. Ground Steam Vents (`SteamVentRenderer`) ---
  const vents: SteamVent[] = [
    { x: -12.5, z: 6, district: 'arts' },
    { x: -7.5, z: -2, district: 'downtown' },
    { x: -12.0, z: -10, district: 'arts' },
    { x: -8.0, z: -18, district: 'oldtown' },
  ];
  const steam = new SteamVentRenderer(vents, 96);
  scene.add(steam.mesh);

  // --- 3. Interactive Water Basin with `CrestOcean` + `WaterDisturbers` ---
  const disturbers = new WaterDisturbers({ tier: 'high', span: 28, waterY: 0 });
  const oceanWake = disturbers.asOceanWakeSource();
  const ocean = new gpu.CrestOcean({ waterLevel: 0, chopScale: 0.35 });
  const { mesh: waterMesh, uniforms: oceanU } = ocean.createMesh({
    size: 28,
    segments: 72,
    wake: oceanWake,
  });
  waterMesh.position.set(12, 0, -2);
  scene.add(waterMesh);

  // Moving bodies disturbing the water (2 orbiting spheres + 1 plunging sphere)
  const moverGeo = new THREE.SphereGeometry(0.85, 16, 12);
  const moverA = new THREE.Mesh(moverGeo, new THREE.MeshStandardNodeMaterial({ color: 0x38bdf8, roughness: 0.3 }));
  const moverB = new THREE.Mesh(moverGeo, new THREE.MeshStandardNodeMaterial({ color: 0xf43f5e, roughness: 0.3 }));
  const plunger = new THREE.Mesh(moverGeo, new THREE.MeshStandardNodeMaterial({ color: 0xfbbf24, roughness: 0.25 }));
  scene.add(moverA, moverB, plunger);

  let splashCount = 0;
  let lastSplashKind = 'none';
  disturbers.onSplash((ev) => {
    splashCount++;
    lastSplashKind = `${ev.kind}:${ev.id}`;
  });

  // Prewarm all materials cleanly before the first rendered frame
  const restoreStreaks = lampStreaks.forPrewarm();
  const restoreSteam = steam.forPrewarm();
  await renderer.compileAsync(scene, camera);
  restoreStreaks();
  restoreSteam();

  // State & buttons
  let night = 1.0;
  let wetness = 0.85;
  let plungeY = 4.2;
  let plungeVy = -6.5;

  const setMode = (m: 'night' | 'dry' | 'day') => {
    btnNight.classList.toggle('active', m === 'night');
    btnDry.classList.toggle('active', m === 'dry');
    btnDay.classList.toggle('active', m === 'day');
    if (m === 'night') {
      night = 1.0; wetness = 0.85;
      scene.background = new THREE.Color(0x070a14);
      sun.intensity = 0.55;
    } else if (m === 'dry') {
      night = 1.0; wetness = 0.0;
      scene.background = new THREE.Color(0x090d1a);
      sun.intensity = 0.55;
    } else {
      night = 0.0; wetness = 0.0;
      scene.background = new THREE.Color(0x6ba7e0);
      sun.intensity = 2.2;
    }
  };
  btnNight.onclick = () => setMode('night');
  btnDry.onclick = () => setMode('dry');
  btnDay.onclick = () => setMode('day');
  btnPlunge.onclick = () => { plungeY = 4.6; plungeVy = -8.5; };

  let frames = 0;
  let elapsed = 0;
  let lastT = performance.now();

  (globalThis as unknown as { __fresnel?: unknown }).__fresnel = {
    stats: () => ({
      backend,
      frames,
      draws: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      splashes: splashCount,
    }),
  };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    elapsed += dt;
    frames++;

    // Orbit two water bodies around the basin center (12, 0, -2)
    const ax = 12 + Math.cos(elapsed * 1.15) * 6.5;
    const az = -2 + Math.sin(elapsed * 1.15) * 6.5;
    const bx = 12 + Math.cos(-elapsed * 0.85 + 2.1) * 4.2;
    const bz = -2 + Math.sin(-elapsed * 0.85 + 2.1) * 4.2;
    moverA.position.set(ax, 0.05, az);
    moverB.position.set(bx, 0.05, bz);

    // Periodic bobbing / plunging sphere
    plungeVy -= 12 * dt;
    plungeY += plungeVy * dt;
    if (plungeY < -0.6) {
      plungeY = -0.6;
      plungeVy = 6.2;
    }
    plunger.position.set(12, plungeY, -2);

    const bodies: WaterBodyInput[] = [
      { id: 'orbA', x: ax, y: 0.05, z: az, radius: 0.85 },
      { id: 'orbB', x: bx, y: 0.05, z: bz, radius: 0.85 },
      { id: 'plunge', x: 12, y: plungeY, z: -2, radius: 0.85 },
    ];
    disturbers.step(dt, 12, -2, bodies);
    oceanU.uTime.value = elapsed;
    oceanU.uWakeOrigin.value.set(oceanWake.originX, oceanWake.originZ);

    lampStreaks.update(camera, night, wetness, 120);
    steam.update(dt, camera.position.x, camera.position.z, night, { windX: 0.9, windZ: 0.3 });

    renderer.render(scene, camera);

    if (frames % 15 === 0) {
      statusEl.textContent = `${backend} · draws=${renderer.info.render.calls} · streaks=${lampStreaks.mesh.count} · splashes=${splashCount} (${lastSplashKind})`;
    }
  });
}

main().catch((err) => {
  statusEl.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
