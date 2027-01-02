import * as THREE from 'three/webgpu';
import { float, screenCoordinate, select, uniform, vec3 } from 'three/tsl';
import { buildPost, type PostFrame } from '../src/webgpu/post/post';
import { createWorldQuery } from '../src/webgpu/core/world';
import { DEFAULTS, PRESETS } from '../src/webgpu/core/features';
import { GAME_SETTING_OVERRIDES } from '../src/webgpu/game/gamePipeline';
import { EffectsSystem } from '../src/vfx/effects';
import { createGpuRenderer } from '../src/webgpu/core/renderer';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** One lit pixel (or a few) on a dim wall, in pixels of the picture from its upper left. */
export type Light = [x: number, y: number, radiance: number];

const renderers: Record<string, Promise<THREE.WebGPURenderer>> = {};

/**
 * Runs in the page. High's chain over a dim wall with a box before it and a few lit pixels, twice: with the late layer's
 * copy of the picture drawn in full, and without (nothing asks for it). Gives bloom's largest level both times.
 */
export async function bloomOf(width: number, height: number, lights: Light[], forceWebGL = false) {
  const renderer = await (renderers[String(forceWebGL)] ??= createGpuRenderer({ antialias: false, forceWebGL } as never).then((r) => r.renderer as THREE.WebGPURenderer));
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 100);
  camera.position.z = 5;
  const lit = new THREE.MeshBasicNodeMaterial();
  let radiance: N = float(0.8);
  for (const [x, y, much] of lights) {
    const here = screenCoordinate.x.floor().equal(x).and(screenCoordinate.y.floor().equal(y));
    radiance = select(here, uniform(much), radiance);
  }
  lit.colorNode = vec3(radiance, radiance.mul(0.9), radiance.mul(0.7));
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), lit), box = new THREE.Mesh(new THREE.BoxGeometry(), lit);
  box.position.set(0.6, -0.2, 0.52);
  scene.add(wall, box);
  let asked = true;
  const fx = new EffectsSystem({ tier: 'high' });
  Object.defineProperty(fx, 'sceneColorNeeded', { get: () => asked });
  const post = buildPost(createWorldQuery(), renderer, scene, camera,
    { ...DEFAULTS, ...PRESETS.High, ...GAME_SETTING_OVERRIDES, aa: 'SMAA', fog: false, farFog: false, froxelFog: false, volumetric: false, clouds: 'off', ssr: false, contactShadows: false, motionBlur: false, godrays: false, horizonHaze: false, localTonemap: 'off', dof: 'off', bloom: 'energy-conserving', toneMap: 'none' },
    [], null, null, null, { bloomThreshold: true }, fx as never);
  const glow = post.nodes.energyBloom as N;
  glow.threshold.value = 0.9;
  glow.maxLuma.value = 64;
  post.warmedUp();
  const copy = (fx.sceneColor as N).value.renderTarget as THREE.RenderTarget;
  const draw = async (ask: boolean) => {
    asked = ask;
    for (let i = 0; i < 3; i++) {
      (renderer as N)._nodes.nodeFrame.update();
      post.update({ dt: 1 / 60, time: 0, focus: 20, night: 0, sunDir: new THREE.Vector3(0, 1, 0), sunColor: new THREE.Color(1, 1, 1), motionBlurStrength: 0, smokeOn: false } as unknown as PostFrame);
      post.render();
    }
    const level = glow.levels[0] as THREE.RenderTarget;
    const raw = await renderer.readRenderTargetPixelsAsync(level, 0, 0, level.width, level.height) as unknown as Uint16Array;
    // WebGPU pads its rows to 256 bytes.
    const row = raw.length === level.width * level.height * 4 ? level.width * 4 : Math.ceil(level.width * 8 / 256) * 32;
    const red: number[] = [];
    for (let y = 0; y < level.height; y++) for (let x = 0; x < level.width; x++) red.push(THREE.DataUtils.fromHalfFloat(raw[y * row + x * 4]));
    return { red, copied: copy.viewport.width };
  };
  const withCopy = await draw(true), without = await draw(false);
  const worst = Math.max(...withCopy.red.map((a, i) => Math.abs(a - without.red[i])));
  const back = (renderer.backend as N).isWebGPUBackend ? 'webgpu' : 'webgl';
  post.dispose();
  fx.dispose();
  return { back, copied: [withCopy.copied, without.copied], brightest: [Math.max(...withCopy.red), Math.max(...without.red)], sum: [withCopy, without].map((p) => p.red.reduce((a, b) => a + b, 0)), worst };
}
