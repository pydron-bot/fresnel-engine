import { describe, expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { fitPoint, fitPiece, people, type Adult } from '../examples/studio-person/cast';
import { face } from '../examples/studio-person/head';
import { street } from '../examples/studio-person/street';
import { Surface } from '../examples/studio-person/mesh';

describe.each(Object.keys(people) as Adult[])('Shared character fit · %s', (id) => {
  it('preserves the topology and transfers the smiling blink to its fitted endpoint', () => {
    const mesh = face(true, false, id === 'sienna');
    const reference = mesh.vertices.map((v) => {
      const end = v.p.clone();
      for (const d of [v.smile, v.blink, v.seal]) if (d) end.add(d);
      return fitPoint(end, id);
    });
    const material = new T.MeshBasicMaterial();
    const part = fitPiece(mesh.build(material, 'Face'), id, false);
    const geo = part.mesh.geometry;
    expect(Array.from(geo.index!.array)).toEqual(mesh.indices);
    const pose = { smile: 1, blink: 1, look: 0, turn: 0 };
    part.pose(pose);
    const p = geo.attributes.position;
    const at = new T.Vector3();
    let delta = 0;
    reference.forEach((v, i) => {
      delta = Math.max(delta, v.distanceTo(at.fromBufferAttribute(p, i)));
    });
    expect(delta).toBeLessThan(1e-6);
    expect(geo.attributes.normal.array.every(Number.isFinite)).toBe(true);
    geo.dispose();
    material.dispose();
  });
  it('keeps the head anchored at eye height after stature changes', () => {
    const pin = new Surface();
    pin.grid(1, 1, (u, v) => ({ p: new T.Vector3(0.001 * u, 0.001 * v, 0) }));
    const part = pin.build(new T.MeshBasicMaterial(), 'Eye marker');
    const { group, play } = street(1, [part], id);
    play('Rest', 0, { smile: 0, blink: 0, look: 0, turn: 0 });
    group.updateMatrixWorld(true);
    const eye = part.mesh.getWorldPosition(new T.Vector3());
    expect(eye.y).toBeCloseTo(1.566 * people[id].height, 5);
    expect(part.mesh.getWorldScale(new T.Vector3()).x).toBeCloseTo(0.94, 5);
    for (const clip of ['Walk', 'Run', 'Turn', 'Idle']) {
      play(clip, 0.24, { smile: 1, blink: 0.5, look: 0, turn: 0 });
      group.updateMatrixWorld(true);
      expect(Math.abs(eye.y - part.mesh.getWorldPosition(new T.Vector3()).y)).toBeLessThan(0.16);
    }
  });
  it('holds the distant silhouette within budget', () => {
    for (const level of [2, 3]) {
      let triangles = 0;
      const { group } = street(level, [], id);
      group.traverse((o) => {
        if (o instanceof T.Mesh) {
          triangles += o.geometry.index!.count / 3;
          expect(o.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
        }
      });
      expect(triangles).toBeGreaterThan(0);
      expect(triangles).toBeLessThanOrEqual(3000);
    }
  });
});

it('varies the resting shoulders and elbows without changing the gait or leaking poses across fits', () => {
  function sample(id?: Adult) {
    const { group, play } = street(3, [], id);
    const mesh = group.children.find((item): item is T.SkinnedMesh => item instanceof T.SkinnedMesh)!;
    const read = (mode: string) => {
      play(mode, 0.21, { look: 0, turn: 0, smile: 0, blink: 0 });
      const q = (key: string) => mesh.skeleton.getBoneByName(key)!.quaternion.toArray();
      return { chest: q('chest'), arm: q('lowerArmL'), leg: q('thighL'), foot: q('footR') };
    };
    const idle = read('Idle');
    const run = read('Run');
    expect(read('Idle')).toEqual(idle);
    return { idle, run };
  }
  const base = sample();
  const bodies = Object.keys(people).map((k) => sample(k as Adult));
  for (const { run } of bodies) {
    expect(run.leg).toEqual(base.run.leg);
    expect(run.foot).toEqual(base.run.foot);
  }
  for (const key of ['chest', 'arm'] as const) {
    expect(new Set(bodies.map((b) => b.idle[key].join(','))).size).toBe(bodies.length);
  }
  expect(sample()).toEqual(base);
});
