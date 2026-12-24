/**
 * The mountains' foot as rock (`forest.glb`'s cliff faces, crags, talus and boulders): the models are shells of a few
 * large flat triangles, each painted one colour and open at the back. Here a cliff gets beds that break off in blocks,
 * soft edges and an overgrown bank behind it, and all of them are painted as one stone, in level beds with cracks,
 * stains and moss where it lies flat, by where they stand and not by triangle. The same rock as the highway's cuts.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addWorldLight } from '../../../src/kits/urban/index';
import { reliefHeight, type Relief } from './relief';
import { islandEnv, srgb, ubCloudShade, ubLine, ubMist, ubMistColour, ubNoise, type N } from './ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { attribute, float, Fn, fract, fwidth, If, max, mix, normalWorld, positionWorld, smoothstep, vec2, vec3, vec4 } = TSL as any;

const ROCKS = /^(cliff_face|crag|talus|boulder|rock_)/;
/** Is this model of `forest.glb` stone? */
export const isRock = (kind: string): boolean => ROCKS.test(kind);

/** How far behind a cliff its bank comes down to the ground, m. */
const BANK = 7.5;
/** Edges sharper than this stay edges, rad. */
const CREASE = 0.85;

const frac = (v: number): number => v - Math.floor(v);
const hash = (a: number, b: number): number => frac(Math.sin(a * 12.9898 + b * 78.233 + 1.7) * 43758.5453);

/** Every triangle in four, by the middles of its sides. */
function subdivide(p: ArrayLike<number>): number[] {
  const out: number[] = [];
  const mid = (a: number, b: number): number[] => [0, 1, 2].map((k) => (p[a + k] + p[b + k]) / 2);
  for (let i = 0; i < p.length; i += 9) {
    const [a, b, c] = [i, i + 3, i + 6].map((o) => [p[o], p[o + 1], p[o + 2]]);
    const ab = mid(i, i + 3), bc = mid(i + 3, i + 6), ca = mid(i + 6, i);
    out.push(...a, ...ab, ...ca, ...ab, ...b, ...bc, ...ca, ...bc, ...c, ...ab, ...bc, ...ca);
  }
  return out;
}

/** Points of the outline a cliff shows from behind: its height at steps across, and how far back it goes there. */
function brink(p: ArrayLike<number>, steps: number, x0: number, x1: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  const reach = (x1 - x0) / steps;
  for (let i = 0; i <= steps; i++) {
    const x = x0 + reach * i;
    let y = 0, z = Infinity;
    for (let v = 0; v < p.length; v += 3) {
      if (Math.abs(p[v] - x) > reach * 0.8 || p[v + 2] > z + 0.6) continue;
      if (p[v + 2] < z - 0.6) y = p[v + 1];
      else y = Math.max(y, p[v + 1]);
      z = Math.min(z, p[v + 2]);
    }
    out.push([x, y, z]);
  }
  return out;
}

/**
 * A model of `forest.glb` (not indexed, `position` and `color`) ready for {@link forestMaterial}: `aRock` 0 for a
 * plant, 1 stone, 2 overgrown bank; stone also gets its shape.
 */
export function shapeForestModel(g: THREE.BufferGeometry, kind: string): THREE.BufferGeometry {
  const flat = (n: number, v: number) => new THREE.BufferAttribute(new Float32Array(n).fill(v), 1);
  if (!isRock(kind)) {
    g.setAttribute('aRock', flat(g.getAttribute('position').count, 0));
    return g;
  }
  let pos: number[] = Array.from(g.getAttribute('position').array);
  const cliff = kind.startsWith('cliff_face');
  if (cliff || kind === 'crag') {
    pos = subdivide(pos);
    let r = 1;
    for (let i = 0; i < pos.length; i += 3) r = Math.max(r, Math.abs(pos[i]));
    for (let i = 0; i < pos.length; i += 3) {
      const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
      if (y < 0.05) continue;
      // Beds a metre or so thick; along each, blocks stand out or have broken off.
      const bed = Math.floor(y / 1.15 + 0.35 * Math.sin(x * 0.31));
      const along = cliff ? x : Math.atan2(z, x) * 2.4;
      const out = (hash(bed, Math.floor(along / 2.1 + bed * 0.43)) - 0.45) * (cliff ? 0.95 : 0.5) + (hash(Math.round(x * 7), Math.round(y * 7) + Math.round(z * 7)) - 0.5) * 0.22;
      if (cliff) {
        // Nothing at the ends, where the next one stands against it.
        const k = Math.min(1, (r - Math.abs(x)) / 1.5) * (z > -1.5 ? 1 : 0);
        pos[i + 2] = z + out * k;
        pos[i + 1] = y + (hash(Math.round(x * 5), Math.round(z * 5)) - 0.5) * 0.3 * k;
      } else {
        const l = Math.hypot(x, z) || 1;
        pos[i] = x + (x / l) * out;
        pos[i + 2] = z + (z / l) * out;
      }
    }
  }
  const stone = pos.length / 3;
  if (cliff) {
    // The bank: from the brink back down into the ground, round shouldered, closing both ends.
    const steps = 12;
    const edge = brink(pos, steps, -11.2, 11.1);
    const at = (i: number, t: number): number[] => {
      const [x, y, z] = edge[i];
      const drop = 1 - t * t * (3 - 2 * t);
      const lump = t > 0 && t < 1 ? (hash(i, t * 9) - 0.5) * 0.7 : 0;
      return [x * (1 + 0.05 * t), (y + 0.02) * drop + lump * drop - 0.35 * t, z - BANK * t - lump];
    };
    const rows = [0, 0.3, 0.62, 1];
    for (let i = 0; i < steps; i++) {
      for (let k = 0; k + 1 < rows.length; k++) {
        const a = at(i, rows[k]), b = at(i + 1, rows[k]), c = at(i + 1, rows[k + 1]), d = at(i, rows[k + 1]);
        pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
    }
    for (const [i, s] of [[0, -1], [steps, 1]] as const) {
      // The end of the shell, from its foot in front to the bank's behind.
      const front = [edge[i][0], -0.3, 1.2], top = at(i, 0), foot = [edge[i][0], -0.3, edge[i][2]];
      const back = [at(i, rows[1]), at(i, rows[2]), at(i, rows[3])];
      const fan = [front, top, ...back];
      for (let k = 0; k + 1 < fan.length; k++) pos.push(...foot, ...(s > 0 ? [...fan[k + 1], ...fan[k]] : [...fan[k], ...fan[k + 1]]));
    }
  }
  let out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const what = flat(pos.length / 3, 1);
  for (let i = stone; i < what.count; i++) what.setX(i, 2);
  out.setAttribute('aRock', what);
  // Corners a hair apart are one corner: they'd shade as a crack.
  out = toCreasedNormals(mergeVertices(out, 1e-3).toNonIndexed(), CREASE);
  out.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length).fill(1), 3));
  return out;
}

/** Cliffs as high as the hill they stand against: where it runs out they run out, not stand alone in a field. */
export function settleCliffs<T extends { kind: string; x: number; z: number; heading: number; sy: number }>(items: readonly T[], relief: Relief): T[] {
  return items.map((p) => {
    if (!p.kind.startsWith('cliff_face')) return p;
    let hill = 0;
    for (const d of [10, 18, 28]) hill = Math.max(hill, reliefHeight(relief, p.x - Math.sin(p.heading) * d, p.z - Math.cos(p.heading) * d));
    return { ...p, sy: p.sy * Math.min(1, 0.3 + hill * 0.16) };
  });
}

/** Limestone in level beds, `c` its own colour, at `p` where it faces `up`: dark under each bed, cracked and stained. */
export function beds(c: N, p: N, up: N): N {
  const px = max(fwidth(p.y), 0.004);
  const steep = float(1).sub(smoothstep(0.35, 0.7, up)).toVar();
  const y = p.y.add(ubNoise(p.xz.mul(0.12)).mul(0.5)).toVar();
  const thick = ubLine(fract(y.div(0.95)).sub(0.5), 0.45, px).oneMinus();
  const thin = ubLine(fract(y.div(0.31).add(0.3)).sub(0.5), 0.44, px.mul(3)).oneMinus();
  const along = p.x.add(p.z).mul(0.8);
  const crack = smoothstep(0.7, 0.86, ubNoise(vec2(along.mul(1.6), y.div(0.95).floor().mul(7))));
  const lit = c.mul(float(1).sub(max(max(thick.mul(0.5), thin.mul(0.26)), crack.mul(0.26)).mul(steep))).toVar();
  const stain = smoothstep(0.45, 0.85, ubNoise(vec2(along.mul(0.5), p.y.mul(0.22))));
  lit.assign(mix(lit, lit.mul(vec3(0.66, 0.62, 0.58)), stain.mul(steep).mul(0.7)));
  return lit.mul(ubNoise(p.xz.mul(1.3).add(p.y)).mul(0.24).add(0.88));
}

/** The forest's one material: plants in their own colours, stone and bank painted here (`aRock`). */
export function forestMaterial(): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  mat.name = 'curbside-forest';
  mat.colorNode = Fn(() => {
    const out = (attribute('color', 'vec3') as N).toVar();
    const rock = attribute('aRock', 'float') as N;
    If(rock.greaterThan(0.5), () => {
      const p = positionWorld.toVar();
      const up = normalWorld.y.toVar();
      const broad = ubNoise(p.xz.mul(0.055).add(3)).toVar();
      const mid = ubNoise(p.xz.mul(0.9).add(p.y.mul(0.6))).toVar();
      const stone = beds(mix(srgb(0.6, 0.53, 0.44), srgb(0.75, 0.69, 0.58), mix(broad, mid, 0.45)), p, up);
      const green = mix(srgb(0.3, 0.29, 0.17), srgb(0.29, 0.37, 0.17), mix(mid, broad, 0.4)).mul(mid.mul(0.35).add(0.8));
      // Grass and moss lie on what is level, and creep a little down from it.
      const grown = max(smoothstep(0.62, 0.86, up.add(mid.sub(0.5).mul(0.42))).mul(0.9), rock.sub(1));
      out.assign(mix(stone, green, grown));
      out.mulAssign(float(1).sub(islandEnv.wetness.mul(0.22)));
      const snow = islandEnv.snow.mul(smoothstep(0.45, 0.8, up)).mul(0.9);
      out.assign(mix(out, srgb(0.82, 0.84, 0.88), snow));
      out.assign(mix(out, ubMistColour(), ubMist(p.xz, p.y, 0.9).mul(0.5)));
      out.mulAssign(ubCloudShade(p.xz));
    });
    return vec4(out, 1);
  })();
  addWorldLight(mat);
  return mat;
}
