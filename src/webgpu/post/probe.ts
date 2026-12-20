/**
 * A local reflection probe captures a scene into a cube map, then prefilters it by
 * roughness (PMREM) for use as the scene's environment. Pass a simplified scene
 * to bake once, as in Bay, or call step each frame for a rolling capture.
 * Rolling captures alternate work and idle frames, filtering after the sixth face.
 */
import * as THREE from 'three/webgpu';
import { Fn, clamp, cubeTexture, max, positionLocal, select, vec3, vec4 } from 'three/tsl';
import { holdShadows } from '../core/world';

export interface Probe {
  /** Bake the whole cube now at `at` and make it the scene's environment. */
  bake(renderer: THREE.WebGPURenderer, at: THREE.Vector3): void;
  /** Draw the next face at `at`; after the sixth, prefilter and swap it in. */
  step(renderer: THREE.WebGPURenderer, at: THREE.Vector3): void;
  /** The plaza's probe position. */
  home: THREE.Vector3;
  dispose(): void;
}

/** What {@link buildProbe} captures and how. */
export interface ProbeOptions {
  /** Pixels per face before prefiltering. Defaults to 128. */
  size?: 64 | 128 | 256;
  /** The scene to capture; its `environment` receives the prefiltered probe. */
  scene: THREE.Scene;
  /** Hidden while capturing: grass, particles, sprites, flare, debug meshes… (restored afterwards). */
  hide: THREE.Object3D[];
  /** Also hidden while capturing: expensive planar-mirror / wave water (no mirror render inside a probe). */
  hideWhileCapturing?: THREE.Object3D[];
  /** Shown only while capturing: cheap water stand-ins, sky reflection domes. */
  showWhileCapturing?: THREE.Object3D[];
  /** A `SkyMesh`-like sky: its sun disc is hidden and its Mie halo weakened during the capture. */
  sky?: { showSunDisc: { value: number | boolean }; mieCoefficient: { value: number } } | null;
  /** The default probe position (Render Lab: plaza centre, 1.6 m up). */
  home: THREE.Vector3;
}

export function buildProbe(opts: ProbeOptions): Probe {
  const { scene, hide, size = 128 } = opts;
  if (![64, 128, 256].includes(size)) throw new RangeError('Expected a 64, 128 or 256 pixel probe face');
  const hideCap = opts.hideWhileCapturing ?? [];
  const showCap = opts.showWhileCapturing ?? [];
  // Use HalfFloatType (rgba16float): universally renderable & filterable on Safari/iPadOS WebGPU (without
  // float32-filterable) and WebGL 2 (without EXT_color_buffer_float), while clampMat still rejects Inf/NaN cleanly.
  const rawRT = new THREE.CubeRenderTarget(size, {
    type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  rawRT.texture.name = 'probe: scene';
  const cubeRT = new THREE.CubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
  cubeRT.texture.name = 'probe: copy';
  const cube = new THREE.CubeCamera(0.3, 6000, rawRT);
  const clampScene = new THREE.Scene();
  // No isnan() (some compilers drop it): clamp first (inf -> 6e4) so the rescale below can't make inf * 0 = NaN, then
  // reject anything that still fails an ordinary comparison (NaN fails them all). Cap at 16 (as v0.5.0).
  const clampMat = new THREE.NodeMaterial();
  clampMat.side = THREE.BackSide;
  clampMat.depthTest = clampMat.depthWrite = false;
  clampMat.colorNode = Fn(() => {
    const c = cubeTexture(rawRT.texture, positionLocal).rgb.toVar();
    const t = c.r.add(c.g).add(c.b);
    const v = select(t.greaterThanEqual(0).and(t.lessThan(1.0e30)), clamp(c, 0, 6.0e4), vec3(0)).toVar();
    const m = max(max(v.r, v.g), v.b);
    return vec4(select(m.greaterThan(16), v.mul(m.reciprocal().mul(16)), v), 1);
  })();
  const clampGeometry = new THREE.BoxGeometry(10, 10, 10);
  clampScene.add(new THREE.Mesh(clampGeometry, clampMat));
  const copyCube = new THREE.CubeCamera(1, 20, cubeRT);
  // Default layer (opaque scene) plus the sky's layer; sprites and particles are hidden below.
  for (const c of cube.children as THREE.Camera[]) c.layers.enable(1);
  let pmrem: THREE.PMREMGenerator | null = null;
  let envRT: THREE.RenderTarget | null = null;
  let stage = 0; // 0..5 = draw face, 6 = run PMREM prefilter on its own frame (never stacked with a cube draw)
  let stepTick = 0;
  let lastCaptureTime = 0;
  const lastCapturePos = new THREE.Vector3(1e9, 1e9, 1e9);
  const su = opts.sky ?? null;

  /** Render faces [from, to) with the probe's simplifications, then restore the scene. */
  function draw(renderer: THREE.WebGPURenderer, at: THREE.Vector3, from: number, to: number): void {
    for (const c of [cube, copyCube]) {
      if (c.coordinateSystem !== renderer.coordinateSystem) {
        c.coordinateSystem = renderer.coordinateSystem;
        c.updateCoordinateSystem();
        c.updateMatrixWorld(true);
      }
    }
    cube.position.copy(at);
    cube.updateMatrixWorld(true);
    // Low detail, opaque only: no grass, particles, sprites or flare; the cheap water (no mirror render inside a probe).
    const vis = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    const hideCapVis = hideCap.map((o) => o.visible);
    const showCapVis = showCap.map((o) => o.visible);
    for (const o of hideCap) o.visible = false;
    for (const o of showCap) o.visible = true;
    // As in the sky capture: no sun disc and a weaker halo (the sun's light comes from the directional light).
    const disc = su ? su.showSunDisc.value : 0, mie = su ? su.mieCoefficient.value : 0;
    if (su) {
      su.showSunDisc.value = 0;
      su.mieCoefficient.value = mie * 0.25;
    }
    const prevTarget = renderer.getRenderTarget(), prevFace = renderer.getActiveCubeFace(), prevMip = renderer.getActiveMipmapLevel();
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    // The node renderer redraws a live shadow map for every new camera in a frame; the probe's six face cameras
    // would redraw them all six times. Hold every shadow (CSM cascades included) without traversing the whole scene.
    const restoreShadows = holdShadows(scene);
    const cams = cube.children as THREE.PerspectiveCamera[], copies = copyCube.children as THREE.PerspectiveCamera[];
    for (let i = from; i < to; i++) {
      renderer.setRenderTarget(rawRT, i);
      renderer.clear();
      renderer.render(scene, cams[i]);
    }
    for (let i = from; i < to; i++) {
      renderer.setRenderTarget(cubeRT, i);
      renderer.render(clampScene, copies[i]);
    }
    renderer.xr.enabled = prevXr;
    restoreShadows();
    renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    if (su) {
      su.showSunDisc.value = disc;
      su.mieCoefficient.value = mie;
    }
    hideCap.forEach((o, i) => { o.visible = hideCapVis[i]; });
    showCap.forEach((o, i) => { o.visible = showCapVis[i]; });
    hide.forEach((o, i) => { o.visible = vis[i]; });
  }

  function filter(renderer: THREE.WebGPURenderer): void {
    pmrem ??= new THREE.PMREMGenerator(renderer);
    // Prefilter into the same target each time (no allocation per refresh).
    envRT = pmrem.fromCubemap(cubeRT.texture, envRT);
    scene.environment = envRT.texture;
  }

  return {
    home: opts.home.clone(),
    bake(renderer, at) {
      draw(renderer, at, 0, 6);
      filter(renderer);
      stage = 0;
      stepTick = 0;
      lastCapturePos.copy(at);
      lastCaptureTime = performance.now();
    },
    step(renderer, at) {
      const now = performance.now();
      // When stationary, hold the freshly baked probe for 550 ms before starting the next rolling refresh
      // (eliminates constant 7 ms PMREM stalls every 6 frames on static cameras while still catching drifting clouds/boat).
      if (stage === 0 && at.distanceToSquared(lastCapturePos) < 0.12 && now - lastCaptureTime < 550) {
        return;
      }
      // Pace rolling live updates to 1 stage every 2 frames (~4.3 Hz full cube refresh) and run PMREM on stage 6 alone.
      stepTick++;
      if ((stepTick & 1) === 1) return;
      if (stage < 6) {
        draw(renderer, at, stage, stage + 1);
        stage++;
      } else {
        filter(renderer);
        stage = 0;
        lastCapturePos.copy(at);
        lastCaptureTime = now;
      }
    },
    dispose() {
      if (envRT && scene.environment === envRT.texture) scene.environment = null;
      clampGeometry.dispose();
      clampMat.dispose();
      rawRT.dispose();
      cubeRT.dispose();
      envRT?.dispose();
      pmrem?.dispose();
    },
  };
}
