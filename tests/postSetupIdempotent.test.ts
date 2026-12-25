/**
 * Repeated `setup()` calls on post-chain TempNodes must not reassign `fragmentNode` / `contextNode` or bump
 * `material.version`: three r186's `RenderObjects.get()` disposes any render object whose material version changed and
 * cache key moved, releasing its compiled pipelines and triggering synchronous recompiles later.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { texture, uniform, vec4 } from 'three/tsl';
import { EnergyBloomNode } from '../src/webgpu/post/bloom';
import { HizPyramid } from '../src/webgpu/post/hiz';
import { TemporalHistory } from '../src/webgpu/post/history';
import { RefinedSSRNode } from '../src/webgpu/post/ssr';

function fakeBuilder() {
  return { getSharedContext: () => ({}) } as unknown as THREE.NodeBuilder;
}

function versionsOf(obj: Record<string, unknown>, keys: string[]): number[] {
  return keys.map((k) => (obj[k] as THREE.Material).version);
}

describe('post node setup() idempotency', () => {
  it('HizPyramid.setup builds initMat and downMat only once', () => {
    const hiz = new HizPyramid(texture(new THREE.Texture()));
    const shared = { tag: 1 };
    hiz.setup(shared);
    const first = versionsOf(hiz as unknown as Record<string, unknown>, ['initMat', 'downMat']);
    const initFrag = (hiz as unknown as { initMat: THREE.NodeMaterial }).initMat.fragmentNode;
    hiz.setup({ tag: 2 });
    expect(versionsOf(hiz as unknown as Record<string, unknown>, ['initMat', 'downMat'])).toEqual(first);
    expect((hiz as unknown as { initMat: THREE.NodeMaterial }).initMat.fragmentNode).toBe(initFrag);
    hiz.dispose();
  });

  it('TemporalHistory.setup builds colorMat and metaMat only once', () => {
    const tex = texture(new THREE.Texture());
    const hist = new TemporalHistory(tex, tex, uniform(new THREE.Matrix4()), uniform(new THREE.Matrix4()));
    hist.setup({ tag: 1 });
    const first = versionsOf(hist as unknown as Record<string, unknown>, ['colorMat', 'metaMat']);
    const colorFrag = (hist as unknown as { colorMat: THREE.NodeMaterial }).colorMat.fragmentNode;
    hist.setup({ tag: 2 });
    expect(versionsOf(hist as unknown as Record<string, unknown>, ['colorMat', 'metaMat'])).toEqual(first);
    expect((hist as unknown as { colorMat: THREE.NodeMaterial }).colorMat.fragmentNode).toBe(colorFrag);
    hist.dispose();
  });

  it('RefinedSSRNode.setup configures internal materials only once while still returning an output node', () => {
    const tex = texture(new THREE.Texture());
    const ssr = new RefinedSSRNode({
      color: tex,
      depth: tex,
      normal: tex,
      surface: tex,
      camera: new THREE.PerspectiveCamera(),
      projInv: uniform(new THREE.Matrix4()),
      camWorld: uniform(new THREE.Matrix4()),
    });
    const out1 = ssr.setup(fakeBuilder());
    const traceV = (ssr as unknown as { traceMat: THREE.Material }).traceMat.version;
    const hizV = versionsOf(ssr.hiz as unknown as Record<string, unknown>, ['initMat', 'downMat']);
    const histV = versionsOf(ssr.history as unknown as Record<string, unknown>, ['colorMat', 'metaMat']);
    const out2 = ssr.setup(fakeBuilder());
    expect(out1).toBeTruthy();
    expect(out2).toBeTruthy();
    expect((ssr as unknown as { traceMat: THREE.Material }).traceMat.version).toBe(traceV);
    expect(versionsOf(ssr.hiz as unknown as Record<string, unknown>, ['initMat', 'downMat'])).toEqual(hizV);
    expect(versionsOf(ssr.history as unknown as Record<string, unknown>, ['colorMat', 'metaMat'])).toEqual(histV);
    ssr.dispose();
  });

  it('EnergyBloomNode.setup configures pyramid materials only once while still returning an output node', () => {
    const bloom = new EnergyBloomNode(vec4(1), 6, 'threshold');
    const out1 = bloom.setup(fakeBuilder());
    const keys = ['copyMat', 'downKarisMat', 'downMat', 'downBoxMat', 'upMat'];
    const first = versionsOf(bloom as unknown as Record<string, unknown>, keys);
    const out2 = bloom.setup(fakeBuilder());
    expect(out1).toBeTruthy();
    expect(out2).toBeTruthy();
    expect(versionsOf(bloom as unknown as Record<string, unknown>, keys)).toEqual(first);
    bloom.dispose();
  });
});
