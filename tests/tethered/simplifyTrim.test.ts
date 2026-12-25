import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { simplifyTrimForPhone } from '../../examples/tethered/src/kit/dress.ts';

function loadKitPrimitives(pieceName: string): Map<string, THREE.BufferGeometry> {
  const buf = readFileSync(resolve('examples/public/assets/tethered/kit.glb'));
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const readAcc = (idx: number): Float32Array | Uint16Array | Uint32Array => {
    const acc = gltf.accessors[idx];
    const bv = gltf.bufferViews[acc.bufferView];
    const off = binStart + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const comps = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[acc.type];
    const ab = buf.buffer.slice(buf.byteOffset + off, buf.byteOffset + off + acc.count * comps * (acc.componentType === 5123 ? 2 : 4));
    if (acc.componentType === 5126) return new Float32Array(ab);
    if (acc.componentType === 5123) return new Uint16Array(ab);
    return new Uint32Array(ab);
  };
  const node = gltf.nodes.find((n: { name: string; mesh?: number }) => n.name === pieceName && n.mesh !== undefined);
  expect(node, `piece ${pieceName} exists in kit.glb`).toBeTruthy();
  const out = new Map<string, THREE.BufferGeometry>();
  for (const prim of gltf.meshes[node.mesh].primitives) {
    const matName = gltf.materials[prim.material].name;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(readAcc(prim.attributes.POSITION) as Float32Array, 3));
    if (prim.attributes.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(readAcc(prim.attributes.NORMAL) as Float32Array, 3));
    if (prim.attributes.TEXCOORD_0 !== undefined) g.setAttribute('uv', new THREE.BufferAttribute(readAcc(prim.attributes.TEXCOORD_0) as Float32Array, 2));
    if (prim.indices !== undefined) g.setIndex(new THREE.BufferAttribute(readAcc(prim.indices), 1));
    const nonIdx = g.index ? g.toNonIndexed() : g.clone();
    if (!nonIdx.getAttribute('normal')) nonIdx.computeVertexNormals();
    if (!nonIdx.getAttribute('uv')) nonIdx.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((nonIdx.getAttribute('position').count) * 2), 2));
    g.dispose();
    out.set(matName, nonIdx);
  }
  return out;
}

describe('simplifyTrimForPhone on real kit.glb', () => {
  it('keeps vent slanted blades, hub, and round grate unboxed while boxing its outer frame and strut', () => {
    const prims = loadKitPrimitives('vent');
    // grate (76 tris round ring): untouched
    expect(simplifyTrimForPhone(prims.get('grate')!).getAttribute('position').count / 3).toBe(76);
    // dark: 4 slanted blades (44*4) + hub (36) kept (212), outer strut (44) boxed (12) => 224
    expect(simplifyTrimForPhone(prims.get('dark')!).getAttribute('position').count / 3).toBe(224);
    // steel: bevelled frame (44) boxed => 12
    expect(simplifyTrimForPhone(prims.get('steel')!).getAttribute('position').count / 3).toBe(12);
  });

  it('keeps wall_pipes round pipes and collars unboxed while boxing brackets and tag', () => {
    const prims = loadKitPrimitives('wall_pipes');
    // steel: 4 m round pipe (44) kept
    expect(simplifyTrimForPhone(prims.get('steel')!).getAttribute('position').count / 3).toBe(44);
    // dark: 2 round pipes (44*2) + 2 collars (44*2) kept (176), 4 brackets (44*4) boxed (48) => 224
    expect(simplifyTrimForPhone(prims.get('dark')!).getAttribute('position').count / 3).toBe(224);
    // hazard: tag (44) boxed => 12
    expect(simplifyTrimForPhone(prims.get('hazard')!).getAttribute('position').count / 3).toBe(12);
  });

  it('keeps tank_valve wheel, stem, pipe, and flange unboxed while boxing the base plate', () => {
    const prims = loadKitPrimitives('tank_valve');
    expect(simplifyTrimForPhone(prims.get('machine_yellow')!).getAttribute('position').count / 3).toBe(60);
    expect(simplifyTrimForPhone(prims.get('steel')!).getAttribute('position').count / 3).toBe(72);
    // dark: flange (44) kept + base plate (44) boxed (12) => 56
    expect(simplifyTrimForPhone(prims.get('dark')!).getAttribute('position').count / 3).toBe(56);
  });

  it('keeps wall_light round lamp and rim unboxed while boxing its mounting block', () => {
    const prims = loadKitPrimitives('wall_light');
    expect(simplifyTrimForPhone(prims.get('worklight')!).getAttribute('position').count / 3).toBe(44);
    expect(simplifyTrimForPhone(prims.get('machine_yellow')!).getAttribute('position').count / 3).toBe(92);
    expect(simplifyTrimForPhone(prims.get('dark')!).getAttribute('position').count / 3).toBe(12);
  });

  it('still boxes true bevelled blocks (edge_cap, stair_nosing, wall_base, crate_corner)', () => {
    for (const [piece, mat, before, after] of [
      ['edge_cap', 'steel', 44, 12],
      ['stair_nosing', 'hazard', 44, 12],
      ['wall_base', 'steel', 44, 12],
      ['crate_corner', 'dark', 44, 12],
    ] as const) {
      const prims = loadKitPrimitives(piece);
      expect(prims.get(mat)!.getAttribute('position').count / 3).toBe(before);
      expect(simplifyTrimForPhone(prims.get(mat)!).getAttribute('position').count / 3).toBe(after);
    }
  });
});
