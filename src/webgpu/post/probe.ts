/**
 * A local reflection probe captures a scene into a cube map, then prefilters it by
 * roughness (PMREM) for use as the scene's environment. Pass a simplified scene
 * to bake once or call step each frame for a rolling capture.
 * Rolling captures alternate work and idle frames, filtering after the sixth face.
 */
import * as THREE from 'three/webgpu';
import { Fn, clamp, cubeTexture, max, positionLocal, select, vec3, vec4 } from 'three/tsl';
import { CheckedEnvironment } from '../core/checkedEnvironment';
import { holdShadows } from '../core/world';

/** r188 PMREM internals used to pace `fromCubemap` across frames without changing its output (matches `EnvironmentBake`). */
interface ProbePmremPasses {
  _cubeMapGenerator: { _boxMesh: THREE.Mesh; fromTexture(tex: THREE.Texture, target: THREE.CubeRenderTarget): void; render(target: THREE.CubeRenderTarget, lod: number, material: THREE.Material): void };
  _setSize(size: number): void;
  _allocateTarget(): THREE.CubeRenderTarget;
  _getSourceTarget(depthBuffer?: boolean): THREE.CubeRenderTarget;
  _applyPMREM(target: THREE.CubeRenderTarget): void;
}
const PROBE_SAMPLES = 256;
const PROBE_ROUGH_SAMPLES = 3 * 16 * 16;
const PROBE_ROUGH_LEVELS = 3;
const PROBE_STEP_SAMPLES = 128 * 128 * PROBE_SAMPLES;

export interface Probe {
  /** Bake the whole cube now at `at` and make it the scene's environment. */
  bake(renderer: THREE.WebGPURenderer, at: THREE.Vector3): void;
  /** A rolling capture locks its origin until all faces have been filtered. Omit request
   * for automatic updates, or pass true to start and false to only finish pending work. */
  step(renderer: THREE.WebGPURenderer, at: THREE.Vector3, request?: boolean): void;
  /** True from the first face until publication. */
  readonly capturing: boolean;
  /** Number of complete, prefiltered environments, including synchronous bakes. */
  readonly captures: number;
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
  let env: CheckedEnvironment | null = null;
  const origin = new THREE.Vector3();
  let captures = 0;
  let stage = 0; // 0..5 = draw face, 6 = stepped PMREM prefilter across frames (never one whole _applyPMREM burst)
  let filterQueue: (() => void)[] = [];
  let filterTarget: THREE.CubeRenderTarget | null = null;
  let stepTick = 0;
  let lastCaptureTime = 0;
  const lastCapturePos = new THREE.Vector3(1e9, 1e9, 1e9);
  const eyes = new THREE.CubeCamera(0.3, 6000, null as unknown as THREE.CubeRenderTarget);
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
    try {
      for (let i = from; i < to; i++) {
        renderer.setRenderTarget(rawRT, i);
        renderer.clear();
        renderer.render(scene, cams[i]);
      }
      for (let i = from; i < to; i++) {
        renderer.setRenderTarget(cubeRT, i);
        renderer.render(clampScene, copies[i]);
      }
    } finally {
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
  }

  function faceFilter(renderer: THREE.WebGPURenderer, p: ProbePmremPasses, target: THREE.CubeRenderTarget, level: number, i: number): void {
    if (eyes.coordinateSystem !== renderer.coordinateSystem) {
      eyes.coordinateSystem = renderer.coordinateSystem;
      eyes.updateCoordinateSystem();
    }
    const prevTarget = renderer.getRenderTarget(), prevFace = renderer.getActiveCubeFace(), prevMip = renderer.getActiveMipmapLevel();
    const prevXr = renderer.xr.enabled;
    const own = p._cubeMapGenerator;
    const box = own._boxMesh;
    renderer.xr.enabled = false;
    p._cubeMapGenerator = {
      _boxMesh: box,
      fromTexture: own.fromTexture.bind(own),
      render: (into, lod, material) => {
        if (lod !== level) return;
        box.material = material;
        renderer.setRenderTarget(into, i, lod);
        renderer.render(box as unknown as THREE.Scene, eyes.children[i] as THREE.Camera);
      },
    };
    try {
      p._applyPMREM(target);
    } finally {
      p._cubeMapGenerator = own;
      renderer.xr.enabled = prevXr;
      renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    }
  }

  function queueFilter(renderer: THREE.WebGPURenderer, target: THREE.CubeRenderTarget): void {
    pmrem ??= new THREE.PMREMGenerator(renderer);
    const p = pmrem as unknown as ProbePmremPasses;
    p._setSize(size);
    p._cubeMapGenerator.fromTexture(cubeRT.texture, p._getSourceTarget(false));
    filterTarget = target;
    filterQueue = [];
    const levels = target.texture.mipmaps!.length;
    let batch: (() => void)[] = [];
    let samples = 0;
    const close = () => {
      if (!batch.length) return;
      const all = batch;
      filterQueue.push(() => { for (const f of all) f(); });
      batch = [];
      samples = 0;
    };
    for (let lod = 0; lod < levels; lod++) {
      const each = (size >> lod) ** 2 * (lod === 0 ? 1 : lod < levels - PROBE_ROUGH_LEVELS ? PROBE_SAMPLES : PROBE_ROUGH_SAMPLES);
      for (let i = 0; i < 6; i++) {
        if (samples + each > PROBE_STEP_SAMPLES) close();
        batch.push(() => faceFilter(renderer, p, target, lod, i));
        samples += each;
      }
    }
    close();
  }

  /** False while the last one is still being checked on the GPU or stepping through PMREM levels (`now` runs all steps at once). */
  function filter(renderer: THREE.WebGPURenderer, now = false): boolean {
    pmrem ??= new THREE.PMREMGenerator(renderer);
    const p = pmrem as unknown as ProbePmremPasses;
    p._setSize(size);
    if (now) {
      filterQueue = [];
      env ??= new CheckedEnvironment(renderer, (into) => p._allocateTarget && ((into as THREE.CubeRenderTarget | null) ?? p._allocateTarget()));
      const into = env.begin(() => p._allocateTarget(), true);
      if (!into) return false;
      queueFilter(renderer, into as THREE.CubeRenderTarget);
      while (filterQueue.length) filterQueue.shift()!();
      env.finish();
      scene.environment = env.texture;
      captures++;
      return true;
    }
    env ??= new CheckedEnvironment(renderer, (into) => (into as THREE.CubeRenderTarget | null) ?? p._allocateTarget());
    if (!filterQueue.length) {
      const into = env.begin(() => p._allocateTarget(), false);
      if (!into) return false;
      queueFilter(renderer, into as THREE.CubeRenderTarget);
    }
    const next = filterQueue.shift();
    if (next) next();
    if (filterQueue.length) return false;
    if (filterTarget) env.finish();
    filterTarget = null;
    scene.environment = env.texture;
    captures++;
    return true;
  }

  return {
    home: opts.home.clone(),
    get capturing() { return stage !== 0; },
    get captures() { return captures; },
    bake(renderer, at) {
      draw(renderer, at, 0, 6);
      filter(renderer, true);
      stage = 0;
      stepTick = 0;
      lastCapturePos.copy(at);
      lastCaptureTime = performance.now();
    },
    step(renderer, at, request) {
      const now = performance.now();
      // When stationary, hold the freshly baked probe for 550 ms before starting the next rolling refresh
      // (eliminates constant 7 ms PMREM stalls every 6 frames on static cameras while still catching drifting clouds/boat).
      if (stage === 0 && env?.again) stage = 6; // The last one was no good: filter the same six faces again.
      if (stage === 0 && (request === false ||
          (request === undefined && at.distanceToSquared(lastCapturePos) < 0.12 && now - lastCaptureTime < 550))) {
        return;
      }
      // Pace rolling live updates to 1 stage every 2 frames (~4.3 Hz full cube refresh) and run PMREM on stage 6 alone.
      if (stage === 0 && request === true) stepTick = 1;
      stepTick++;
      if ((stepTick & 1) === 1) return;
      if (stage < 6) {
        if (stage === 0) origin.copy(at);
        draw(renderer, origin, stage, stage + 1);
        stage++;
      } else if (filter(renderer)) {
        stage = 0;
        lastCapturePos.copy(origin);
        lastCaptureTime = now;
      }
    },
    dispose() {
      if (env && scene.environment === env.texture) scene.environment = null;
      clampGeometry.dispose();
      clampMat.dispose();
      rawRT.dispose();
      cubeRT.dispose();
      env?.dispose();
      pmrem?.dispose();
    },
  };
}
