/**
 * What years of use leave on a street, painted by the road's own shader at no extra draw: iron drain grates and grime
 * along the gutter, fallen leaves and scraps of paper blown against the kerb, oil under where cars wait, and open
 * aggregate that shows close up. `streetWear` takes a road's colour and returns it worn.
 */
import { abs, clamp, cos, dot, float, floor, Fn, fract, length, max, mix, mod, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { worldNoise } from './worldLight';

// TSL's typings do not follow a function's laid-out inputs.
/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Repeats every 289 cells: far from the origin, a sine of the raw place loses its low bits. */
const hash = (p: N): N => fract(sin(dot(mod(p, 289) as N, vec2(127.1, 311.7))).mul(43758.5453));

const wearFn = Fn(([colour, at, along, kerb, lane, seg, px, noise]: [N, N, N, N, N, N, N, N]) => {
  const c = vec3(colour).toVar();
  const near = float(1).sub(smoothstep(0.02, 0.07, px)).toVar();

  // Aggregate: pale and dark mineral chips, gently tapered with distance so wide roads never go flat grey.
  const stones = at.mul(28).toVar();
  const chip = hash(floor(stones)).toVar();
  const spot = length(fract(stones).sub(0.5).sub(vec2(chip.sub(0.5), fract(chip.mul(37)).sub(0.5)).mul(0.5)));
  const round = float(1).sub(smoothstep(0.15, float(0.3).add(px.mul(18)), spot));
  const chips = round.mul(step(0.76, chip).mul(0.54).sub(step(chip, 0.32).mul(0.36)));
  c.mulAssign(float(1).add(chips.mul(float(1).sub(smoothstep(0.018, 0.055, px)))));

  // Broad patches, twin tyre-path polish tracks, oil centreline, and occasional hairline tar seams.
  const broad = noise.x.sub(0.5);
  c.mulAssign(float(1).add(broad.mul(0.42)));
  const wheelTrack = float(1).sub(smoothstep(0.12, 0.52, abs(abs(lane).sub(0.82))));
  c.mulAssign(float(1).sub(wheelTrack.mul(0.14).mul(float(0.6).add(noise.z.mul(0.4)))));
  const oil = float(1).sub(smoothstep(0.08, 0.72, abs(lane)));
  const drips = smoothstep(0.56, 0.8, noise.y);
  c.mulAssign(float(1).sub(oil.mul(drips).mul(0.28)));
  const seamBand = float(1).sub(smoothstep(0.01, 0.032, abs(fract(along.div(18).add(noise.x.mul(0.2))).sub(0.5))));
  const seamVis = smoothstep(0.45, 0.72, noise.w).mul(float(1).sub(smoothstep(0.025, 0.09, px)));
  c.mulAssign(float(1).sub(seamBand.mul(seamVis).mul(0.22)));

  // Grime washed to the gutter, uneven along it.
  const wash = noise.z.mul(0.6).add(0.25);
  c.mulAssign(float(1).sub(float(1).sub(smoothstep(0.05, wash.mul(1.7), kerb)).mul(0.34)));

  // Leaves and paper: one scrap to a 0.4 m square, most by the kerb.
  const cell = floor(at.div(0.4)).toVar();
  const h = hash(cell).toVar();
  const h2 = hash(cell.add(17)).toVar();
  const local = fract(at.div(0.4)).sub(0.5).sub(vec2(h, h2).sub(0.5).mul(0.5)).toVar();
  const turn = h2.mul(6.28);
  const r = vec2(local.x.mul(cos(turn)).sub(local.y.mul(sin(turn))), local.x.mul(sin(turn)).add(local.y.mul(cos(turn))).mul(2.1));
  const chance = mix(float(0.42), float(0.012), smoothstep(0.1, 1.1, kerb)).mul(smoothstep(0.35, 0.7, noise.w));
  const scrap = float(1).sub(smoothstep(0.13, float(0.15).add(px.mul(2)), length(r))).mul(step(h, chance)).mul(near);
  const paper = step(0.8, h2);
  const leaf = mix(vec3(0.27, 0.13, 0.035), vec3(0.42, 0.3, 0.06), hash(cell.add(5)));
  c.assign(mix(c, mix(leaf, vec3(0.62, 0.6, 0.55), paper), scrap.mul(0.9)));

  // A drain every 32 m of kerb, an iron grate with its slots across the gutter.
  const station = floor(along.div(32)).toVar();
  const d = along.sub(station.mul(32)).sub(hash(vec2(station, seg)).mul(8).add(12)).toVar();
  const box = max(abs(d).sub(0.46), abs(kerb.sub(0.33)).sub(0.24)).toVar();
  const grate = float(1).sub(smoothstep(px.negate(), px, box)).toVar();
  const rim = float(1).sub(smoothstep(0.012, px.add(0.03), abs(box.add(0.03))));
  const slot = smoothstep(0.2, 0.3, abs(fract(d.div(0.115)).sub(0.5))).mul(near);
  const iron = vec3(0.03, 0.033, 0.04).mul(clamp(float(1).sub(slot.mul(0.85)).add(rim.mul(0.9)), 0.1, 2));
  c.mulAssign(float(1).sub(float(1).sub(smoothstep(0, 0.7, box)).mul(0.24)));
  return mix(c, iron, grate);
}).setLayout({
  name: 'feStreetWear',
  type: 'vec3',
  inputs: [
    { name: 'colour', type: 'vec3' },
    { name: 'at', type: 'vec2' },
    { name: 'along', type: 'float' },
    { name: 'kerb', type: 'float' },
    { name: 'lane', type: 'float' },
    { name: 'seg', type: 'float' },
    { name: 'px', type: 'float' },
    { name: 'noise', type: 'vec4' },
  ],
});

export interface StreetWearInputs {
  /** World x, z. */
  at: N;
  /** Metres along the road. */
  along: N;
  /** Metres in from the kerb. */
  kerb: N;
  /** Metres across from the middle of the lane. */
  lane: N;
  /** A number of the road's own, so no two wear alike. */
  seed: N;
  /** Metres to a pixel. */
  pixel: N;
}

/** `colour` (linear) as the street has worn it. */
export function streetWear(colour: N, i: StreetWearInputs): N {
  const { at, along, lane, seed } = i;
  // Read here: a laid-out function cannot hold a texture.
  const noise = vec4(
    worldNoise(vec2(along.mul(0.06).add(seed), lane.mul(0.35))),
    worldNoise(vec2(along.mul(0.55).add(seed.mul(3)), lane.mul(1.6))),
    worldNoise(vec2(along.mul(0.5), seed)),
    worldNoise(at.mul(0.13).add(40)),
  );
  return (wearFn as N)(vec3(colour), vec2(at), float(along), float(i.kerb), float(lane), float(seed), float(i.pixel), noise);
}
