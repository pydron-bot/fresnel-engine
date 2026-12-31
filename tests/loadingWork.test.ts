import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { sharePipelines } from '../src/webgpu/core/sharedPipelines';
import { installShadowCuts, NO_CUT, setShadowCut } from '../src/webgpu/core/shadowCut';
import { bakeMoonTexture } from '../src/webgpu/sky/nightSky';

function fakeDevice() {
  const made: string[] = [];
  const device = {
    createPipelineLayout: (d: { bindGroupLayouts: Iterable<object> }) => ({ n: [...d.bindGroupLayouts].length }),
    createRenderPipeline: (d: { label: string }) => (made.push(d.label), { label: d.label }),
    createRenderPipelineAsync: async (d: { label: string }) => {
      made.push(d.label);
      if (d.label === 'broken') throw Error('no');
      return { label: d.label };
    },
  };
  return { device, made, shared: sharePipelines({ backend: { device } } as unknown as THREE.WebGPURenderer) };
}

describe('sharePipelines', () => {
  const vs = {}, fs = {}, group = {};
  const ask = (device: ReturnType<typeof fakeDevice>['device'], label: string, over: object = {}, groups: object[] = [group]) => ({
    label, layout: device.createPipelineLayout({ bindGroupLayouts: groups }),
    vertex: { module: vs, buffers: [{ arrayStride: 12 }] }, fragment: { module: fs, targets: [{ format: 'rgba8unorm' }] },
    primitive: { cullMode: 'back' }, ...over,
  });

  it('compiles the same shaders and state once, whatever the label, while compiling and after', async () => {
    const { device, made, shared } = fakeDevice();
    const [a, b] = await Promise.all([device.createRenderPipelineAsync(ask(device, 'a')), device.createRenderPipelineAsync(ask(device, 'b'))]);
    expect(b).toBe(a);
    expect(await device.createRenderPipelineAsync(ask(device, 'c'))).toBe(a);
    expect(device.createRenderPipeline(ask(device, 'd'))).toBe(a);
    expect(made).toEqual(['a']);
    expect(shared()).toBe(3);
  });

  it('keeps apart what differs: state, targets, shaders, bind groups', async () => {
    const { device, made, shared } = fakeDevice();
    const all = [
      ask(device, 'plain'),
      ask(device, 'cull', { primitive: { cullMode: 'none' } }),
      ask(device, 'target', { fragment: { module: fs, targets: [{ format: 'rgba16float' }] } }),
      ask(device, 'shader', { fragment: { module: {}, targets: [{ format: 'rgba8unorm' }] } }),
      ask(device, 'buffers', { vertex: { module: vs, buffers: [{ arrayStride: 16 }] } }),
      ask(device, 'groups', {}, [{}]),
    ];
    expect(new Set(await Promise.all(all.map((d) => device.createRenderPipelineAsync(d)))).size).toBe(6);
    expect(made).toHaveLength(6);
    expect(shared()).toBe(0);
  });

  it('tries again after a failure', async () => {
    const { device, made } = fakeDevice();
    await expect(device.createRenderPipelineAsync(ask(device, 'broken'))).rejects.toThrow('no');
    expect(await device.createRenderPipelineAsync(ask(device, 'fixed'))).toEqual({ label: 'fixed' });
    expect(made).toEqual(['broken', 'fixed']);
  });
});

describe('setShadowCut', () => {
  const whole = { version: 0, colorNode: 'the whole colour', depthNode: 'depth', positionNode: 'position' };
  const nodesFor = (set: (m: THREE.MeshStandardNodeMaterial) => void, cut = true) => {
    const material = new THREE.MeshStandardNodeMaterial();
    set(material);
    if (cut) setShadowCut(material, () => {});
    const renderer = { _getShadowNodes: () => whole };
    installShadowCuts(renderer as unknown as THREE.WebGPURenderer);
    const get = renderer._getShadowNodes as unknown as (m: THREE.Material) => typeof whole;
    return [get(material), get(material)];
  };

  it('replaces only the colour, with the same node every frame', () => {
    const [a, b] = nodesFor(() => {});
    expect(a.colorNode).not.toBe(whole.colorNode);
    expect(a).toMatchObject({ depthNode: 'depth', positionNode: 'position' });
    expect(b).toBe(a);
  });

  it('gives all materials that discard nothing one and the same colour, and none to one that had none', () => {
    const colourOf = (nodes: typeof whole, cut: () => void) => {
      const material = new THREE.MeshStandardNodeMaterial();
      setShadowCut(material, cut);
      const renderer = { _getShadowNodes: (_: THREE.Material) => nodes };
      installShadowCuts(renderer as unknown as THREE.WebGPURenderer);
      return renderer._getShadowNodes(material).colorNode;
    };
    const other = { ...whole };
    expect(colourOf(other, NO_CUT)).not.toBe(whole.colorNode);
    expect(colourOf({ ...whole }, NO_CUT)).toBe(colourOf(other, NO_CUT));
    expect(colourOf({ ...whole }, () => {})).not.toBe(colourOf(other, NO_CUT));
    expect(colourOf({ ...whole, colorNode: null as unknown as string }, NO_CUT)).toBeNull();
  });

  it('leaves a material alone whose alpha shapes its shadow, or that never asked with a custom node', () => {
    expect(nodesFor((m) => { m.alphaTest = 0.5; })[0]).toBe(whole);
    expect(nodesFor((m) => { m.transparent = true; })[0]).toBe(whole);
    // Plain opaque MeshStandardNodeMaterial without colorNode/fragmentNode automatically gets shared NO_CUT (Job 203 C7).
    expect(nodesFor((m) => { (m as THREE.NodeMaterial).colorNode = {} as never; }, false)[0]).toBe(whole);
  });
});

it('the moon is the one it always was', () => {
  const { data } = bakeMoonTexture(128, 64).image as { data: Uint8Array };
  expect(createHash('sha256').update(data).digest('hex')).toBe('e305bf53cd5891d80eab3922a52cc9edbbbe62478ed854740e3993463759b3c4');
});
