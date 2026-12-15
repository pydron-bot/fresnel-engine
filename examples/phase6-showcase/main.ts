import * as THREE from 'three/webgpu';
import { float, positionWorld, cameraPosition, vec3 } from 'three/tsl';
import {
  WeatherCycle,
  SNOW_SHARE,
  rainSun,
  rainFill,
  createPuddleUniforms,
  puddleOverlayNode,
  createSeeThroughUniforms,
  seeThroughAlphaNode,
  seeThroughRadius,
  fireworksLevel,
  FIREWORKS_COLOURS,
  searchlightHeading,
  sprinklerOn,
  sprinklerAngle,
} from '../../src/index';

const statusEl = document.getElementById('status')!;
const btnRain = document.getElementById('btn-rain') as HTMLButtonElement;
const btnSnow = document.getElementById('btn-snow') as HTMLButtonElement;
const btnDay = document.getElementById('btn-day') as HTMLButtonElement;
const btnCut = document.getElementById('btn-cut') as HTMLButtonElement;

async function main() {
  const renderer = new THREE.WebGPURenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1020);
  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 250);
  camera.position.set(0, 14, 24);
  camera.lookAt(0, 2, 0);

  // Lights
  const hemi = new THREE.HemisphereLight(0x6b8cff, 0x1a1e2e, 0.8);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.4);
  sun.position.set(18, 28, 14);
  scene.add(sun);

  // 1. Wet road with 1:1 puddleOverlayNode (Lagarde ripples + Fresnel sky/lamp specular)
  const puddleU = createPuddleUniforms();
  const roadMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0.08 });
  const viewDir = cameraPosition.sub(positionWorld);
  const puddleOut = puddleOverlayNode(positionWorld.xz, viewDir, vec3(0.11, 0.12, 0.14), float(0.95), puddleU);
  roadMat.colorNode = puddleOut.color;
  roadMat.emissiveNode = puddleOut.emissive;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), roadMat);
  road.rotation.x = -Math.PI / 2;
  scene.add(road);

  // 2. Occluding building with 1:1 seeThroughAlphaNode (4×4 Bayer cutout above SEE_THROUGH_STUB = 0.9 m)
  const seeU = createSeeThroughUniforms();
  const bldgMat = new THREE.MeshStandardNodeMaterial({
    color: 0x3a4a68,
    roughness: 0.65,
    metalness: 0.1,
    alphaTest: 0.5,
  });
  bldgMat.opacityNode = seeThroughAlphaNode(seeU);
  const bldg = new THREE.Mesh(new THREE.BoxGeometry(9, 10, 4.5), bldgMat);
  bldg.position.set(0, 5, 7);
  scene.add(bldg);

  // Player beacon behind the building so the 4×4 Bayer cutout reveals it clearly
  const playerBeacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, 0.65, 2.2, 16),
    new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.4 }),
  );
  playerBeacon.position.set(0, 1.1, 0);
  scene.add(playerBeacon);

  // 3. Rooftop searchlights (`searchlightHeading`)
  const beamGeo = new THREE.ConeGeometry(2.6, 22, 16, 1, true);
  beamGeo.translate(0, 11, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const searchlightSpecs = [
    { x: -12, y: 8, z: -8, heading: 0.3, phase: 0.4 },
    { x: 12, y: 8, z: -8, heading: -0.4, phase: 2.3 },
  ];
  const beams = searchlightSpecs.map((s) => {
    const m = new THREE.Mesh(beamGeo, beamMat);
    m.position.set(s.x, s.y, s.z);
    m.rotation.x = -0.55;
    scene.add(m);
    return m;
  });

  // 4. Midnight fireworks burst sphere (`fireworksLevel`)
  const fwMat = new THREE.MeshBasicMaterial({ color: 0xff408c, transparent: true, opacity: 0.0 });
  const fwMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), fwMat);
  fwMesh.position.set(-7, 13, -12);
  scene.add(fwMesh);

  // 5. Park sprinkler oscillating fan (`sprinklerOn`, `sprinklerAngle`)
  const spMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  const spFan = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 4.5), spMat);
  spFan.position.set(10, 0.35, 2);
  spFan.rotation.x = -Math.PI / 2;
  scene.add(spFan);

  // State & controls
  const weather = new WeatherCycle();
  let mode: 'rain' | 'snow' | 'day' = 'rain';
  let hour = 23.75;
  let cutEnabled = true;
  weather.set(true, 180, false);
  weather.rain = 0.85;
  weather.wetness = 0.92;

  const setActive = (m: 'rain' | 'snow' | 'day') => {
    mode = m;
    btnRain.classList.toggle('active', m === 'rain');
    btnSnow.classList.toggle('active', m === 'snow');
    btnDay.classList.toggle('active', m === 'day');
    if (m === 'rain') {
      weather.snowShare = 0;
      weather.set(true, 180, false);
      weather.rain = 0.85;
      weather.wetness = 0.92;
      hour = 23.75;
      scene.background = new THREE.Color(0x0b1020);
    } else if (m === 'snow') {
      weather.snowShare = SNOW_SHARE;
      weather.set(true, 180, true);
      weather.snow = 0.85;
      weather.cover = 0.85;
      weather.wetness = 0.35;
      hour = 21.5;
      scene.background = new THREE.Color(0x162033);
    } else {
      weather.snowShare = 0;
      weather.set(false, 180, false);
      weather.rain = 0;
      weather.wetness = 0.1;
      weather.snow = 0;
      weather.cover = 0;
      hour = 13.5;
      scene.background = new THREE.Color(0x7ab8e8);
    }
  };
  btnRain.onclick = () => setActive('rain');
  btnSnow.onclick = () => setActive('snow');
  btnDay.onclick = () => setActive('day');
  btnCut.onclick = () => {
    cutEnabled = !cutEnabled;
    btnCut.classList.toggle('active', cutEnabled);
  };

  // Prewarm pipelines before loop
  await renderer.compileAsync(scene, camera);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const backend = (renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL';
  let last = performance.now();
  let elapsed = 0;

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    elapsed += dt;

    weather.step(dt);
    const night = hour >= 20 || hour < 5 ? 1 : 0;
    sun.intensity = (night ? 0.25 : 1.6) * rainSun(weather.rain);
    hemi.intensity = (night ? 0.55 : 1.0) * rainFill(weather.rain);

    puddleU.uWetness.value = weather.wetness;
    puddleU.uRain.value = weather.rain;
    puddleU.uTime.value = elapsed;
    puddleU.uNight.value = night;
    puddleU.uSkyTint.value.set(night ? 0.14 : 0.45, night ? 0.18 : 0.62, night ? 0.32 : 0.85);
    puddleU.uLampColor.value.set(1.0, 0.62, 0.25);

    playerBeacon.position.x = Math.sin(elapsed * 0.8) * 3.5;
    seeU.update(cutEnabled, playerBeacon.position, camera.position, false, 0);
    const radius = seeU.uSeeThrough.value.w;

    for (let i = 0; i < beams.length; i++) {
      beams[i].rotation.y = searchlightHeading(searchlightSpecs[i], elapsed);
      beams[i].visible = night > 0.5;
    }

    const fwLvl = fireworksLevel(hour);
    const fwCycle = (elapsed * 0.9) % 1;
    fwMat.opacity = fwLvl * (1 - fwCycle) * 0.85;
    fwMesh.scale.setScalar(0.5 + fwCycle * 2.8);
    const col = FIREWORKS_COLOURS[Math.floor(elapsed * 0.9) % FIREWORKS_COLOURS.length];
    fwMat.color.setRGB(col[0], col[1], col[2]);

    spFan.visible = sprinklerOn(0, elapsed);
    spFan.rotation.z = sprinklerAngle(0, 0, elapsed);

    renderer.render(scene, camera);
    statusEl.textContent = `${backend} · ${mode} · rain ${weather.rain.toFixed(2)} · wet ${weather.wetness.toFixed(2)} · snow ${weather.cover.toFixed(2)} · fw ${fwLvl.toFixed(2)} · cut ${radius.toFixed(1)}m`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main().catch((err) => {
  statusEl.textContent = `Error: ${String(err)}`;
  console.error(err);
});
