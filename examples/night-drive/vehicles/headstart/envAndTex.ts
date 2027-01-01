/**
 * Procedural environment maps (`PMREMGenerator`) for realistic clearcoat paint & glass reflections,
 * plus micro-flake normal map for metallic automotive paint and soft-touch grain textures.
 */
import * as THREE from 'three/webgpu';
import { EnvironmentBake } from '../../../../src/webgpu/game/environmentBake';
import { gpuIdle } from '../../../../src/webgpu/core/gpuIdle';
import { yieldToPaint } from '../../../../src/core/loadProgress';

async function bakeSteppedEnv(renderer: THREE.WebGPURenderer, envScene: THREE.Scene): Promise<THREE.Texture> {
  const bake = new EnvironmentBake(renderer);
  bake.start(envScene);
  while (bake.pending) {
    bake.step();
    if (bake.pending) {
      await gpuIdle(renderer);
      await yieldToPaint();
    }
  }
  return bake.target!.texture;
}

function buildStudioEnvScene(): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x888f99);

  // Soft neutral overhead cyclorama dome gradient
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xaab1ba, side: THREE.BackSide }),
  );
  envScene.add(dome);
  // Warm-neutral ground bounce floor
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(18, 32),
    new THREE.MeshBasicMaterial({ color: 0x454950, side: THREE.DoubleSide }),
  );
  floor.rotation.x = Math.PI / 2;
  floor.position.y = -3.0;
  envScene.add(floor);

  // Softbox light strips (signature automotive studio highlights across hood, roof & shoulder line!)
  const addSoftbox = (w: number, h: number, pos: [number, number, number], look: [number, number, number], color: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    m.position.set(...pos);
    m.lookAt(...look);
    envScene.add(m);
  };
  addSoftbox(14, 2.2, [0, 7.5, 1.5], [0, 0, 0], 0xffffff);       // main overhead rib
  addSoftbox(12, 1.4, [6.5, 4.2, 4.5], [0, 0.5, 0], 0xfff8ef);   // front-left key strip
  addSoftbox(12, 1.2, [-6.5, 3.8, -3.5], [0, 0.5, 0], 0xe6f0ff); // rear-right rim strip
  addSoftbox(10, 0.9, [8.0, 1.6, 0.0], [0, 0.8, 0], 0xdfe4eb);   // low flank reflection band
  addSoftbox(10, 0.9, [-8.0, 1.6, 0.0], [0, 0.8, 0], 0xdfe4eb);  // opposite flank band

  return envScene;
}

export function makeStudioEnvironment(renderer: THREE.WebGPURenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(buildStudioEnvScene(), 0.035);
  pmrem.dispose();
  return rt.texture;
}

export async function makeStudioEnvironmentAsync(renderer: THREE.WebGPURenderer): Promise<THREE.Texture> {
  return bakeSteppedEnv(renderer, buildStudioEnvScene());
}

function buildNightHighwayEnvScene(): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060912);

  // Restrained moonlight zenith & faint horizon glow so exterior paint traces silhouettes at night
  // without making the interior side of A-pillars glow like daylight.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x0c1322, side: THREE.BackSide }),
  );
  envScene.add(sky);
  const moonBand = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 2.2),
    new THREE.MeshBasicMaterial({ color: 0x3b4b66, side: THREE.DoubleSide }),
  );
  moonBand.position.set(6, 7.5, -5);
  moonBand.lookAt(0, 0, 0);
  envScene.add(moonBand);
  // Subtle sodium/LED highway lamp reflections sweeping hood & windshield
  for (const [x, y, z, col] of [
    [-6, 4.5, 7, 0x705437],
    [7, 4.0, 5, 0x4c586b],
    [0, 3.0, -9, 0x5c221d],
    [0, -2.5, 2, 0x161920],
  ] as const) {
    const p = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 1.6),
      new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }),
    );
    p.position.set(x, y, z);
    p.lookAt(0, 0, 0);
    envScene.add(p);
  }

  return envScene;
}

export function makeNightHighwayEnvironment(renderer: THREE.WebGPURenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(buildNightHighwayEnvScene(), 0.06);
  pmrem.dispose();
  return rt.texture;
}

export async function makeNightHighwayEnvironmentAsync(renderer: THREE.WebGPURenderer): Promise<THREE.Texture> {
  return bakeSteppedEnv(renderer, buildNightHighwayEnvScene());
}

/** Subtle metallic micro-flake normal map giving automotive clearcoat realistic sparkle up close. */
export function makeFlakeNormalTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i++) {
    const h1 = Math.sin(i * 12.9898 + 1.3) * 43758.5453;
    const h2 = Math.sin(i * 78.233 + 4.7) * 24634.6345;
    const nx = ((h1 - Math.floor(h1)) - 0.5) * 0.22;
    const ny = ((h2 - Math.floor(h2)) - 0.5) * 0.22;
    img.data[i * 4] = Math.round((nx + 0.5) * 255);
    img.data[i * 4 + 1] = Math.round((ny + 0.5) * 255);
    img.data[i * 4 + 2] = 248;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.needsUpdate = true;
  return tex;
}

/** Subtle matte grain bump map for automotive soft-touch plastic & dashboard leather. */
export function makeGrainBumpTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i++) {
    const x = i & 255, y = i >> 8;
    const v = 118 + Math.sin(x * 0.65) * 14 + Math.cos(y * 0.72) * 14 + ((Math.sin(i * 47.3) * 43758.54) % 1) * 18;
    const c = Math.max(0, Math.min(255, Math.round(v)));
    img.data[i * 4] = c;
    img.data[i * 4 + 1] = c;
    img.data[i * 4 + 2] = c;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.needsUpdate = true;
  return tex;
}
