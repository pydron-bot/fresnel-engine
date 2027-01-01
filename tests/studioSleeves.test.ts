import { describe, expect, it } from 'vitest';
import { SkinnedMesh, Vector3 } from 'three/webgpu';
import { HUMANOID_BONES } from '../src/assets/humanoid/rig';
import { street } from '../examples/studio-person/street';

const cast = [undefined, 'sienna', 'petrol', 'cornflower'] as const;
const pose = { blink: 0, turn: 0, smile: 0, look: 0 };
describe.each(cast)('Set-in sleeves · %s', (id) => {
  for (const cut of ['overcoat', 'pleats'] as const)
    for (const level of [0, 1])
      it(`${cut}, level ${level} keeps its cut and stays attached when reaching`, () => {
        const { group, play } = street(level, [], id, cut);
        const mesh = group.getObjectByName(cut === 'overcoat' ? 'Open wool coat' : 'Pleated skirt') as SkinnedMesh;
        const { skinIndex, position } = mesh.geometry.attributes;
        expect(mesh.geometry.index!.count / 3).toBe((cut === 'overcoat' ? [16812, 2396] : [10144, 2272])[level]);
        const stride = level ? 11 : 37;
        const start = Array.from({ length: position.count }, (_, i) => i).find(
          (i) => HUMANOID_BONES[skinIndex.getY(i)] === 'upperArmL',
        )!;
        const ring = (j: number) =>
          Array.from({ length: stride }, (_, i) => mesh.getVertexPosition(start + j * stride + i, new Vector3()));
        function reach(name: string) {
          play(name, 0, pose);
          const top = ring(0);
          const cuff = ring(11);
          // The inner edge stays inside the torso. Every ring closes at the
          // texture seam even while its two sides move with different bones.
          expect(top.every((p) => p.x < 0.1 && p.y > 1.26 && p.y < 1.38 && Math.abs(p.z) < 0.051)).toBe(true);
          for (let j = 0; j <= 12; j++) {
            const row = ring(j);
            expect(row[0].distanceTo(row[stride - 1])).toBeLessThan(1e-6);
            expect(row.every((p) => Number.isFinite(p.lengthSq()))).toBe(true);
          }
          return { top, cuff };
        }
        const rest = reach('Rest');
        expect(rest.cuff.every((p) => p.y < 0.9)).toBe(true);
        const up = reach('Raised');
        expect(up.top).toEqual(rest.top);
        expect(up.cuff.every((p) => p.y > 1.6)).toBe(true);
        const forward = reach('Forward');
        expect(forward.top).toEqual(rest.top);
        expect(forward.cuff.every((p) => p.z > 0.45)).toBe(true);
        expect(reach('Rest')).toEqual(rest);
      });
});
