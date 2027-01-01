import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import { buildCloudSystem, VolumetricCloudsNode } from '../src/webgpu/sky/clouds';
import { buildPost, setPostPrewarming } from '../src/webgpu/post/post';

// Drive the real node's frame lifecycle. Capture the uniforms as the renderer sees them during the
// resolve, before render() marks the next frame valid. GPU image checks run separately in Cloud Lab.
function view() {
  const clouds = buildCloudSystem(new THREE.Scene());
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.5, 60000);
  const size = new THREE.Vector2(1280, 720);
  const depth = new THREE.DepthTexture(1, 1);
  const node = new VolumetricCloudsNode(clouds, texture(depth), {
    camPos: uniform(camera.position), camWorld: uniform(camera.matrixWorld),
    projInv: uniform(camera.projectionMatrixInverse),
  });
  const observed = node as unknown as {
    uValid: { value: number };
    uDriftDelta: { value: THREE.Vector2 };
  };
  let history = false;
  const drift = new THREE.Vector2();
  const draws: THREE.RenderTarget[] = [];
  let target: THREE.RenderTarget | null = null;
  const renderer = {
    getDrawingBufferSize: (v: THREE.Vector2) => v.copy(size),
    getRenderTarget: () => target, setRenderTarget: (next: THREE.RenderTarget | null) => { target = next; },
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    getRenderObjectFunction: () => null, setRenderObjectFunction: () => {},
    getPixelRatio: () => 1, setPixelRatio: () => {}, getMRT: () => null, setMRT: () => {},
    getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => {},
    getScissorTest: () => false, setScissorTest: () => {}, clear: () => {},
    render: () => {
      if (target) draws.push(target);
      history = observed.uValid.value === 1;
      drift.copy(observed.uDriftDelta.value);
    },
  };
  function frame() {
    draws.length = 0;
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    node.render(renderer as never);
    return history;
  }
  return { camera, size, node, drift, draws, frame, quality: clouds.quality, u: clouds.uniforms,
    dispose: () => { node.dispose(); clouds.dispose(); depth.dispose(); } };
}

describe('VolumetricCloudsNode temporal resolve', () => {
  let v: ReturnType<typeof view>;
  afterEach(() => v.dispose());

  it('keeps inverse distance at march resolution and differences both wind fields between draws', () => {
    v = view();
    v.u.time.value = 8;
    expect(v.frame()).toBe(false);
    expect(v.draws).toHaveLength(2);
    const [march, resolve] = v.draws;
    expect(march.textures).toHaveLength(2);
    expect(march.textures[1].format).toBe(THREE.RGFormat);
    expect(march.textures[1].type).toBe(THREE.HalfFloatType);
    expect([march.width, march.height]).toEqual([240, 135]);
    expect(resolve.textures).toHaveLength(1);
    expect(v.drift.toArray()).toEqual([0, 0]);
    v.u.time.value = 8.25;
    expect(v.frame()).toBe(true);
    expect(v.drift.toArray()).toEqual([5.25, 4]);
    v.u.wind.value = 1.125;
    expect(v.frame()).toBe(true);
    expect(v.drift.toArray()).toEqual([16.5, 12.375]);
    expect(v.frame()).toBe(true);
    expect(v.drift.toArray()).toEqual([0, 0]);
    v.u.wind.value = 3;
    expect(v.frame()).toBe(false);
    expect(v.drift.toArray()).toEqual([0, 0]);
    expect(v.frame()).toBe(true);
  });

  it('keeps ordinary flight and near-plane changes, discards jumps, roll cuts and abrupt look edits', () => {
    v = view();
    expect(v.frame()).toBe(false);
    v.camera.position.x += 12;
    v.camera.rotation.y += 0.02;
    v.camera.near = 25;
    v.u.coverage.value += 0.01;
    expect(v.frame()).toBe(true);
    for (const cut of [
      () => { v.camera.position.z += 500; },
      () => { v.camera.rotation.z = Math.PI / 2; },
      () => { v.camera.fov = 32; },
      () => { v.u.sunDir.value.set(-1, 0, 0); },
      () => { v.u.coverage.value = 0; },
      () => { v.u.midOn.value = 1; },
      () => { v.u.phaseMode.value = 2; },
      () => { v.u.noiseMode.value = 1; },
      () => { v.u.time.value = 1; },
      () => { v.size.set(720, 1280); },
      () => { v.node.reset(); },
    ]) {
      cut();
      expect(v.frame()).toBe(false);
      expect(v.frame()).toBe(true);
    }
  });

  it('restarts once at a checkerboard transition and after sky becomes visible again', () => {
    v = view();
    v.frame();
    v.camera.position.y = v.u.baseAlt.value - 401;
    v.frame();
    expect(v.node.lastBlock).toBe(4);
    v.camera.position.y += 2;
    expect(v.frame()).toBe(false);
    expect(v.node.lastBlock).toBe(2);
    expect(v.frame()).toBe(true);
    v.camera.position.y = 0;
    v.camera.rotation.x = -Math.PI / 2;
    v.frame();
    expect(v.draws).toHaveLength(0);
    expect(v.node.skippedFrames).toBe(1);
    const restarts = v.node.historyRestarts;
    v.camera.rotation.x = 0;
    expect(v.frame()).toBe(false);
    expect(v.frame()).toBe(true);
    expect(v.node.historyRestarts).toBe(restarts + 1);
  });

  it('resets cloud temporal history after prewarm frames so record frames never poison live play', () => {
    const scene = new THREE.Scene();
    const clouds = buildCloudSystem(scene);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 60000);
    const size = new THREE.Vector2(960, 540);
    let target: THREE.RenderTarget | null = null;
    const renderer = {
      toneMapping: 0, toneMappingExposure: 1, outputColorSpace: 'srgb', autoClear: true,
      getDrawingBufferSize: (out: THREE.Vector2) => out.copy(size),
      getRenderTarget: () => target, setRenderTarget: (next: THREE.RenderTarget | null) => { target = next; },
      getOutputRenderTarget: () => null, setOutputRenderTarget: () => {},
      getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
      getRenderObjectFunction: () => null, setRenderObjectFunction: () => {},
      getPixelRatio: () => 1, setPixelRatio: () => {}, getMRT: () => null, setMRT: () => {},
      getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => {},
      getClearDepth: () => 1, getClearStencil: () => 0,
      getViewport: (out: THREE.Vector4) => out, setViewport: () => {},
      getScissor: (out: THREE.Vector4) => out, setScissor: () => {},
      getScissorTest: () => false, setScissorTest: () => {},
      getSize: (out: THREE.Vector2) => out.copy(size), setSize: () => {},
      clear: () => {}, render: () => {},
      xr: { enabled: false, isPresenting: false }, shadowMap: { enabled: false },
      backend: { isWebGPUBackend: true },
    };
    const world = { groundHeight: () => 0, waterLevel: () => -10 } as never;
    const post = buildPost(world, renderer as never, scene, camera, { view: 'final', clouds: 'volumetric' } as never, [], null, clouds);
    const cn = post.nodes.clouds as unknown as { uValid: { value: number }; frameIdx: number; render: (r: unknown) => void };
    const origPipelineRender = post.pipeline.render;
    post.pipeline.render = (() => {
      // Simulate non-depthZero updateBefore path too (harmless if depthZero already called render()).
      cn.render(renderer);
    }) as typeof post.pipeline.render;
    try {
      setPostPrewarming(true);
      post.render();
      expect(cn.uValid.value).toBe(0);
      expect(cn.frameIdx).toBe(0);
      setPostPrewarming(false);
      post.render();
      expect(cn.uValid.value).toBe(1);
      expect(cn.frameIdx).toBeGreaterThan(0);
    } finally {
      setPostPrewarming(false);
      post.pipeline.render = origPipelineRender;
      post.dispose();
      clouds.dispose();
    }
  });
});
