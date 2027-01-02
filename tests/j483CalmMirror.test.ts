import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  CALM_MIRROR_FULL_STATE,
  CALM_MIRROR_MAX_STATE,
  calmMirrorWeight,
  isWaterInView,
  OpenWaterPro,
  updateMirrorCamera,
} from '../src/experimental/openWaterPro';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const gpu = { backend: { isWebGPUBackend: true } } as unknown as THREE.WebGPURenderer;
const coast = { depthAt: (x: number) => -x / 20, coastSize: 200, coastResolution: 32 };

function makeMockRenderer(width = 1920, height = 1080, coordSystem: THREE.CoordinateSystem = THREE.WebGPUCoordinateSystem) {
  let target: THREE.RenderTarget | null = null;
  const clearColor = new THREE.Color(0.1, 0.2, 0.3);
  let clearAlpha = 0.75;
  const renderCalls: { scene: THREE.Scene; camera: THREE.Camera; target: THREE.RenderTarget | null; clearAlpha: number; autoClear: boolean; waterVisible: boolean; hideVisible: boolean[] }[] = [];
  const state = {
    autoClear: false,
    coordinateSystem: coordSystem,
    info: { render: { drawCalls: 10 } },
    throwOnRender: false,
    watchedWater: null as THREE.Object3D | null,
    watchedHide: [] as THREE.Object3D[],
    getDrawingBufferSize: (out: THREE.Vector2) => out.set(width, height),
    getRenderTarget: () => target,
    setRenderTarget: (rt: THREE.RenderTarget | null) => {
      target = rt;
    },
    getClearColor: (out: THREE.Color) => out.copy(clearColor),
    getClearAlpha: () => clearAlpha,
    setClearColor: (c: THREE.ColorRepresentation, a?: number) => {
      clearColor.set(c);
      if (a !== undefined) clearAlpha = a;
    },
    render: (scene: THREE.Scene, camera: THREE.Camera) => {
      if (state.throwOnRender) throw new Error('boom');
      renderCalls.push({
        scene,
        camera,
        target,
        clearAlpha,
        autoClear: state.autoClear,
        waterVisible: state.watchedWater?.visible ?? false,
        hideVisible: state.watchedHide.map((o) => o.visible),
      });
      state.info.render.drawCalls += 17;
    },
  };
  return {
    renderer: state as unknown as THREE.WebGPURenderer,
    state,
    renderCalls,
    getTarget: () => target,
    getClearColor: () => clearColor.clone(),
    getClearAlpha: () => clearAlpha,
  };
}

function makeCamera(pos: [number, number, number], target: [number, number, number], fov = 42, aspect = 16 / 9, near = 0.5, far = 1750): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(fov, aspect, near, far);
  cam.position.set(...pos);
  cam.lookAt(...target);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  return cam;
}

describe('calm planar mirror math', () => {
  it('fades smoothly from 1 to 0 with zero step across 0.0..0.5', () => {
    expect(calmMirrorWeight(0)).toBe(1);
    expect(calmMirrorWeight(CALM_MIRROR_FULL_STATE)).toBe(1);
    expect(calmMirrorWeight(CALM_MIRROR_MAX_STATE)).toBe(0);
    expect(calmMirrorWeight(0.5)).toBe(0);
    expect(calmMirrorWeight(1)).toBe(0);
    expect(calmMirrorWeight(Number.NaN)).toBe(0);

    let prev = calmMirrorWeight(0);
    for (let i = 1; i <= 500; i++) {
      const s = i * 0.001;
      const w = calmMirrorWeight(s);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(1);
      expect(w).toBeLessThanOrEqual(prev + 1e-12);
      expect(Math.abs(w - prev)).toBeLessThan(0.005);
      if (s > CALM_MIRROR_FULL_STATE && s < CALM_MIRROR_MAX_STATE) {
        expect(w).toBeLessThan(prev);
      }
      prev = w;
    }
  });

  it('detects whether water lies inside the camera frustum', () => {
    expect(isWaterInView(makeCamera([0, 6, 20], [0, 2, -20]), 0, 0.2)).toBe(true);
    expect(isWaterInView(makeCamera([0, 6, 20], [0, 60, -20]), 0, 0.2)).toBe(false);
    expect(isWaterInView(makeCamera([0, -2, 20], [0, 4, -20]), 0, 0.2)).toBe(false);
    expect(isWaterInView(makeCamera([0, 80, 0], [0, 0, 0]), 0, 0.2)).toBe(true);
    // High camera tilted near-horizontally with a short far plane cannot reach y = 0.
    expect(isWaterInView(makeCamera([0, 500, 0], [0, 410, -1000], 42, 16 / 9, 0.5, 900), 0, 0)).toBe(false);
  });

  it('mirrors camera across waterY, flips X like screenUV.flipX(), and clips y < waterY on WebGPU and WebGL', () => {
    const waterY = 2.5;
    const cam = makeCamera([12, 8.5, 30], [4, 3.0, -18]);
    for (const coordSystem of [THREE.WebGPUCoordinateSystem, THREE.WebGLCoordinateSystem] as const) {
      const mCam = new THREE.PerspectiveCamera();
      updateMirrorCamera(cam, mCam, waterY, 0.005, coordSystem);

      expect(mCam.position.x).toBeCloseTo(12, 5);
      expect(mCam.position.y).toBeCloseTo(2 * waterY - 8.5, 5);
      expect(mCam.position.z).toBeCloseTo(30, 5);
      expect(mCam.scale.toArray()).toEqual([1, 1, 1]);
      expect(mCam.layers.mask).toBe(1); // layer 0 only (skips NO_DEPTH=1 and TRANSMISSIVE=2)

      // Projection inverse matches the oblique projection matrix.
      const id = new THREE.Matrix4().multiplyMatrices(mCam.projectionMatrix, mCam.projectionMatrixInverse);
      for (let i = 0; i < 16; i++) expect(id.elements[i]).toBeCloseTo(i % 5 === 0 ? 1 : 0, 3);

      // A point on the waterline maps to exact flipped X and identical Y (0 px seam).
      const onLine = new THREE.Vector3(7, waterY, -12);
      const mainNdc = onLine.clone().project(cam);
      const reflNdc = onLine.clone().project(mCam);
      expect(reflNdc.x).toBeCloseTo(-mainNdc.x, 4);
      expect(reflNdc.y).toBeCloseTo(mainNdc.y, 4);

      // Submerged points (y < waterY) fall strictly behind the oblique near plane; points above stay in front.
      const nearClip = coordSystem === THREE.WebGPUCoordinateSystem ? 0 : -1;
      for (const y of [waterY - 2.0, waterY - 0.5, waterY - 0.05, waterY]) {
        const ndc = new THREE.Vector3(4, y, -18).project(mCam);
        expect(ndc.z).toBeLessThan(nearClip);
      }
      for (const y of [waterY + 0.05, waterY + 0.5, waterY + 5.0]) {
        const ndc = new THREE.Vector3(4, y, -18).project(mCam);
        expect(ndc.z).toBeGreaterThan(nearClip);
      }
    }
  });
});

describe('OpenWaterPro calm mirror integration', () => {
  it('leaves shader identical and allocates nothing when mirror is omitted or false', () => {
    const omitted = new OpenWaterPro(gpu, { ...coast, tier: 'high', softShore: true });
    const explicitOff = new OpenWaterPro(gpu, { ...coast, tier: 'high', softShore: true, mirror: false });
    const baseline = new OpenWaterPro(gpu, { ...coast, tier: 'high', softShore: true, baselineOnly: true, mirror: true });

    for (const w of [omitted, explicitOff, baseline]) {
      expect(w.mirrorEnabled).toBe(false);
      expect(w.mirrorTarget).toBeNull();
      expect(w.mirrorCamera).toBeNull();
      expect(w.mirrorDraws).toBe(0);
      expect(w.mirrorWeight).toBe(0);
      w.setMirror(true);
      expect(w.mirrorWeight).toBe(0);
    }

    const mock = makeMockRenderer();
    const scene = new THREE.Scene().add(omitted.group);
    const cam = makeCamera([0, 6, 25], [0, 0, -20]);
    expect(omitted.renderMirror(mock.renderer, scene, cam)).toBe(false);
    expect(mock.renderCalls).toHaveLength(0);

    const normalize = (s: string) => {
      const ids: string[] = [];
      return s.replace(/(?:NodeBuffer_|\bbuffer)\d+/g, (m) => {
        if (!ids.includes(m)) ids.push(m);
        return `B${ids.indexOf(m)}`;
      });
    };
    for (const backend of ['wgsl', 'glsl'] as const) {
      const a = compileNodeMaterial(omitted.mesh, new THREE.Scene().add(omitted.mesh), cam, backend);
      const b = compileNodeMaterial(explicitOff.mesh, new THREE.Scene().add(explicitOff.mesh), cam, backend);
      expect(normalize(a.vertex)).toBe(normalize(b.vertex));
      expect(normalize(a.fragment)).toBe(normalize(b.fragment));
    }

    omitted.dispose();
    explicitOff.dispose();
    baseline.dispose();
  });

  it('compiles mirror shader on both wgsl and glsl when mirror is enabled', () => {
    const water = new OpenWaterPro(gpu, { ...coast, tier: 'high', softShore: true, mirror: true });
    expect(water.mirrorEnabled).toBe(true);
    expect(water.mirrorTarget).not.toBeNull();
    expect(water.mirrorCamera).not.toBeNull();
    expect(water.mirrorTarget!.texture.type).toBe(THREE.HalfFloatType);
    expect(water.mirrorTarget!.texture.generateMipmaps).toBe(false);

    const cam = makeCamera([0, 6, 25], [0, 0, -20]);
    for (const backend of ['wgsl', 'glsl'] as const) {
      const { vertex, fragment } = compileNodeMaterial(water.mesh, new THREE.Scene().add(water.mesh), cam, backend);
      expect(vertex.length).toBeGreaterThan(200);
      expect(fragment.length).toBeGreaterThan(100);
    }
    water.dispose();
  });

  it('gates rendering, holds shadows, restores state on throw, and disposes cleanly', () => {
    const water = new OpenWaterPro(gpu, { ...coast, tier: 'high', softShore: true, mirror: true });
    const mock = makeMockRenderer(1920, 1080);
    const hideObj = new THREE.Mesh();
    mock.state.watchedWater = water.group;
    mock.state.watchedHide = [hideObj];

    const sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.castShadow = true;
    sun.shadow.autoUpdate = true;
    sun.shadow.needsUpdate = true;
    const scene = new THREE.Scene();
    scene.add(sun, water.group, hideObj);

    const calmCam = makeCamera([0, 6, 25], [0, 0, -20]);
    const skyCam = makeCamera([0, 6, 25], [0, 80, -20]);
    const underCam = makeCamera([0, -2, 25], [0, 0, -20]);

    // Rough sea (>= 0.42): skipped.
    water.sea.state = 0.42;
    expect(water.renderMirror(mock.renderer, scene, calmCam, { hide: [hideObj] })).toBe(false);
    expect(mock.renderCalls).toHaveLength(0);
    expect(water.mirrorDraws).toBe(0);
    expect(water.mirrorWeight).toBe(0);

    // Warm pass (`force: true`) renders once even when rough, keeping blend weight at 0.
    expect(water.renderMirror(mock.renderer, scene, calmCam, { hide: [hideObj], force: true })).toBe(true);
    expect(mock.renderCalls).toHaveLength(1);
    expect(water.mirrorWeight).toBe(0);
    expect(water.mirrorTarget!.width).toBe(640);
    expect(water.mirrorTarget!.height).toBe(360);

    // Looking above horizon or underwater in calm sea: skipped.
    water.sea.state = 0.04;
    expect(water.renderMirror(mock.renderer, scene, skyCam, { hide: [hideObj] })).toBe(false);
    expect(water.renderMirror(mock.renderer, scene, underCam, { hide: [hideObj] })).toBe(false);
    expect(mock.renderCalls).toHaveLength(1);

    // Runtime toggle off: skipped without disposing target.
    water.setMirror(false);
    expect(water.renderMirror(mock.renderer, scene, calmCam, { hide: [hideObj] })).toBe(false);
    water.setMirror(true);

    // Calm sea with water in view: renders into 1/3-res target with water + hide hidden, alpha cleared to 0, shadows restored.
    expect(water.renderMirror(mock.renderer, scene, calmCam, { hide: [hideObj] })).toBe(true);
    expect(mock.renderCalls).toHaveLength(2);
    const call = mock.renderCalls[1];
    expect(call.target).toBe(water.mirrorTarget);
    expect(call.camera).toBe(water.mirrorCamera);
    expect(call.clearAlpha).toBe(0);
    expect(call.autoClear).toBe(true);
    expect(call.waterVisible).toBe(false);
    expect(call.hideVisible).toEqual([false]);
    expect(water.group.visible).toBe(true);
    expect(hideObj.visible).toBe(true);
    expect(sun.shadow.autoUpdate).toBe(true);
    expect(sun.shadow.needsUpdate).toBe(true);
    expect(mock.getTarget()).toBeNull();
    expect(mock.getClearAlpha()).toBeCloseTo(0.75, 6);
    expect(mock.state.autoClear).toBe(false);
    expect(water.mirrorDraws).toBe(17);
    expect(water.mirrorWeight).toBe(1);

    // State is still restored if renderer.render throws.
    mock.state.throwOnRender = true;
    expect(() => water.renderMirror(mock.renderer, scene, calmCam, { hide: [hideObj] })).toThrow('boom');
    expect(water.group.visible).toBe(true);
    expect(hideObj.visible).toBe(true);
    expect(sun.shadow.autoUpdate).toBe(true);
    expect(sun.shadow.needsUpdate).toBe(true);
    expect(mock.getTarget()).toBeNull();
    expect(mock.getClearAlpha()).toBeCloseTo(0.75, 6);
    mock.state.throwOnRender = false;

    // dispose() frees the mirror render target and prevents further renders.
    const onDispose = vi.fn();
    water.mirrorTarget!.addEventListener('dispose', onDispose);
    water.dispose();
    water.dispose();
    expect(onDispose).toHaveBeenCalledTimes(1);
    expect(water.mirrorWeight).toBe(0);
    expect(water.mirrorDraws).toBe(0);
    expect(water.renderMirror(mock.renderer, scene, calmCam)).toBe(false);
  });
});
