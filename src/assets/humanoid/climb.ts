/**
 * Getting in and out of boats, over walls and on and off seats (`src/assets/humanoid/climb.ts`): passages of a
 * {@link HumanoidMove} built from the things that are held and stood on, so one description fits a grown man and a child
 * of seven, a rail that heaves and one that doesn't.
 *
 * | passage | what it is |
 * |---|---|
 * | {@link haulOut} | out of the water over a rail: hang, bob, heave, chest over, a leg up, hands and knees, on the feet |
 * | {@link stepOver} | over a rail standing: a hand on it, a foot on it, the other one down inside |
 * | {@link sitDown} / {@link standUp} | onto a seat behind them, and up from it |
 * | {@link stepUp} | up onto a ledge as high as their hip: a hand on a post, a big step; the small ones on hands and knees |
 * | {@link dropIn} | off an edge into water |
 *
 * Each takes a move, the second it starts and the body, writes its keys and returns when it ends. `tempo` 1 is somebody
 * in a hurry who can; 0.8 is old, cold or careful.
 */
import type { HumanoidMove, Vec3 } from './moves';
import type { HumanoidPuppet } from './stance';

/**
 * A rail to get over, in a frame of its own: the origin on the floor inside, under the middle of the rail; +Z leads
 * inside, +Y up, and so +X to the left of whoever comes in.
 */
export interface ClimbRail {
  /** The rail's frame, and one like it whose y 0 is the water's surface there. */
  on: string;
  water: string;
  /** Top of the rail over the floor, and half its thickness. */
  top: number;
  radius: number;
  /** What hangs outside to hold on to: a grab line. Left and right hand. */
  grips: { L: Vec3; R: Vec3 };
  /** Holds beside the way in, at standing height: a handrail, a post, the corner of a locker. */
  inside?: { L?: Vec3; R?: Vec3 };
}

export interface ClimbStyle {
  tempo?: number;
  /** The leg that goes first. */
  lead?: 'L' | 'R';
  /** Seconds on hands and knees to get their breath back. */
  breath?: number;
}

const other = (s: 'L' | 'R'): 'L' | 'R' => (s === 'L' ? 'R' : 'L');
/** Hooked over a line, laid flat on something, flat with the fingers ahead. */
const GRIP = { fingers: [0, 0.85, 0.5] as Vec3, palm: [0, -0.5, 0.85] as Vec3 };
const FLAT = { fingers: [0, -0.1, 1] as Vec3, palm: [0, -1, -0.1] as Vec3 };
const KNEELING = { toe: [0, -1, 0.2] as Vec3, up: [0, 0.2, 1] as Vec3 };

/** They hang from the grab line in the water, ready to climb: the first keys of {@link haulOut}, and a pose to wait in. */
export function hang(m: HumanoidMove, t: number, p: HumanoidPuppet, rail: ClimbRail): void {
  const k = p.scale;
  m.body(t, rail.water, [0, -0.27 * k, -(rail.radius + 0.34 * k)], [10, 0, 0]).back(t, [4, 0, 0], [-10, 0, 0]);
  for (const s of ['L', 'R'] as const) {
    const x = s === 'L' ? 1 : -1;
    m.hand(s, t, rail.on, rail.grips[s], { ...GRIP, hold: 1, elbow: [0.6 * x, -0.8, -0.2] });
    m.foot(s, t, 'hips', [0.11 * x, -0.84, s === 'L' ? -0.2 : -0.08], { toe: [0, -0.8, 0.6], up: [0, 0.6, 0.8] });
  }
  m.look(t, rail.on, [0, rail.top + 0.5, 1.2], 0.8);
}

export interface Passage {
  /** When it is over. */
  end: number;
  /** When the feet leave the water (or meet it). */
  wet?: number;
}

/** Out of the water and over the rail. Ends on the feet, `inside` metres past the middle of the rail. */
export function haulOut(m: HumanoidMove, t0: number, p: HumanoidPuppet, rail: ClimbRail, style: ClimbStyle = {}): Passage & { inside: number } {
  const k = p.scale, { top, radius: r, on } = rail, tempo = style.tempo ?? 1, lead = style.lead ?? 'L', trail = other(lead), s = lead === 'L' ? 1 : -1;
  const breath = style.breath ?? 0.15;
  const at = (t: number): number => t0 + (t > 2 ? t + breath : t) / tempo;
  const inside = r + 0.86 * k;
  hang(m, t0, p, rail);
  // Down for the swing, then up with the arms and one great kick.
  m.body(at(0.32), rail.water, [0, -0.5 * k, -(r + 0.36 * k)], [4, 0, 0]);
  m.body(at(0.62), on, [0, top - 0.48 * k, -(r + 0.2 * k)], [24, 0, 0]);
  m.body(at(0.86), on, [0, top - 0.1 * k, -(r + 0.08 * k)], [54, 0, 0]);
  m.body(at(1.12), on, [-0.02 * s, top + 0.14 * k, -r * 0.7], [82, 0, 0]);
  m.body(at(1.45), on, [-0.05 * s, top + 0.21 * k, 0.1 * k], [84, -8 * s, -10 * s]);
  m.body(at(1.75), on, [-0.02 * s, top + 0.13 * k, r + 0.2 * k], [76, -4 * s, -6 * s]);
  m.body(at(2), on, [0, 0.47 * k, r + 0.46 * k], [68, 0, 0]);
  m.body(at(2.001), on, [0, 0.465 * k, r + 0.47 * k], [68, 0, 0]);
  m.body(at(2.4), on, [0.02 * s, 0.6 * k, r + 0.62 * k], [48, 0, 0]);
  m.body(at(2.85), on, [0, p.hipHeight * 0.93, inside], [12, 0, 0]);

  m.back(at(0.32), [0, 0, 0], [-24, 0, 0]).back(at(0.62), [14, 0, 0], [-14, 0, 0]).back(at(0.86), [16, 0, 0], [-30, 0, 0]);
  m.back(at(1.12), [0, 0, 0], [-34, 0, 0]).back(at(1.45), [-4, 4 * s, 0], [-30, 0, 0]).back(at(2), [2, 0, 0], [-10, 0, 0]);
  m.back(at(2.001), [6, 0, 0], [8, 0, 0]).back(at(2.4), [14, 0, 0], [-20, 0, 0]).back(at(2.85), [6, 0, 0], [-4, 0, 0]);

  // One hand after the other from the line to the inside of the rail, then to the floor.
  const x = 0.19 * k, floor = 0.035, high = top + 0.02;
  const over = { ...FLAT, palm: [0, -1, -0.4] as Vec3, hold: 1 };
  m.rest(at(0.66), `arm${trail}`).hand(trail, at(0.86), on, [-s * x, high, r * 0.5], { ...over, elbow: [-0.9 * s, 0.1, -0.5], lift: 0.05 });
  m.rest(at(0.8), `arm${lead}`).hand(lead, at(1), on, [s * x, high, r * 0.6], { ...over, elbow: [0.9 * s, 0.1, -0.5], lift: 0.05 });
  m.rest(at(1.2), `arm${trail}`).hand(trail, at(1.48), on, [-s * x, floor, r + 0.62 * k], { ...FLAT, hold: 1, elbow: [-0.8 * s, 0, -0.6] });
  m.rest(at(1.42), `arm${lead}`).hand(lead, at(1.7), on, [s * x, floor, r + 0.86 * k], { ...FLAT, hold: 1, elbow: [0.8 * s, 0, -0.6] });
  m.rest(at(2.05), `arm${lead}`).hand(lead, at(2.38), on, [s * 0.14 * k, 0.53 * k, r + 0.9 * k], { ...FLAT, palm: [0, -1, 0], hold: 0.3, elbow: [0.8 * s, 0, -0.6] });
  m.rest(at(2.25), `arm${trail}`);
  for (const [side, sx] of [[lead, s], [trail, -s]] as const) m.hand(side, at(2.85), 'chest', [0.3 * sx, -0.3, 0.2], { fingers: [0.35 * sx, -0.8, 0.5], palm: [-0.8 * sx, -0.5, 0] });

  // Knees drawn up, the kick, legs trailing out of the water; then the leading knee on the rail and both feet over.
  const wet = at(1.05);
  const point = { toe: [0, -1, 0.1] as Vec3, up: [0, 0.1, 1] as Vec3 };
  for (const [side, sx] of [[lead, s], [trail, -s]] as const) {
    m.foot(side, at(0.32), 'hips', [0.14 * sx, side === lead ? -0.58 : -0.66, 0.06], point);
    m.foot(side, at(0.6), 'hips', [0.09 * sx, -0.89, side === lead ? -0.12 : 0.02], point);
    m.foot(side, at(0.86), 'hips', [0.1 * sx, -0.86, side === lead ? 0.12 : -0.1], point);
  }
  m.foot(lead, at(1.08), 'hips', [0.22 * s, -0.62, 0.16], { ...point, knee: [0.9 * s, 0, 0.6] });
  m.foot(lead, at(1.3), on, [s * 0.36 * k, top + 0.02, -r * 0.35], { toe: [0.75 * s, 0, 0.6], knee: [s, 0.25, 0.45], hold: 0.5 });
  m.rest(at(1.42), `leg${lead}`);
  m.foot(lead, at(1.74), on, [s * 0.12 * k, 0.13 * k, r + 0.02 * k], { ...KNEELING, knee: [0.35 * s, 0, 1], hold: 0.5, lift: 0.1 });
  m.foot(trail, at(1.12), 'hips', [-0.11 * s, -0.87, 0.1], point);
  m.foot(trail, at(1.42), 'hips', [-0.13 * s, -0.8, 0.02], point);
  m.foot(trail, at(1.68), on, [-s * 0.15 * k, top + 0.1 * k, -r * 0.4], { toe: [0, 0.1, -1], up: [0, -1, -0.1] });
  m.foot(trail, at(1.98), on, [-s * 0.12 * k, 0.13 * k, r + 0.04 * k], { ...KNEELING, hold: 0.5, lift: 0.06 });
  m.rest(at(2.01), `leg${lead}`, `leg${trail}`);
  m.foot(lead, at(2.32), on, [s * 0.11 * k, 0, inside + 0.04 * k], { hold: 1, lift: 0.05 });
  m.rest(at(2.4), `leg${trail}`);
  m.foot(trail, at(2.8), on, [-s * 0.1 * k, 0, inside - 0.05 * k], { hold: 1, lift: 0.07 });
  m.rest(at(2.85), `leg${lead}`, `leg${trail}`);

  m.look(at(0.6), on, [0, top + 0.5, 1.4], 0.8).look(at(1.6), on, [0, 0.1, r + 1.3], 0.4).look(at(2.85), on, [0, 1.3, 2.4], 0.6);
  return { end: at(2.85), wet, inside };
}
