/**
 * Live games draw with `StormSea` as it is without `pro`. What `OpenWaterPro` adds must not change a letter of that
 * shader, so its text is held by a hash (three's running buffer numbers taken out). After a new three.js, or a change
 * to the games' sea that is meant, look at the games' pictures and put the new hashes here.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { FoamField } from '../src/webgpu/water/foamField';
import { StormSea, type StormSeaOptions } from '../src/webgpu/water/stormSea';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const SEAS: Record<string, { sea: StormSeaOptions; detail: boolean; foam: boolean }> = {
  open: { sea: {}, detail: true, foam: true },
  phone: { sea: {}, detail: false, foam: false },
  beach: { sea: { softShore: true, clipLand: true, facetScale: 1.6, deckMaskAt: () => 1 }, detail: true, foam: true },
};
const HASHES: Record<string, string> = {
  'open wgsl': '9349480559ba156f', 'open glsl': 'a4b58f6deb7c58d3',
  'phone wgsl': '50b1773472af99f4', 'phone glsl': '4cc3b81557ba7dbd',
  'beach wgsl': 'ea243bd55d21c93e', 'beach glsl': '1050752024e97231',
};

function shader(name: string, backend: 'wgsl' | 'glsl'): string {
  const { sea: options, detail, foam } = SEAS[name];
  const sea = new StormSea({ windAngle: 23, depthAt: (x) => x / 20, shelterAt: () => 0.8, coastResolution: 16, waveScale: 0.9, ...options });
  const mesh = sea.createMesh({ detail, around: 48, rings: 24, lamps: 2, foam: foam ? new FoamField({ span: 100, resolution: 32 }) : null });
  const { vertex, fragment } = compileNodeMaterial(mesh, new THREE.Scene().add(mesh), new THREE.PerspectiveCamera(), backend);
  const numbers: string[] = [];
  return (vertex + fragment).replace(/(?:NodeBuffer_|\bbuffer)\d+/g, (m) => {
    if (!numbers.includes(m)) numbers.push(m);
    return `Buffer${numbers.indexOf(m)}`;
  });
}

describe('the sea of live games', () => {
  for (const name of Object.keys(SEAS)) {
    for (const backend of ['wgsl', 'glsl'] as const) {
      it(`${name}, ${backend}: the shader is the one it was`, () => {
        expect(createHash('sha256').update(shader(name, backend)).digest('hex').slice(0, 16)).toBe(HASHES[`${name} ${backend}`]);
      });
    }
  }

  it('eases to other weather and stops there', () => {
    const sea = new StormSea({ windAngle: 170 }), eye = new THREE.Vector3();
    sea.setEnvironment({ windSpeed: 25, waveScale: 2, windAngle: -170 }, 2);
    for (let i = 0; i < 30; i++) sea.update(1 / 60, eye);
    expect(sea.state).toBeGreaterThan(0.3);
    expect(sea.state).toBeLessThan(0.9);
    // The short way round.
    expect(sea.windAngle).toBeGreaterThan(170);
    for (let i = 0; i < 900; i++) sea.update(1 / 60, eye);
    expect([sea.state, sea.waveScale, sea.windAngle]).toEqual([1, 2, -170]);
    const turned = new StormSea({ windAngle: -170, waveScale: 2 });
    turned.state = 1;
    expect(sea.heightAt(12, 34, 5)).toBe(turned.heightAt(12, 34, 5));
  });

  it('keeps its wind once a shader without `pro` has it built in', () => {
    const sea = new StormSea({ windAngle: 10 });
    sea.createMesh({ around: 16, rings: 8 });
    sea.setEnvironment({ windAngle: 90, waveScale: 0.5 });
    expect([sea.windAngle, sea.waveScale]).toEqual([10, 0.5]);
  });
});
