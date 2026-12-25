/**
 * Getting in and out of boats, over walls and on and off seats (`src/assets/humanoid/climb.ts`): passages of a
 * {@link HumanoidMove} built from the things that are held and stood on, so one description fits a grown man and a child
 * of seven, a rail that heaves and one that doesn't.
 *
 * | passage | what it is |
 * |---|---|
 * | {@link haulOut} | out of the water over a rail: hang, bob, heave, chest over, a leg up, hands and knees, on the feet |
 * | {@link hangOnLine} / {@link moveAlongLine} | waiting on the grab line in the water, and hand over hand along it |
 * | {@link stepOver} | over a rail standing: a hand on it, a foot on it, the other one down inside |
 * | {@link sitDown} / {@link standUp} | onto a seat behind them, and up from it |
 * | {@link stepUp} | up onto a ledge as high as their hip: a hand on a post, a big step; the small ones on hands and knees |
 * | {@link dropIntoWater} | off an edge into water |
 *
 * Each takes a move, the second it starts and the body, writes its keys and returns when it ends. `tempo` 1 is somebody
 * in a hurry who can; 0.8 is old, cold or careful.
 */
import type { HumanoidMove, HumanoidPoint } from './moves';
import type { HumanoidPuppet } from './stance';

/**
 * A rail to get over, in a frame of its own: the origin on the floor inside, under the middle of the rail; +Z leads
 * inside, +Y up, and so +X to the left of whoever comes in.
 */
export interface ClimbRail {
  /** The rail's frame, and one like it whose y 0 is the water's surface there. */
  on: string;
  water: string;
  /** How high the floor inside lies over still water. */
  floor: number;
  /** Top of the rail over the floor, and half its thickness. */
  top: number;
  radius: number;
  /** What hangs outside to hold on to: a grab line. Left and right hand. */
  grips: { L: HumanoidPoint; R: HumanoidPoint };
  /** Holds beside the way in, at standing height: a handrail, a post, the corner of a locker. */
  inside?: { L?: HumanoidPoint; R?: HumanoidPoint };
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
const GRIP = { fingers: [0, 0.85, 0.5] as HumanoidPoint, palm: [0, -0.5, 0.85] as HumanoidPoint };
const FLAT = { fingers: [0, -0.1, 1] as HumanoidPoint, palm: [0, -1, -0.1] as HumanoidPoint };
const KNEELING = { toe: [0, -1, 0.2] as HumanoidPoint, up: [0, 0.2, 1] as HumanoidPoint };

/** What there is to hang on to outside. */
export type ClimbLine = Pick<ClimbRail, 'on' | 'water' | 'floor' | 'top' | 'radius' | 'grips'>;
/** As deep as they like to hang, or as their arms let them. */
const hipsIn = (p: HumanoidPuppet, rail: Pick<ClimbRail, 'floor'>, grip: HumanoidPoint, depth: number, reach: number): number => Math.max(-depth * p.scale, rail.floor + grip[1] - p.armReach * reach - p.shoulderHeight * 0.97);

/**
 * They hang from the grab line in the water, ready to climb: the first keys of {@link haulOut}, and a pose to wait in.
 * `x` is how far along the rail, for somebody waiting beside the way in.
 */
export function hangOnLine(m: HumanoidMove, t: number, p: HumanoidPuppet, rail: ClimbLine, x0 = 0): void {
  const k = p.scale;
  m.body(t, rail.water, [x0, hipsIn(p, rail, rail.grips.L, 0.27, 0.8), -(rail.radius + 0.34 * k)], [10, 0, 0]).back(t, [4, 0, 0], [-10, 0, 0]);
  for (const s of ['L', 'R'] as const) {
    const x = s === 'L' ? 1 : -1;
    m.hand(s, t, rail.on, rail.grips[s], { ...GRIP, hold: 1, elbow: [0.6 * x, -0.8, -0.2] });
    m.foot(s, t, 'hips', [0.11 * x, -0.84, s === 'L' ? -0.2 : -0.08], { toe: [0, -0.8, 0.6], up: [0, 0.6, 0.8] });
  }
  m.look(t, rail.on, [0, rail.top + 0.5, 1.2], 0.8);
}

/**
 * Hand over hand along the grab line from `x0` to `x1`. `grip` is where a hand finds the line when the body hangs at
 * `x`. Reaches no further at a time than their arms allow.
 */
export function moveAlongLine(m: HumanoidMove, t0: number, p: HumanoidPuppet, rail: Omit<ClimbLine, 'grips'>, grip: (side: 'L' | 'R', x: number) => HumanoidPoint, x0: number, x1: number, style: ClimbStyle = {}): ClimbPassage {
  const k = p.scale, n = Math.ceil(Math.abs(x1 - x0) / (0.42 * k)), step = 0.52 / (style.tempo ?? 1), at = (u: number): number => t0 + u * step;
  hangOnLine(m, t0, p, { ...rail, grips: { L: grip('L', x0), R: grip('R', x0) } }, x0);
  // The hand on the side they are going to reaches first, the other one follows.
  const first = x1 > x0 ? 'L' : 'R', second = other(first);
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * (i + 1)) / n;
    m.rest(at(i + 0.05), `arm${first}`).hand(first, at(i + 0.45), rail.on, grip(first, x), { ...GRIP, hold: 1, lift: 0.06 });
    m.rest(at(i + 0.5), `arm${second}`).hand(second, at(i + 0.95), rail.on, grip(second, x), { ...GRIP, hold: 1, lift: 0.06 });
    m.body(at(i + 0.8), rail.water, [x0 + ((x1 - x0) * (i + 0.8)) / n, hipsIn(p, rail, grip(first, x), i % 2 ? 0.25 : 0.29, 0.86), -(rail.radius + 0.36 * k)], [10, 0, 0]);
  }
  m.body(at(n + 0.2), rail.water, [x1, hipsIn(p, rail, grip('L', x1), 0.27, 0.8), -(rail.radius + 0.34 * k)], [10, 0, 0]);
  return { end: at(n + 0.2) };
}

export interface ClimbPassage {
  /** When it is over. */
  end: number;
  /** When the feet leave the water (or meet it). */
  wet?: number;
}

/** Out of the water and over the rail. Ends on the feet, `inside` metres past the middle of the rail. */
export function haulOut(m: HumanoidMove, t0: number, p: HumanoidPuppet, rail: ClimbRail, style: ClimbStyle = {}): ClimbPassage & { inside: number } {
  const k = p.scale, { top, radius: r, on } = rail, tempo = style.tempo ?? 1, lead = style.lead ?? 'L', trail = other(lead), s = lead === 'L' ? 1 : -1;
  const breath = style.breath ?? 0.15;
  const at = (t: number): number => t0 + (t > 2 ? t + breath : t) / tempo;
  const inside = r + 0.86 * k;
  hangOnLine(m, t0, p, rail);
  // Down for the swing, then up with the arms and one great kick.
  m.body(at(0.32), rail.water, [0, hipsIn(p, rail, rail.grips.L, 0.46, 0.94), -(r + 0.27 * k)], [4, 0, 0]);
  m.body(at(0.62), on, [0, top - 0.48 * k, -(r + 0.2 * k)], [24, 0, 0]);
  m.body(at(0.86), on, [0, top - 0.1 * k, -(r + 0.08 * k)], [54, 0, 0]);
  m.body(at(1.12), on, [-0.02 * s, top + 0.14 * k, -r * 0.7], [82, 0, 0]);
  // Head down as far as it takes for their arms to find the floor: a child goes in nearly on its nose.
  const nose = (hips: number, least: number): number => Math.max(least, 90 + Math.asin(Math.min(0.7, Math.max(-1, (hips - 0.035 - p.armReach * 0.9) / p.shoulderHeight))) * (180 / Math.PI));
  const h1 = top + 0.21 * k, h2 = top * Math.max(0.6, k) + 0.12 * k;
  m.body(at(1.45), on, [-0.05 * s, h1, 0.1 * k], [nose(h1, 84), -8 * s, -10 * s]);
  m.body(at(1.75), on, [-0.02 * s, h2, r + 0.2 * k], [nose(h2, 76), -4 * s, -6 * s]);
  m.body(at(2), on, [0, 0.47 * k, r + 0.46 * k], [68, 0, 0]);
  m.body(at(2.001), on, [0, 0.465 * k, r + 0.47 * k], [68, 0, 0]);
  m.body(at(2.4), on, [0.02 * s, 0.6 * k, r + 0.62 * k], [48, 0, 0]);
  m.body(at(2.85), on, [0, p.hipHeight * 0.93, inside], [12, 0, 0]);

  m.back(at(0.32), [0, 0, 0], [-24, 0, 0]).back(at(0.62), [14, 0, 0], [-14, 0, 0]).back(at(0.86), [16, 0, 0], [-30, 0, 0]);
  m.back(at(1.12), [0, 0, 0], [-34, 0, 0]).back(at(1.45), [-4, 4 * s, 0], [-30, 0, 0]).back(at(2), [2, 0, 0], [-10, 0, 0]);
  m.back(at(2.001), [6, 0, 0], [8, 0, 0]).back(at(2.4), [14, 0, 0], [-20, 0, 0]).back(at(2.85), [6, 0, 0], [-4, 0, 0]);

  // One hand after the other from the line to the inside of the rail, then to the floor.
  const x = 0.19 * k, floor = 0.035, high = top + 0.02;
  const over = { ...FLAT, palm: [0, -1, -0.4] as HumanoidPoint, hold: 1 };
  m.rest(at(0.66), `arm${trail}`).hand(trail, at(0.86), on, [-s * x, high, r * 0.5], { ...over, elbow: [-0.9 * s, 0.1, -0.5], lift: 0.05 });
  m.rest(at(0.8), `arm${lead}`).hand(lead, at(1), on, [s * x, high, r * 0.6], { ...over, elbow: [0.9 * s, 0.1, -0.5], lift: 0.05 });
  m.rest(at(1.2), `arm${trail}`).hand(trail, at(1.48), on, [-s * x, floor, r + 0.4 * k], { ...FLAT, hold: 1, elbow: [-0.8 * s, 0, -0.6] });
  m.rest(at(1.42), `arm${lead}`).hand(lead, at(1.7), on, [s * x, floor, r + 0.84 * k], { ...FLAT, hold: 1, elbow: [0.8 * s, 0, -0.6] });
  m.rest(at(1.76), `arm${trail}`).hand(trail, at(1.97), on, [-s * x, floor, r + 0.78 * k], { ...FLAT, hold: 1, elbow: [-0.8 * s, 0, -0.6], lift: 0.05 });
  m.rest(at(2.05), `arm${lead}`).hand(lead, at(2.38), on, [s * 0.14 * k, 0.53 * k, r + 0.9 * k], { ...FLAT, palm: [0, -1, 0], hold: 0.3, elbow: [0.8 * s, 0, -0.6] });
  m.rest(at(2.12), `arm${trail}`);
  for (const [side, sx] of [[lead, s], [trail, -s]] as const) m.hand(side, at(2.85), 'chest', [0.3 * sx, -0.3, 0.2], { fingers: [0.35 * sx, -0.8, 0.5], palm: [-0.8 * sx, -0.5, 0] });

  // Knees drawn up, the kick, legs trailing out of the water; then the leading knee on the rail and both feet over.
  const wet = at(1.05);
  const point = { toe: [0, -1, 0.1] as HumanoidPoint, up: [0, 0.1, 1] as HumanoidPoint };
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

/** Something at the height of a step or more to climb onto or off, in a frame of its own: origin on its edge, +Z onto it. */
export interface ClimbLedge {
  on: string;
  /** A foothold on the way, below the edge. */
  tread?: HumanoidPoint;
  /** Holds for the left and right hand of somebody going up. */
  hoops?: { L: HumanoidPoint; R: HumanoidPoint };
}

/**
 * From standing inside a rail up onto a ledge beyond it: a foot on the rail, a hand on the hoop, the tread, the ledge.
 * `rail` here leads outward: its frame's +Z points at the ledge. Start `r + 0.42` of their size inside the rail's middle.
 * Ends standing straight on the ledge, 0.4 of their size from its edge.
 */
export function stepUp(m: HumanoidMove, t0: number, p: HumanoidPuppet, rail: Pick<ClimbRail, 'on' | 'top' | 'radius' | 'inside'>, ledge: ClimbLedge, style: ClimbStyle = {}): ClimbPassage {
  const k = p.scale, hip = p.hipHeight, { top, radius: r, on } = rail, tempo = style.tempo ?? 1, lead = style.lead ?? 'L', trail = other(lead), s = lead === 'L' ? 1 : -1;
  const at = (t: number): number => t0 + t / tempo;
  const tread = ledge.tread ?? [0, -0.3, -0.1];
  // The hand by the way out holds that until the feet are on the rail.
  const steady: 'L' | 'R' = rail.inside?.L ? 'L' : 'R', free = other(steady), hold = rail.inside?.[steady];
  // To a child the ledge is chest high: it lets go sooner and puts both hands on the planks instead.
  const small = k < 0.8;
  m.body(at(0.42), on, [0.03 * s, hip * 0.92, -(r + 0.24 * k)], [16, 0, 0]);
  m.body(at(0.84), on, [0.03 * s, top + hip * 0.93, -0.04], [11, 0, 0]);
  m.body(at(1.04), on, [0, top + hip * 0.96, 0.06], [12, 0, 0]);
  m.body(at(1.42), ledge.on, [-0.03 * s, tread[1] + hip * 0.92, -0.04], [15, 0, 0]);
  m.body(at(1.58), ledge.on, [0, tread[1] + hip * 0.97, 0.04], [14, 0, 0]);
  m.body(at(1.92), ledge.on, [0.02 * s, hip * 0.93, 0.27 * k], [9, 0, 0]);
  m.body(at(2.35), ledge.on, [0, hip * 0.985, 0.4 * k], [1, 0, 0]);
  m.back(at(0.42), [8, 0, 0], [-4, 0, 0]).back(at(1.04), [8, 0, 0], [4, 0, 0]).back(at(1.58), [10, 0, 0], [-4, 0, 0]).back(at(2.35), [1, 0, 0], [-2, 0, 0]);

  m.rest(at(0.06), `leg${lead}`).foot(lead, at(0.44), on, [0.09 * s * k, top, 0.01], { toe: [0.1 * s, 0, 1], hold: 1, lift: 0.1 });
  m.rest(at(0.54), `leg${trail}`).foot(trail, at(1.04), ledge.on, [tread[0] - 0.09 * s * k, tread[1], tread[2]], { toe: [-0.1 * s, 0, 1], hold: 1, lift: 0.1 });
  m.rest(at(1.14), `leg${lead}`).foot(lead, at(1.56), ledge.on, [0.1 * s * k, 0, 0.26 * k], { toe: [0.1 * s, 0, 1], hold: 1, lift: 0.1 });
  m.rest(at(1.58), `leg${trail}`).foot(trail, at(2.04), ledge.on, [-0.1 * s * k, 0, 0.42 * k], { toe: [-0.12 * s, 0, 1], hold: 1, lift: 0.06 });
  m.rest(at(2.35), `leg${lead}`, `leg${trail}`);

  const grasp = (side: 'L' | 'R'): { fingers: HumanoidPoint; palm: HumanoidPoint; hold: number; elbow: HumanoidPoint } => ({ fingers: [0, 0.45, 0.9], palm: [side === 'L' ? 0.95 : -0.95, 0, 0.3], hold: 1, elbow: [side === 'L' ? 0.7 : -0.7, -0.8, -0.1] });
  const loose = (side: 'L' | 'R', t: number, z = 0.12): void => {
    m.hand(side, t, 'chest', [(side === 'L' ? 1 : -1) * 0.27, -0.38, z], { fingers: [0, -1, 0.25] });
  };
  if (hold) m.hand(steady, at(0.3), on, hold, grasp(steady)).rest(at(small ? 0.42 : 0.6), `arm${steady}`);
  if (small) {
    for (const [side, late] of [[free, 0], [steady, 0.14]] as const) {
      const x = side === 'L' ? 1 : -1;
      m.hand(side, at(0.8 + late), ledge.on, [0.2 * x * k, 0.03, 0.2 * k], { fingers: [0.1 * x, 0, 1], palm: [0, -1, 0], hold: 1, elbow: [0.8 * x, 0.1, -0.6], lift: 0.06 }).rest(at(1.34 + late), `arm${side}`);
    }
  } else if (ledge.hoops) {
    m.hand(free, at(0.5), 'chest', [(free === 'L' ? 1 : -1) * 0.32, -0.24, 0.25], { fingers: [0, -0.6, 0.8] });
    m.hand(free, at(0.92), ledge.on, ledge.hoops[free], grasp(free)).rest(at(1.6), `arm${free}`);
    m.hand(steady, at(1.24), ledge.on, ledge.hoops[steady], grasp(steady)).rest(at(1.52), `arm${steady}`);
  }
  loose('L', at(2.2), 0.04);
  loose('R', at(2.25), 0.1);
  m.look(at(0.3), ledge.on, [0, 0, 0.1], 0.7).look(at(1.3), ledge.on, [0, 0.2, 0.9], 0.5).look(at(2.35), ledge.on, [0, 1.5, 5], 0);
  return { end: at(2.35) };
}

/**
 * From a ledge down over a rail, standing: a hand on the hold inside, a foot on the rail, the other down on the floor.
 * `edge` is a frame at their feet, +Z toward the rail. Ends on the feet, `inside` metres past the middle of the rail.
 */
export function stepOver(m: HumanoidMove, t0: number, p: HumanoidPuppet, rail: ClimbRail, edge: string, style: ClimbStyle = {}): ClimbPassage & { inside: number } {
  const k = p.scale, hip = p.hipHeight, { top, radius: r, on } = rail, tempo = style.tempo ?? 1, lead = style.lead ?? 'L', trail = other(lead), s = lead === 'L' ? 1 : -1;
  const at = (t: number): number => t0 + t / tempo, inside = r + 0.5 * k;
  const steady: 'L' | 'R' = rail.inside?.L ? 'L' : 'R', free = other(steady), sf = free === 'L' ? 1 : -1, hold = rail.inside?.[steady];
  m.body(t0, edge, [0, hip * 0.98, 0], [2, 0, 0]).back(t0, [2, 0, 0]);
  for (const [side, x] of [['L', 1], ['R', -1]] as const) {
    m.foot(side, t0, edge, [0.095 * x * k, 0, 0], { toe: [0.1 * x, 0, 1], hold: 1 });
    m.hand(side, t0, 'chest', [0.27 * x, -0.38, 0.08]);
  }
  m.body(at(0.36), edge, [-0.03 * s, hip * 0.62, 0.12 * k], [30, 0, 0]).body(at(0.7), on, [0, top + hip * 0.76, -r], [22, 0, 0]);
  m.body(at(1.0), on, [0.03 * s, top + hip * 0.66, r * 0.4], [24, 0, 0]).body(at(1.24), on, [-0.03 * s, hip * 0.8, r + 0.16 * k], [20, 4 * s, 0]);
  m.body(at(1.7), on, [0, hip * 0.94, inside], [6, 0, 0]);
  m.back(at(0.34), [16, 0, 0], [6, 0, 0]).back(at(1), [12, 0, 4 * s], [0, 0, 0]).back(at(1.3), [16, 0, -6 * s], [-14, 0, 0]).back(at(1.7), [4, 0, 0], [-2, 0, 0]);
  m.rest(at(0.28), `leg${lead}`).foot(lead, at(0.74), on, [0.09 * s * k, top, 0], { toe: [0.25 * s, 0, 1], hold: 1, lift: 0.05 });
  m.rest(at(0.78), `leg${trail}`).foot(trail, at(1.2), on, [-0.1 * s * k, 0, r + 0.24 * k], { toe: [-0.1 * s, 0, 1], hold: 1, lift: 0.16 });
  m.rest(at(1.24), `leg${lead}`).foot(lead, at(1.62), on, [0.1 * s * k, 0, inside + 0.05 * k], { toe: [0.1 * s, 0, 1], hold: 1, lift: 0.1 });
  m.rest(at(1.7), `leg${lead}`, `leg${trail}`);
  if (hold) m.hand(steady, at(0.86), on, hold, { fingers: [0, 0.3, 1], palm: [steady === 'L' ? 1 : -1, 0, 0.2], hold: 1, elbow: [steady === 'L' ? 0.8 : -0.8, -0.6, 0] }).rest(at(1.42), `arm${steady}`);
  m.hand(free, at(0.4), 'chest', [0.42 * sf, -0.22, 0.2], { fingers: [0.5 * sf, -0.6, 0.6], palm: [0, -1, 0] });
  m.hand(free, at(1.05), 'chest', [0.55 * sf, 0.05, 0.12], { fingers: [0.9 * sf, 0, 0.4], palm: [0, -1, 0] });
  for (const [side, x] of [['L', 1], ['R', -1]] as const) m.hand(side, at(1.7), 'chest', [0.3 * x, -0.32, 0.2], { fingers: [0.3 * x, -0.8, 0.5] });
  m.look(t0, on, [0, top, 0], 0.8).look(at(1), on, [0, 0, r + 0.4], 0.7).look(at(1.7), on, [0, 1.3, 2.4], 0.6);
  return { end: at(1.7), inside };
}

/** A seat in a frame of its own: the origin on the seat under whoever sits there, +Z the way they face. */
export interface ClimbSeat {
  on: string;
  /** The floor under it (negative). */
  floor: number;
  /** The seat's front edge. */
  edge: number;
}

/** Where a foot rests when somebody this size sits there: flat on the floor, or hanging. */
export function seatedFoot(p: HumanoidPuppet, seat: ClimbSeat, side: 'L' | 'R'): HumanoidPoint {
  // Thighs that slope down over the edge reach a little further than a knee's height.
  const k = p.scale, reaches = seat.floor >= -0.54 * k;
  return [(side === 'L' ? 1 : -1) * 0.12 * k, reaches ? seat.floor : -0.37 * k, Math.max(0.38 * k, seat.edge + 0.12 * k)];
}

/** From standing in front of the seat, facing away from it (0.42 of their size ahead of where the hips will be). */
export function sitDown(m: HumanoidMove, t0: number, p: HumanoidPuppet, seat: ClimbSeat, style: ClimbStyle = {}): ClimbPassage {
  const k = p.scale, tempo = style.tempo ?? 1, at = (t: number): number => t0 + t / tempo, hip = p.hipHeight, { on, floor, edge } = seat;
  m.body(at(0.3), on, [0, floor + (0.1 * k - floor) * 0.4 + hip * 0.5, 0.2 * k], [30, 0, 0]);
  m.body(at(0.58), on, [0, 0.085 * k, 0], [16, 0, 0]);
  m.body(at(0.95), on, [0, 0.1 * k, -0.02], [-2, 0, 0]);
  m.back(at(0.3), [16, 0, 0], [-16, 0, 0]).back(at(0.6), [18, 0, 0], [-6, 0, 0]).back(at(0.95), [6, 0, 0], [0, 0, 0]);
  for (const side of ['L', 'R'] as const) {
    const x = side === 'L' ? 1 : -1, foot = seatedFoot(p, seat, side), lands = foot[1] <= floor + 1e-3;
    m.rest(at(lands ? 0.12 : 0.3), `leg${side}`);
    m.foot(side, at(side === 'L' ? 0.62 : 0.7), on, foot, { toe: [0.15 * x, lands ? 0 : -0.25, 1], hold: lands ? 1 : 0, lift: lands ? 0.03 : 0 });
    // Feeling for the edge before the weight goes on it.
    m.hand(side, at(side === 'L' ? 0.36 : 0.42), on, [0.27 * x * k, 0.025, edge - 0.05], { fingers: [0.25 * x, -0.35, 1], palm: [0, -1, -0.35], elbow: [0.6 * x, -0.1, -1], hold: 0.8 });
    m.rest(at(0.95), `arm${side}`);
  }
  m.look(at(0.95), on, [0, 0.7, 4], 0);
  return { end: at(0.95) };
}

/** Up from the seat, from the pose {@link sitDown} ends in. Ends standing where that began. */
export function standUp(m: HumanoidMove, t0: number, p: HumanoidPuppet, seat: ClimbSeat, style: ClimbStyle = {}): ClimbPassage {
  const k = p.scale, tempo = style.tempo ?? 1, at = (t: number): number => t0 + t / tempo, hip = p.hipHeight, { on, floor, edge } = seat;
  m.body(t0, on, [0, 0.1 * k, -0.02], [-2, 0, 0]).back(t0, [6, 0, 0]);
  m.body(at(0.34), on, [0, 0.115 * k, 0.07 * k], [34, 0, 0]).body(at(0.68), on, [0, floor + hip * 0.76, 0.3 * k], [32, 0, 0]).body(at(1.05), on, [0, floor + hip * 0.95, 0.42 * k], [5, 0, 0]);
  m.back(at(0.34), [18, 0, 0], [-18, 0, 0]).back(at(0.7), [14, 0, 0], [-16, 0, 0]).back(at(1.05), [3, 0, 0], [0, 0, 0]);
  for (const side of ['L', 'R'] as const) {
    const x = side === 'L' ? 1 : -1, foot = seatedFoot(p, seat, side);
    m.foot(side, t0, on, foot, { toe: [0.15 * x, 0, 1], hold: foot[1] <= floor + 1e-3 ? 1 : 0 });
    m.foot(side, at(side === 'L' ? 0.24 : 0.32), on, [0.1 * x * k, floor, 0.36 * k], { toe: [0.12 * x, 0, 1], hold: 1, lift: 0.03 }).rest(at(1.05), `leg${side}`);
    m.hand(side, t0, on, [0.27 * x * k, 0.025, edge - 0.05], { fingers: [0.25 * x, -0.35, 1], palm: [0, -1, -0.35], elbow: [0.6 * x, -0.1, -1], hold: 0.8 });
    m.rest(at(0.42), `arm${side}`).hand(side, at(1.02), 'chest', [0.32 * x, -0.32, 0.2], { fingers: [0.3 * x, -0.8, 0.5] });
  }
  m.look(t0, on, [0, 0.4, 2], 0).look(at(1.05), on, [0, 0.4, 2], 0);
  return { end: at(1.05) };
}

/**
 * Off an edge into water, feet first. `edge` is a frame at their feet, +Z out over the water; `water` one with its y 0 on
 * the surface below and the same axes. `drop` is the height between, `over` how far ahead of them it goes down. `careful`
 * sits down on the edge first; `floor` (negative) is what they stand on when the edge is a bulwark to get over. Ends up
 * to the shoulders, `out` metres from where they stood.
 */
export function dropIntoWater(m: HumanoidMove, t0: number, p: HumanoidPuppet, edge: string, water: string, drop: number, style: ClimbStyle & { careful?: boolean; over?: number; floor?: number } = {}): ClimbPassage & { out: number } {
  const k = p.scale, hip = p.hipHeight, tempo = style.tempo ?? 1, careful = style.careful ?? false, over = style.over ?? 0.35, floor = style.floor ?? 0;
  let t = t0;
  const both = (fn: (side: 'L' | 'R', x: number) => void): void => {
    fn('L', 1);
    fn('R', -1);
  };
  m.body(t0, edge, [0, floor + hip * 0.98, 0], [2, 0, 0]).back(t0, [2, 0, 0]);
  both((side, x) => {
    m.foot(side, t0, edge, [0.095 * x * k, floor, 0], { toe: [0.1 * x, 0, 1], hold: 1 });
    m.hand(side, t0, 'chest', [0.27 * x, -0.38, 0.08]);
  });
  let y0: number, z0: number;
  if (careful) {
    // Down on the boards with a hand behind, legs over the edge, a look, and off.
    const at = (s: number): number => t0 + s / tempo;
    m.body(at(0.5), edge, [0, Math.max(floor + hip * 0.75, hip * 0.55 + floor * 0.3), over * 0.4], [26, 0, 0]).body(at(0.9), edge, [0, 0.1 * k, over - 0.16 * k], [6, 0, 0]).body(at(1.45), edge, [0, 0.1 * k, over - 0.06 * k], [12, 0, 0]);
    m.back(at(0.5), [20, 0, 0], [-6, 0, 0]).back(at(0.9), [14, 0, 0], [8, 0, 0]).back(at(1.45), [16, 0, 0], [10, 0, 0]);
    both((side, x) => {
      m.rest(at(side === 'L' ? 0.3 : 0.55), `leg${side}`).foot(side, at(side === 'L' ? 0.82 : 1.08), edge, [0.11 * x * k, -0.36 * k, over + 0.3 * k], { toe: [0, -0.4, 1], lift: 0.4 * k - floor * 0.5 }).rest(at(1.45), `leg${side}`);
      m.hand(side, at(side === 'L' ? 0.84 : 0.92), edge, [0.25 * x * k, 0.03, over - 0.1 * k], { fingers: [0.4 * x, -0.1, 1], palm: [0, -1, 0], hold: 0.9, elbow: [0.6 * x, 0, -1] }).rest(at(1.42), `arm${side}`);
    });
    t = at(1.5);
    y0 = 0.14 * k;
    z0 = over + 0.06 * k;
    m.body(t, edge, [0, y0, z0], [6, 0, 0]);
  } else {
    m.body(t0 + 0.3 / tempo, edge, [0, hip * 0.72, over * 0.6], [26, 0, 0]).back(t0 + 0.3 / tempo, [16, 0, 0], [0, 0, 0]);
    both((side, x) => m.hand(side, t0 + 0.3 / tempo, 'chest', [0.32 * x, -0.34, -0.22], { fingers: [0, -0.8, -0.6] }));
    m.foot('L', t0 + 0.16 / tempo, edge, [0.095 * k, 0, 0], { hold: 1 }).foot('L', t0 + 0.5 / tempo, edge, [0.12 * k, 0.05, over + 0.34 * k], { toe: [0, -0.2, 1], lift: 0.12 });
    t = t0 + 0.5 / tempo;
    y0 = hip * 0.9;
    z0 = over + 0.1 * k;
    m.body(t, edge, [0, y0, z0], [10, 0, 0]).rest(t, 'legR');
  }
  // Falling: the hips on a parabola from here to the surface.
  const height = y0 + drop + 0.1 * k, fall = Math.sqrt((2 * height) / 9.81), reach = 1.3 * fall;
  for (let i = 1; i <= 4; i++) {
    const u = i / 4;
    m.body(t + fall * u, water, [0, drop + y0 - height * u * u, z0 + reach * u], [10 - 6 * u, 0, 0]);
  }
  m.back(t + fall * 0.5, [2, 0, 0], [10, 0, 0]);
  both((side, x) => {
    m.foot(side, t + fall * 0.55, 'hips', [0.12 * x, -0.72, side === 'L' ? 0.22 : 0.06], { toe: [0, -0.5, 1] }).foot(side, t + fall, 'hips', [0.09 * x, -0.88, 0.02], { toe: [0, -0.8, 0.6] });
    m.hand(side, t + fall * 0.5, 'chest', [0.62 * x, 0.2, 0.06], { fingers: [0.95 * x, 0.2, 0], palm: [0, -1, 0], elbow: [0, -0.6, -0.8] });
    m.hand(side, t + fall + 0.12, 'chest', [0.4 * x, 0.5, 0.12], { fingers: [0.5 * x, 0.9, 0], palm: [-x, 0, 0], elbow: [x, 0, -0.3] });
    m.hand(side, t + fall + 0.75, 'chest', [0.45 * x, 0, 0.3], { fingers: [0.6 * x, 0, 0.8], palm: [0, -1, 0], elbow: [0.6 * x, -0.8, -0.2] });
    m.foot(side, t + fall + 0.75, 'hips', [0.16 * x, -0.66, 0.06], { toe: [0, -0.6, 0.8] });
  });
  const out = z0 + reach + 0.25 * k, wet = t + fall;
  m.body(wet + 0.24, water, [0, -0.86 * k, out - 0.08], [2, 0, 0]).body(wet + 0.8, water, [0, -0.36 * k, out], [12, 0, 0]);
  m.back(wet + 0.24, [2, 0, 0], [0, 0, 0]).back(wet + 0.8, [4, 0, 0], [-14, 0, 0]);
  return { end: wet + 0.8, wet, out };
}
