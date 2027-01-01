import { describe, expect, it } from 'vitest';
import { SkinnedMesh } from 'three/webgpu';
import { street } from '../examples/studio-person/street';

describe('street character fitting', () => {
  it.each([0, 1, 2, 3])('holds the same pose on repeat and after changing clips at detail %i', (level) => {
    const { group, play } = street(level, []);
    const mesh = group.children.find((o): o is SkinnedMesh => o instanceof SkinnedMesh)!;
    const { position, skinWeight, skinIndex } = mesh.geometry.attributes;
    expect(skinIndex.count).toBe(position.count);
    expect(skinWeight.count).toBe(position.count);
    let error = 0;
    for (let i = 0; i < position.count; i++) {
      const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i);
      error = Math.max(error, Math.abs(sum - 1));
    }
    expect(error).toBeLessThan(1e-6);
    const frame = (mode: string, time: number) => {
      play(mode, time, { look: 0, smile: 0, blink: 0, turn: 0 });
      group.updateMatrixWorld(true);
      return mesh.skeleton.bones.flatMap((b) => b.matrixWorld.toArray());
    };
    const run = frame('Run', 0.12);
    expect(run.every(Number.isFinite)).toBe(true);
    expect(frame('Run', 0.12)).toEqual(run);
    expect(frame('Walk', 0.2)).not.toEqual(run);
    expect(frame('Run', 0.12)).toEqual(run);
  });
});
