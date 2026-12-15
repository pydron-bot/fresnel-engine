/**
 * Side-by-side showcase for Task 8 (`ext/look-grade`):
 * Renders a neon street + wet road + shopfront awnings + rooftop neon trims + pastel houses
 * with **Stock AgX (left)** vs **Curbside AgX Grade + CurbsideEnergyBloom + NeonReflectRenderer (right)**.
 */
import * as THREE from 'three/webgpu';
import { Fn, mix, screenUV, texture, uniform, uv, vec4 } from 'three/tsl';
import {
  agxGradeNode,
  backendFromUrl,
  createAgxGradeUniforms,
  DEFAULT_AGX_GRADE_TUNING,
  gpu,
  NeonReflectRenderer,
  packNeonSources,
  createSkyState,
  sampleSky,
  type AgxGradeTuning,
  type NeonSourceInput,
} from '../../src/index';
import { ROOF_NEON_BY_DISTRICT, SHOP_NEON_COLOURS } from '../curbside-city/lookData';
import { CurbsideEnergyBloom } from './curbsideBloom';

/** Curbside's sky keys at an hour: the grade's exposure and how night it is. */
const skyAt = createSkyState();
const sampleGradeTimePreset = (h: number) => sampleSky(h, skyAt);

const statusEl = document.getElementById('status')!;
const dividerEl = document.getElementById('divider')!;

async function main() {
  const info = await gpu.createGpuRenderer({
    forceWebGL: backendFromUrl() === 'webgl',
    onFatal: (m) => { statusEl.textContent = m; },
  });
  const renderer = info.renderer;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.5, 220);
  camera.position.set(0, 10.5, 26);
  camera.lookAt(0, 3.2, -6);

  const hemi = new THREE.HemisphereLight(0x8aa8e8, 0x261a32, 1.2);
  const sun = new THREE.DirectionalLight(0xffe4c0, 2.2);
  sun.position.set(22, 32, 18);
  scene.add(hemi, sun);

  // Wet asphalt road + sidewalks
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x1a1d26, roughness: 0.24, metalness: 0.15 });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(18, 90), roadMat);
  road.rotation.x = -Math.PI / 2;
  scene.add(road);

  const walkMat = new THREE.MeshStandardMaterial({ color: 0x565a66, roughness: 0.8 });
  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(new THREE.BoxGeometry(5, 0.18, 90), walkMat);
    walk.position.set(side * 11.5, 0.09, 0);
    scene.add(walk);
  }

  // Row of Arts/Downtown neon shops + pastel Low Key houses
  const neonSources: NeonSourceInput[] = [];
  const buildingCols = [0x3b3248, 0x2e3b4e, 0x4b3844, 0xd8a8b8, 0x98d0d8, 0xf2d2a2];
  const artsCols = ROOF_NEON_BY_DISTRICT.arts.colours;

  for (let i = 0; i < 6; i++) {
    const z = -22 + i * 9;
    for (const side of [-1, 1]) {
      const h = 6 + ((i * 3 + (side > 0 ? 2 : 0)) % 7);
      const x = side * 15.5;
      const bMat = new THREE.MeshStandardMaterial({
        color: buildingCols[(i + (side > 0 ? 3 : 0)) % buildingCols.length],
        roughness: 0.72,
      });
      const b = new THREE.Mesh(new THREE.BoxGeometry(7.2, h, 7.6), bMat);
      b.position.set(x, h / 2, z);
      scene.add(b);

      // Shopfront awning + neon tube
      const shopCol = SHOP_NEON_COLOURS[(i * 2 + (side > 0 ? 1 : 0)) % SHOP_NEON_COLOURS.length];
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.22, 6.2),
        new THREE.MeshStandardMaterial({ color: 0x242838, roughness: 0.7 }),
      );
      awning.position.set(x - side * 4.2, 2.8, z);
      scene.add(awning);

      const tubeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(shopCol).multiplyScalar(2.8) });
      const tube = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 6.0), tubeMat);
      tube.position.set(x - side * 4.85, 2.55, z);
      scene.add(tube);
      neonSources.push({ x: x - side * 4.85, z, height: 2.4, length: 6.0, color: shopCol });

      // Rooftop neon trim
      const roofCol = artsCols[(i + (side > 0 ? 2 : 0)) % artsCols.length];
      const roofMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(roofCol).multiplyScalar(2.4) });
      const roofTube = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 7.6), roofMat);
      roofTube.position.set(x - side * 3.6, h + 0.12, z);
      scene.add(roofTube);
      neonSources.push({ x: x - side * 3.6, z, height: h, length: 7.6, color: roofCol });
    }
  }

  const packedSources = packNeonSources(neonSources);
  const neonReflect = new NeonReflectRenderer(128);
  scene.add(neonReflect.mesh);

  // Offscreen HDR scene RT + standalone CurbsideEnergyBloom + split-screen composite (Stock AgX vs Curbside AgX Grade)
  const sceneRT = new THREE.RenderTarget(window.innerWidth, window.innerHeight, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const bloom = new CurbsideEnergyBloom();
  const gradeUniforms = createAgxGradeUniforms(DEFAULT_AGX_GRADE_TUNING);
  const neutralUniforms = createAgxGradeUniforms({
    exposure: 1,
    saturation: 1 / 1.24,
    darkSaturation: 1 / 0.9,
    violetShadows: 0,
    roseHighlights: 0,
    pinkMids: 0,
    contrast: 1 / 1.08,
  });
  const uSplit = uniform(0.5);

  const compScene = new THREE.Scene();
  const compCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sceneTexNode = texture(sceneRT.texture);
  const bloomTexNode = texture(bloom.outputTexture);

  const compMat = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
  compMat.colorNode = Fn(() => {
    const hdr = sceneTexNode.sample(uv());
    const withBloom = vec4(hdr.rgb.add(bloomTexNode.sample(uv()).rgb.mul(bloom.uStrength)), 1.0);
    const leftStock = agxGradeNode(hdr, neutralUniforms);
    const rightGraded = agxGradeNode(withBloom, gradeUniforms);
    const side = screenUV.x.greaterThan(uSplit).toFloat();
    return mix(leftStock, rightGraded, side);
  })();
  compScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), compMat));

  const tuning: AgxGradeTuning = { ...DEFAULT_AGX_GRADE_TUNING };
  let hour = 22.0;

  function applyTime(h: number) {
    hour = h;
    const p = sampleGradeTimePreset(h);
    tuning.exposure = p.exposure;
    gradeUniforms.apply(tuning);
    neutralUniforms.setExposure(p.exposure);
    bloom.setNight(p.night, 1.0);
    const bgHex = p.night > 0.7 ? 0x100c24 : p.night > 0.15 ? 0x5c3658 : 0x9ec0e8;
    scene.background = new THREE.Color(bgHex);
    sun.intensity = 2.6 * (1 - p.night * 0.75);
    hemi.intensity = 1.1 + p.night * 0.35;
    document.getElementById('btn-night')!.classList.toggle('on', h === 22);
    document.getElementById('btn-sunset')!.classList.toggle('on', h === 19);
    document.getElementById('btn-day')!.classList.toggle('on', h === 12.5);
  }

  document.getElementById('btn-night')!.onclick = () => applyTime(22);
  document.getElementById('btn-sunset')!.onclick = () => applyTime(19);
  document.getElementById('btn-day')!.onclick = () => applyTime(12.5);
  const bindSlider = (id: string, fn: (v: number) => void) => {
    const el = document.getElementById(id) as HTMLInputElement;
    el.oninput = () => fn(Number(el.value));
  };
  bindSlider('sl-sat', (v) => { tuning.saturation = v; gradeUniforms.apply(tuning); });
  bindSlider('sl-pink', (v) => { tuning.pinkMids = v; gradeUniforms.apply(tuning); });
  bindSlider('sl-vio', (v) => { tuning.violetShadows = v; gradeUniforms.apply(tuning); });
  bindSlider('sl-split', (v) => { uSplit.value = v; dividerEl.style.left = `${v * 100}%`; });

  function resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    sceneRT.setSize(w, h);
  }
  window.addEventListener('resize', resize);
  resize();
  applyTime(new URLSearchParams(location.search).get('hour') ? Number(new URLSearchParams(location.search).get('hour')) : 22);

  let frames = 0;
  function frame(now: number) {
    requestAnimationFrame(frame);
    const t = now * 0.001;
    camera.position.x = Math.sin(t * 0.35) * 2.2;
    camera.lookAt(0, 3.2, -6);

    const p = sampleGradeTimePreset(hour);
    neonReflect.update(packedSources, camera.position, p.night, 0.85, 1.0, { isOnRoad: () => true });

    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);
    bloom.render(renderer, sceneRT.texture, sceneRT.width, sceneRT.height);
    bloomTexNode.value = bloom.outputTexture;
    renderer.setRenderTarget(null);
    renderer.render(compScene, compCam);

    frames++;
    if (frames % 30 === 1) {
      statusEl.textContent = `${info.backendName} · hour ${hour.toFixed(1)} · night ${p.night.toFixed(2)}`;
    }
  }
  requestAnimationFrame(frame);
  Object.assign(window, { lookGradeDemo: { applyTime, tuning, gradeUniforms, bloom, neonReflect } });
}

void main();
