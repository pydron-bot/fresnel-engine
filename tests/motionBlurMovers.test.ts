import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { positionLocal } from 'three/tsl';
import { buildPost } from '../src/webgpu/post/post';
import { MoverVelocity, placeGeometry, placeMaterial } from '../src/webgpu/post/velocity';
import { createWorldQuery } from '../src/webgpu/core/world';
import { DEFAULTS, PRESETS } from '../src/webgpu/core/features';
import { GAME_SETTING_OVERRIDES } from '../src/webgpu/game/gamePipeline';
import type { PostFrame } from '../src/webgpu/post/post';

/** Motion blur from the depth and the movers alone (`PostOutputOptions.movers`): with nothing blurred, nothing is drawn. */
(globalThis as { Image?: unknown }).Image ??= class { src = ''; onload: (() => void) | null = null; addEventListener(): void {} };

/** A renderer that notes what each scene it is given holds. */
function fakeRenderer() {
  const drawn: { of: THREE.Object3D[]; mrt: THREE.MRTNode | null; cull: unknown; transparent: boolean }[] = [];
  const given: unknown[] = [];
  const now = { target: null as THREE.RenderTarget | null, mrt: null as THREE.MRTNode | null, cull: ((...a: unknown[]) => { given.push(a[4]); }) as unknown };
  const r = {
    toneMapping: 0, toneMappingExposure: 1, outputColorSpace: 'srgb', autoClear: true, transparent: true, lighting: 'its own',
    _nodes: { nodeFrame: { frameId: 1 } },
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(640, 360),
    getRenderTarget: () => now.target, setRenderTarget: (t: THREE.RenderTarget | null) => { now.target = t; },
    getMRT: () => now.mrt, setMRT: (m: THREE.MRTNode | null) => { now.mrt = m; },
    getRenderObjectFunction: () => now.cull, setRenderObjectFunction: (f: unknown) => { now.cull = f; }, renderObject: () => {},
    getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => {}, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    getPixelRatio: () => 1, setPixelRatio: () => {}, getScissorTest: () => false, setScissorTest: () => {},
    render: (scene: THREE.Scene) => { drawn.push({ of: [...scene.children], mrt: now.mrt, cull: now.cull, transparent: r.transparent }); for (const o of scene.children) (now.cull as (...a: unknown[]) => void)(o, scene, null, null, (o as THREE.Mesh).material); },
  };
  return { r: r as unknown as THREE.WebGPURenderer, now, drawn, given };
}

describe('motion of the movers', () => {
  const setup = () => {
    const scene = new THREE.Scene(), car = new THREE.Mesh(), house = new THREE.Mesh();
    scene.add(car, house);
    return { scene, car, motion: new MoverVelocity(scene, new THREE.PerspectiveCamera(), () => [car], () => 'none' as never), ...fakeRenderer() };
  };

  it('draws nothing while nothing is blurred', () => {
    const { motion, r, drawn } = setup();
    motion.render(r, true);
    expect(drawn).toEqual([]);
    expect(motion.fresh).toBe(false);
  });

  it('draws the movers and nothing else, through the culler, and leaves everything as it was', () => {
    const { scene, car, motion, r, now, drawn, given } = setup();
    const culler = now.cull;
    motion.due = true;
    motion.render(r, true);
    expect(drawn).toHaveLength(1);
    expect(drawn[0].of).toEqual([car]);
    expect(drawn[0].mrt!.has('velocity')).toBe(true); // Three keeps a mover's last place for a target of that name only.
    expect(drawn[0].transparent).toBe(false);
    expect(given).toEqual([placeMaterial(car.material as THREE.Material)]);
    expect(car.parent).toBe(scene);
    expect(scene.children).toHaveLength(2);
    expect(now).toEqual({ target: null, mrt: null, cull: culler });
    expect(r).toMatchObject({ transparent: true, lighting: 'its own' });
  });

  it('knows whether the picture before had them', () => {
    const { motion, r } = setup();
    motion.due = true;
    motion.render(r, true);
    expect(motion.fresh).toBe(true);
    motion.due = false;
    motion.render(r, true);
    expect(motion.fresh).toBe(false);
  });
});

describe('what a mover is drawn with', () => {
  it('is one material for all paints', () => {
    const a = placeMaterial(new THREE.MeshStandardNodeMaterial({ color: 1 })), b = placeMaterial(new THREE.MeshPhysicalNodeMaterial({ color: 2, clearcoat: 1 }));
    expect(a).toBe(b);
    expect(placeMaterial(new THREE.MeshStandardMaterial({ side: THREE.BackSide }))).toBe(a);
    expect(a.side).toBe(THREE.DoubleSide);
  });

  it('is its own where that has holes, or moves the surface', () => {
    const holes = new THREE.MeshStandardNodeMaterial({ alphaTest: 0.5 }), waves = new THREE.MeshStandardNodeMaterial(), dome = new THREE.MeshStandardNodeMaterial();
    waves.positionNode = positionLocal.add(1);
    dome.userData.unlifted = true;
    class Wheels extends THREE.MeshStandardNodeMaterial { setupPosition(b: THREE.NodeBuilder) { return super.setupPosition(b); } }
    for (const m of [holes, waves, dome, new Wheels()]) expect(placeMaterial(m)).toBe(m);
  });
});

describe('the geometry a mover is drawn with', () => {
  it('is its places alone, in the same buffers, and goes with it', () => {
    const box = new THREE.BoxGeometry(), places = placeGeometry(box);
    expect(Object.keys(places.attributes)).toEqual(['position']);
    expect(places.attributes.position).toBe(box.attributes.position);
    expect(places.index).toBe(box.index);
    box.setDrawRange(0, 6);
    expect(placeGeometry(box)).toBe(places);
    expect(places.drawRange).toEqual({ start: 0, count: 6 });
    let gone = 0;
    places.addEventListener('dispose', () => { gone++; });
    box.dispose();
    expect(gone).toBe(1);
    expect(placeGeometry(box)).not.toBe(places);
  });

  it('follows when the surface gets new points', () => {
    const g = new THREE.BoxGeometry(), old = placeGeometry(g);
    g.setAttribute('position', new THREE.BoxGeometry(2, 2, 2).attributes.position);
    expect(placeGeometry(g)).not.toBe(old);
    expect(placeGeometry(g).attributes.position).toBe(g.attributes.position);
  });

  it('is put back once it is drawn, with its shadows', () => {
    const car = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial()), spared = new THREE.Mesh(), whole = car.geometry;
    car.receiveShadow = true;
    const { r, now } = fakeRenderer(), seen: unknown[] = [];
    now.cull = (o: THREE.Mesh) => { seen.push(o, o.geometry, o.receiveShadow); };
    const motion = new MoverVelocity(new THREE.Scene(), new THREE.PerspectiveCamera(), () => [car, spared], () => 'none' as never, (o) => o === spared);
    motion.due = true;
    motion.render(r, true);
    expect(seen).toEqual([car, placeGeometry(whole), false]);
    expect(car.geometry).toBe(whole);
    expect(car.receiveShadow).toBe(true);
  });
});

describe('the post chain with movers', () => {
  const chain = (preset: keyof typeof PRESETS, movers: boolean, more = {}) => {
    const camera = new THREE.PerspectiveCamera();
    const post = buildPost(createWorldQuery(), new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {} } as never }), new THREE.Scene(), camera,
      { ...DEFAULTS, ...PRESETS[preset], ...GAME_SETTING_OVERRIDES, volumetric: false, ssr: false, froxelFog: false, motionBlur: true, ...more } as never, undefined, null, null, undefined, movers ? { movers: () => [] } : {});
    return { post, motion: (post.nodes.movers ?? null) as MoverVelocity | null, all: (post.scenePass as unknown as { getMRT(): THREE.MRTNode | null }).getMRT()?.has('velocity') ?? false };
  };

  it('leaves the scene out of it, where nothing else needs its motion', () => {
    expect(chain('High', false)).toMatchObject({ motion: null, all: true });
    const mine = chain('High', true);
    expect(mine.motion).toBeInstanceOf(MoverVelocity);
    expect(mine.all).toBe(false);
    expect(chain('High', true, { view: 'velocity' })).toMatchObject({ motion: null, all: true });
    expect(chain('Ultra', true)).toMatchObject({ motion: null, all: true });
  });

  it('is due with the first frame that blurs, and blurs from the one after', () => {
    const { post, motion } = chain('High', true);
    post.warmedUp();
    const frame = (motionBlurStrength: number) => {
      post.update({ dt: 1 / 60, time: 0, focus: 20, night: 0, sunDir: new THREE.Vector3(0, 1, 0), sunColor: new THREE.Color(1, 1, 1), motionBlurStrength } as unknown as PostFrame);
      const { due } = motion!;
      if (due) motion!.fresh = true;
      return { due, blurs: (post.nodes.motion as { value: number }).value > 0 };
    };
    expect(frame(0)).toEqual({ due: false, blurs: false });
    expect(frame(0.5)).toEqual({ due: true, blurs: false });
    expect(frame(0.5)).toEqual({ due: true, blurs: true });
    expect(frame(0)).toEqual({ due: false, blurs: false });
  });
});
