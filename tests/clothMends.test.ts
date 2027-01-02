/** What a review of the faster cloth step found: packed body attributes, normals, legs in Run, the stool. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { dressPerson } from '../src/experimental/cloth/dress';
import { street } from '../examples/studio-person/street';

const still = { turn: 0, blink: 0, look: 0, smile: 0 };
const garmentOf = (group: THREE.Object3D) =>
  (group.getObjectByName('Pleated skirt') ?? group.getObjectByName('Open wool coat')) as THREE.SkinnedMesh;

/** Largest distance between a garment's normals and a full recount. */
function normalError(geo: THREE.BufferGeometry): number {
  const full = geo.clone();
  full.computeVertexNormals();
  const a = geo.attributes.normal, b = full.attributes.normal;
  let worst = 0;
  for (let i = 0; i < a.count; i++) worst = Math.max(worst, Math.hypot(a.getX(i) - b.getX(i), a.getY(i) - b.getY(i), a.getZ(i) - b.getZ(i)));
  return worst;
}

/** A ring-shaped tube on one bone, top at 0.9 m. */
function tube(radius: number, rows: number, stride: number, skeleton: THREE.Skeleton): THREE.SkinnedMesh {
  const pos: number[] = [], si: number[] = [], sw: number[] = [], index: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < stride; c++) {
      const a = (c / stride) * Math.PI * 2;
      pos.push(Math.sin(a) * radius, 0.9 - (r / (rows - 1)) * 0.4, Math.cos(a) * radius);
      si.push(0, 1, 0, 0);
      sw.push(0.6, 0.4, 0, 0);
      if (r + 1 === rows) continue;
      const b = r * stride + ((c + 1) % stride), i = r * stride + c;
      index.push(i, i + stride, b, b, i + stride, b + stride);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  mesh.bind(skeleton, new THREE.Matrix4());
  return mesh;
}

/** A 20 cm skirt over a 23 cm body, run for half a second. */
function wear(change: (body: THREE.BufferGeometry) => void, authored = false) {
  const hips = new THREE.Bone(), spine = new THREE.Bone();
  hips.name = 'hips';
  spine.name = 'spine';
  hips.position.y = 0.9;
  hips.add(spine);
  const root = new THREE.Group();
  root.add(hips);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([hips, spine]);
  const skirt = tube(0.2, 8, 24, skeleton), body = tube(0.23, 10, 32, skeleton);
  skirt.geometry.userData.hang = { pin: 1, rows: 8, stride: 24, closed: true, lining: 0 };
  if (authored) (skirt.geometry.attributes.normal.array as Float32Array).fill(Math.sqrt(1 / 3));
  change(body.geometry);
  root.add(skirt, body);
  const dressed = dressPerson(skirt, { hangLineY: 0.9, underMeshes: [body] });
  const go = (n: number) => { for (let f = 0; f < n; f++) dressed.step(1 / 60); };
  go(30);
  return { skirt, body, dressed, go };
}
const hemRadius = (skirt: THREE.SkinnedMesh) => {
  const p = skirt.geometry.attributes.position;
  let far = 0;
  for (let i = 7 * 24; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i), p.getZ(i)));
  return far;
};

describe('a body with packed attributes', () => {
  const plain = hemRadius(wear(() => {}).skirt);

  it('normalized byte weights hold the cloth where float weights do', () => {
    const { skirt } = wear((g) => {
      const w = g.attributes.skinWeight;
      g.setAttribute('skinWeight', new THREE.BufferAttribute(Uint8Array.from(w.array, (v) => Math.round(v * 255)), 4, true));
    });
    expect(plain).toBeGreaterThan(0.23);
    expect(plain).toBeLessThan(0.26);
    expect(hemRadius(skirt)).toBeCloseTo(plain, 3);
  });

  it('so do interleaved and normalized short positions', () => {
    const { skirt } = wear((g) => {
      const n = g.attributes.position.count, all = new Float32Array(n * 11);
      const names = [['position', 3, 0], ['skinIndex', 4, 3], ['skinWeight', 4, 7]] as const;
      for (const [name, size, at] of names)
        for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) all[i * 11 + at + k] = g.attributes[name].getComponent(i, k);
      const packed = new THREE.InterleavedBuffer(all, 11);
      for (const [name, size, at] of names) g.setAttribute(name, new THREE.InterleavedBufferAttribute(packed, size, at));
    });
    expect(hemRadius(skirt)).toBeCloseTo(plain, 5);
    const short = wear((g) => {
      g.setAttribute('position', new THREE.BufferAttribute(Int16Array.from(g.attributes.position.array, (v) => Math.round(v * 32767)), 3, true));
    });
    expect(hemRadius(short.skirt)).toBeCloseTo(plain, 3);
  });

  it('follows a packed body that changes shape', () => {
    const { skirt, body, go } = wear((g) => {
      g.setAttribute('position', new THREE.BufferAttribute(Int16Array.from(g.attributes.position.array, (v) => Math.round(v * 32767)), 3, true));
    });
    const p = body.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 1.2, p.getY(i), p.getZ(i) * 1.2);
    p.needsUpdate = true;
    go(30);
    expect(hemRadius(skirt)).toBeGreaterThan(0.23 * 1.2);
  });

  it('follows a body whose geometry is replaced', () => {
    const { skirt, body, go } = wear((g) => { g.scale(0.15 / 0.23, 1, 0.15 / 0.23); });
    expect(hemRadius(skirt)).toBeLessThan(0.23);
    const wide = body.geometry.clone();
    wide.scale(0.23 / 0.15, 1, 0.23 / 0.15);
    body.geometry = wide;
    go(30);
    expect(hemRadius(skirt)).toBeCloseTo(plain, 2);
  });
});

describe('normals after a step', () => {
  for (const outfit of ['overcoat', 'pleats'] as const)
    for (const level of [0, 1])
      it(`equal a full recount: ${outfit}, ${level ? 'Phone' : 'High'}`, () => {
        const { group, play } = street(level, [], undefined, outfit);
        const geo = garmentOf(group).geometry;
        const { lining } = geo.userData.hang;
        expect(lining > 0).toBe(outfit === 'overcoat');
        const rest = geo.attributes.position.array.slice();
        for (const mode of ['Walk', 'Raised', 'Run', 'Climb', 'Sit']) {
          for (let f = 0; f <= 40; f++) play(mode, f / 30, still);
          if (mode !== 'Raised') expect(geo.attributes.position.array).not.toEqual(rest);
          expect(normalError(geo), mode).toBeLessThan(1e-4);
        }
      });

  it('even where the garment came with its own, and after a reset', () => {
    const { skirt, dressed, go } = wear(() => {}, true);
    expect(normalError(skirt.geometry)).toBeLessThan(1e-4);
    dressed.reset();
    go(1);
    expect(normalError(skirt.geometry)).toBeLessThan(1e-4);
    go(5);
    expect(normalError(skirt.geometry)).toBeLessThan(1e-4);
  });
});

it('the pleated skirt on High keeps the legs in while running', () => {
  const { play, measureCloth } = street(0, [], undefined, 'pleats');
  let through = 0, deepest = 0;
  // Before this, 24 of these 90 frames had a leg through, up to 10.6 cm: the legs were sought no lower than the skinned hem.
  for (let f = 0; f < 90; f++) {
    play('Run', f / 60, still);
    const m = measureCloth()!;
    if (m.penetratingCount) through++;
    deepest = Math.max(deepest, m.maxPenetrationM);
  }
  expect(through).toBe(0);
  expect(deepest).toBeLessThan(0.001);
});

it.each(['Walk', 'Run', 'Turn'] as const)(
  'the pleated skirt on High keeps a smooth hem in %s at 60 fps',
  (mode) => {
    const { group, play, measureCloth } = street(0, [], undefined, 'pleats');
    const skirt = garmentOf(group);
    const { rows, stride } = skirt.geometry.userData.hang as { rows: number; stride: number };
    const pos = skirt.geometry.attributes.position;
    const si = skirt.geometry.attributes.skinIndex;
    const sw = skirt.geometry.attributes.skinWeight;
    const rBase = (rows - 1) * stride;
    let over8 = 0, worstDy = 0, through = 0;

    for (let f = 0; f < 180; f++) {
      play(mode, f / 60, still);
      if (measureCloth()!.penetratingCount) through++;
      skirt.updateMatrixWorld(true);
      skirt.skeleton.update();
      const bm = skirt.skeleton.boneMatrices!;
      const bme = skirt.bindMatrix.elements;
      const bie = skirt.bindMatrixInverse.elements;
      const mwe = skirt.matrixWorld.elements;
      const hemY = new Float32Array(stride);
      for (let c = 0; c < stride; c++) {
        const vi = rBase + c;
        const px = pos.getX(vi), py = pos.getY(vi), pz = pos.getZ(vi);
        const bx = bme[0] * px + bme[4] * py + bme[8] * pz + bme[12];
        const by = bme[1] * px + bme[5] * py + bme[9] * pz + bme[13];
        const bz = bme[2] * px + bme[6] * py + bme[10] * pz + bme[14];
        let sx = 0, sy = 0, sz = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(vi, k);
          if (w <= 0) continue;
          const o = Math.round(si.getComponent(vi, k)) * 16;
          sx += (bm[o] * bx + bm[o + 4] * by + bm[o + 8] * bz + bm[o + 12]) * w;
          sy += (bm[o + 1] * bx + bm[o + 5] * by + bm[o + 9] * bz + bm[o + 13]) * w;
          sz += (bm[o + 2] * bx + bm[o + 6] * by + bm[o + 10] * bz + bm[o + 14]) * w;
        }
        const lx = bie[0] * sx + bie[4] * sy + bie[8] * sz + bie[12];
        const ly = bie[1] * sx + bie[5] * sy + bie[9] * sz + bie[13];
        const lz = bie[2] * sx + bie[6] * sy + bie[10] * sz + bie[14];
        hemY[c] = mwe[1] * lx + mwe[5] * ly + mwe[9] * lz + mwe[13];
      }
      let frameMax = 0;
      for (let c = 0; c < stride; c++) {
        const dy = Math.abs(hemY[(c + 1) % stride] - hemY[c]);
        if (dy > frameMax) frameMax = dy;
      }
      if (frameMax > 0.08) over8++;
      if (frameMax > worstDy) worstDy = frameMax;
    }
    expect(over8, mode).toBe(0);
    expect(worstDy, mode).toBeLessThanOrEqual(0.08);
    expect(through, mode).toBe(0);
  },
  30_000,
);

describe('the stool', () => {
  for (const outfit of ['overcoat', 'pleats'] as const)
    for (const level of [0, 1, 2])
      it(`never stands in or under a hanging garment: ${outfit}, level ${level}`, () => {
        const { group, play } = street(level, [], undefined, outfit);
        const garment = garmentOf(group), stool = group.getObjectByName('Studio bench')!;
        for (const mode of ['Rest', 'Raised', 'Forward', 'Sit', 'Rest']) {
          play(mode, mode === 'Sit' ? 2.5 : 0, still);
          if (mode === 'Sit') {
            expect(stool.visible).toBe(true);
            continue;
          }
          garment.computeBoundingBox();
          const cloth = garment.boundingBox!.clone().applyMatrix4(garment.matrixWorld);
          const box = new THREE.Box3().setFromObject(stool);
          box.max.y = cloth.max.y; // also what would stand below the hem
          expect(stool.visible && box.intersectsBox(cloth), mode).toBe(false);
        }
      });
});
