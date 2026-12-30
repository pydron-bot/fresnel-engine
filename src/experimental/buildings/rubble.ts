import { BoxGeometry } from 'three';
import { allAtOnce } from '../../core/steps';
import { breakModel, meshArrays } from '../fracture';
import type { Member } from './collapse';
import { sample, type Point } from './layout';

/** A floor starts to give after the one below it. Position at an absolute
 * time avoids differences between a long phone frame and two short ones. */
export function fallAt(m: Member, time: number) {
  const h = m.size[1],
    drop = m.floor * (h - 0.24);
  const age = Math.max(0, time - m.floor * 0.19 - (m.kind === 'bay' ? 0.1 : 0));
  const distance = 4.905 * age * age;
  return { distance: Math.min(distance, drop), age, broken: age > 0 && distance >= drop };
}

export interface Fragment {
  points: Float32Array;
  center: Point;
  tint: number;
  brick: boolean;
  spin: number;
}

/** Fracture a small bank of reusable slab patterns once. A span settles
 * as a layer of concrete. Masonry and columns topple out into the street.
 * This is a compacted pile, not a solver for individual rigid bodies. */
export function rubbleFor(seed: number, brick: boolean) {
  const unit = new BoxGeometry();
  const shape = meshArrays(unit);
  unit.dispose();
  const patterns = Array.from({ length: 4 }, (_, i) =>
    allAtOnce(breakModel(shape, { seed: (seed + i) >>> 0, pieces: 6, through: 1 })),
  );
  return (m: Member) => {
    const [x, , z] = m.center,
      [w, h, d] = m.size,
      post = m.kind === 'post';
    const fragments: Fragment[] = [];
    let index = m.floor * 10007 + m.column * 313 + (post ? (z > 0 ? 131 : 211) : 0);
    const next = () => sample(seed, index++);
    function slab(
      cx: number,
      cy: number,
      cz: number,
      width: number,
      height: number,
      depth: number,
      masonry: boolean,
      scatter: number,
    ) {
      const pattern = patterns[Math.floor(next() * patterns.length)];
      for (const p of pattern.pieces) {
        const points = pattern.position.slice(p.first * 9, (p.first + p.count) * 9);
        // A slight rake on the broken top, with the underside still in contact.
        const rake = (next() - 0.5) * 1.1;
        const lean = (next() - 0.5) * 0.96;
        const thickness = 0.9 + next() * 0.34;
        for (let i = 0; i < points.length; i += 3) {
          const u = points[i],
            v = points[i + 1] + p.center[1] + 0.5;
          points[i] = u * width;
          points[i + 1] = height * Math.max(0, v) * Math.max(0.3, thickness + rake * u + lean * points[i + 2]);
          points[i + 2] *= depth;
        }
        const center: Point = [
          cx + p.center[0] * width + scatter * (next() - 0.5),
          cy,
          cz + p.center[2] * depth + scatter * (next() - 0.5),
        ];
        fragments.push({
          points,
          center,
          brick: masonry,
          tint: 0.67 + 0.46 * next(),
          spin: scatter * 1.6 * (next() - 0.5),
        });
      }
    }
    if (post) {
      const length = h * 0.82;
      slab(x, 0, z + Math.sign(z) * (length / 2 + 0.24), w * 1.6, 0.24, length, brick, 0.64);
    } else {
      const n = Math.ceil(d / Math.max(3, w)),
        pitch = d / n;
      for (let j = 0; j < n; j++) slab(x, m.floor * 0.24, (j + 0.5) * pitch - d / 2, w, 0.24, pitch, false, 0.31);
      for (const s of [-1, 1]) {
        // Spread lower courses out further. The lower courses form steps.
        const run = (brick ? h : 1.75) + (5 - m.floor) * 0.76;
        slab(x, m.floor * 0.18, s * (d / 2 + run / 2), w, 0.18, run, brick, 0.65);
      }
    }
    return fragments;
  };
}
