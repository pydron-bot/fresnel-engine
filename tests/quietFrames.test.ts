/** `quietFrames.ts` does what three does, call for call, without what three throws away. */
import * as THREE from 'three/webgpu';
// @ts-expect-error three's own classes, not in its types
import Bindings from 'three/src/renderers/common/Bindings.js';
// @ts-expect-error as above
import UniformsGroup from 'three/src/renderers/common/UniformsGroup.js';
// @ts-expect-error as above
import { NumberUniform, Vector3Uniform } from 'three/src/renderers/common/Uniform.js';
// @ts-expect-error as above
import RenderObject from 'three/src/renderers/common/RenderObject.js';
import { describe, expect, it } from 'vitest';
import { installQuietFrames, quietFrames } from '../src/webgpu/core/quietFrames';

type Any = Record<string, any>;

/** A bind group with one of everything, and all that three's `_update` asks of others written down. */
function stand(quiet: boolean) {
  const calls: string[] = [];
  const data = new Map<object, Any>(), of = (o: object): Any => data.get(o) ?? data.set(o, {}).get(o)!;
  const kept = new Map<object, Any>();
  const textures = {
    get: (t: Any) => kept.get(t) ?? kept.set(t, { generation: 1, bindGroups: new Set() }).get(t)!,
    updateTexture: (t: Any) => calls.push(`texture ${t.id}`),
    updateSampler: (b: Any) => b.wants,
    needsMipmaps: () => true,
  };
  const backend = {
    get: of,
    updateBinding: (b: Any) => calls.push(`uniforms ${b.name} ${b.updateRanges.map((r: Any) => `${r.start}+${r.count}`)}`),
    updateBindings: (_g: unknown, _all: unknown, key: string, version: number) => calls.push(`group ${key} ${version}`),
    generateMipmaps: (t: Any) => calls.push(`mipmaps ${t.id}`),
  };
  const b: Any = new Bindings(backend, { updateGroup: (x: Any) => !x.still }, textures, { update: (a: Any, type: number) => calls.push(`attribute ${a.id} ${type}`) }, {}, {});
  if (quiet) installQuietFrames({ _bindings: b } as unknown as THREE.WebGPURenderer);
  const uniforms = new UniformsGroup('object');
  const wear = { value: 0.5 }, count = { value: 3 }, at = { value: new THREE.Vector3(1, 2, 3) };
  uniforms.addUniform(new NumberUniform('wear', 0)).addUniform(new Vector3Uniform('at')).addUniform(new NumberUniform('count', 0));
  const [u, v, n] = uniforms.uniforms;
  u.getValue = () => wear.value;
  v.getValue = () => at.value;
  n.getValue = () => count.value;
  u.getType = () => 'float';
  v.getType = () => 'vec3';
  n.getType = () => 'uint';
  void uniforms.byteLength;
  const picture = (id: number): Any => ({ id, version: id * 10 });
  const sampled: Any = { isSampledTexture: true, texture: picture(7), updated: false, update() { return this.updated; } };
  const stored: Any = { isSampledTexture: true, store: true, texture: { ...picture(8), isStorageTexture: true, mipmapsAutoUpdate: true }, update: () => false };
  const readsStored: Any = { isSampledTexture: true, texture: stored.texture, update: () => false };
  const sampler: Any = { isSampler: true, wants: 'linear', update: () => true };
  const storage: Any = { isStorageBuffer: true, attribute: { id: 4 } };
  const group = { bindings: [uniforms, storage, sampled, sampler, stored, readsStored] };
  return { calls, wear, count, at, sampled, sampler, storage, kept, uniforms, data, frame: () => b._update(group, [group]) };
}

describe('quietFrames', () => {
  it('asks the same of the backend as three, in the same order', () => {
    const three = stand(false), ours = stand(true);
    const both = (change: (s: ReturnType<typeof stand>) => void) => {
      for (const s of [three, ours]) {
        s.calls.length = 0;
        change(s);
        s.frame();
      }
      expect(ours.calls).toEqual(three.calls);
      return three.calls;
    };
    expect(both(() => {}).at(-1)).toBe('group 4,7,8,8, 230');
    expect(both(() => {}).some((c) => c.startsWith('group'))).toBe(false);
    both((s) => (s.wear.value = 0.75));
    both((s) => {
      s.count.value = 9;
      s.at.value.x = 5;
    });
    expect([...new Uint32Array(ours.uniforms.buffer.buffer)]).toEqual([...new Uint32Array(three.uniforms.buffer.buffer)]);
    // (Both write with the quiet one's views by now: a whole number is checked against itself written out.)
    expect(new Uint32Array(ours.uniforms.buffer.buffer)[ours.uniforms.uniforms[2].offset]).toBe(9);
    both((s) => (s.storage.attribute = { id: 5, isIndirectStorageBufferAttribute: true }));
    both((s) => {
      s.sampled.texture = { id: 9, version: 1 };
      s.sampled.updated = true;
      s.kept.set(s.sampled.texture, { generation: 2, bindGroups: new Set() });
    });
    both((s) => (s.sampler.wants = 'nearest'));
    expect(both((s) => {
      s.kept.get(s.sampled.texture)!.isDefaultTexture = true;
      s.sampler.wants = 'again';
    }).at(-1)).toBe('group  160');
  });

  it('lists a uniform once until the list is emptied, also after ranges were taken off it', () => {
    const s = stand(true);
    s.frame();
    const g = s.uniforms;
    for (const v of [1, 2]) {
      s.wear.value = v;
      s.at.value.y = v;
      g.update();
      g.update();
      expect(g.updateRanges).toHaveLength(2);
      g.updateRanges.length = 1;
      g.clearUpdateRanges();
      expect(g.updateRanges).toHaveLength(0);
    }
  });

  it('sends each object its own numbers, though three gives copies of a group one list between them', () => {
    // (Written out: `stand(false)` has the same class, changed for good by the first one that was quiet.)
    stand(true).frame();
    // Copied before it has a buffer, as three does.
    const s = stand(true);
    const [a, b]: Any[] = [s.uniforms.clone(), s.uniforms.clone()], WEAR = '0+1', AT = '4+3';
    const draw = (g: Any, wear: number, x: number) => {
      s.wear.value = wear;
      s.at.value.x = x;
      g.update();
      const listed = g.updateRanges.map((r: Any) => `${r.start}+${r.count}`).join();
      if (g.updateRanges.length > 0) g.clearUpdateRanges();
      return listed;
    };
    draw(a, 100, 100);
    draw(b, 200, 200);
    for (let i = 1; i < 6; i++) {
      expect(draw(a, i, 100)).toBe(WEAR);
      expect(draw(b, i, 200 + i)).toBe(`${WEAR},${AT}`);
    }
  });

  it('gives an object drawn the key three gives it, whatever changes', () => {
    const o: Any = Object.create(RenderObject.prototype);
    let nodes = 11;
    Object.assign(o, { material: {}, camera: {}, object: { receiveShadow: false }, renderer: { contextNode: { id: 5, version: 0 } }, _nodes: { getCacheKey: () => nodes } });
    const theirs = RenderObject.prototype.getDynamicCacheKey;
    const b: Any = new Bindings({}, {}, {}, {}, {}, {});
    b.getForRender = () => [];
    installQuietFrames({ _bindings: b } as unknown as THREE.WebGPURenderer);
    b.updateForRender(o);
    expect(RenderObject.prototype.getDynamicCacheKey).not.toBe(theirs);
    const seen = new Set<number>();
    for (const change of [() => {}, () => (nodes = 12), () => (o.object.receiveShadow = true), () => (o.renderer.contextNode.version = 1), () => (o.renderer.contextNode = { id: 6, version: 1 }), () => (o.camera = { isArrayCamera: true, cameras: [1, 2] }), () => (o.material = { isShadowPassMaterial: true })]) {
      change();
      for (let i = 0; i < 2; i++) expect(o.getDynamicCacheKey()).toBe(theirs.call(o));
      seen.add(o.getDynamicCacheKey());
    }
    expect(seen.size).toBe(7);
  });

  it('gives the lights the key three gives them, and a new one when they change', () => {
    installQuietFrames({ _bindings: new Bindings({}, {}, {}, {}, {}, {}) } as unknown as THREE.WebGPURenderer);
    const lights = new (THREE as Any).LightsNode();
    const sun = new THREE.DirectionalLight(), lamp = new THREE.PointLight();
    const key = () => {
      const ours = lights.getCacheKey(true);
      quietFrames.enabled = false;
      const three = lights.getCacheKey(true);
      quietFrames.enabled = true;
      expect(ours).toBe(three);
      expect(lights.getCacheKey(true)).toBe(three);
      return ours;
    };
    lights.setLights([sun]);
    const one = key();
    lights.setLights([sun, lamp]);
    const two = key();
    expect(two).not.toBe(one);
    lamp.castShadow = true;
    expect(key()).not.toBe(two);
    lights.setLights([sun]);
    expect(key()).toBe(one);
  });
});
