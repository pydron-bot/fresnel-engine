/** What waves on the quay, without its pictures, so that a test plays the same thing. */
import { Euler, Quaternion, Vector3 } from 'three';
import { ClothSim, RopeSim, type ClothFrame } from 'fresnel-engine/experimental';
import { QUAY } from '../ropes/places';

export const MASTS = [-9.5, -13, -16.5], MAST_Z = -3.2, MAST_TOP = QUAY + 8;
/** The washing lines: x of the posts, z of each line, height of the hooks. */
export const LINE = { x: [-6.4, 0.2], z: [-5.4, -9.6], top: QUAY + 2.35 } as const;
export const BANNERS = [-13, -4.5, 4.5, 13], BANNER_Z = -4.2;
export const AWNING = { x: [5.6, 9.4], wide: 3.5, wall: -12.45, top: QUAY + 2.95, bar: QUAY + 2.2, out: 2.1 } as const;
/** In the truck's own frame, on the ground under its middle, its nose to +X. */
export const CARGO = { at: [-1.35, 1.6, 0], size: [3.1, 1.2, 1.8] } as const, CAB = { at: [1.45, 1.35, 0], size: [1.5, 1.9, 2] } as const;
const LANE = -7.4, ENDS = 40;
/** In the boat's. */
export const RIG = { head: [0.48, 4.95, 0], bow: [3.8, 1.35, 0], clew: [0.95, 1.75, 0.35], tack: [0.34, 2.75, 0], end: [-3.1, 2.9, 0.3] } as const;

const line = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Along a way with corners, 0 to 1. */
function along(way: readonly (readonly [number, number])[], t: number): [number, number] {
  const long = way.slice(1).map((p, i) => Math.hypot(p[0] - way[i][0], p[1] - way[i][1]));
  let left = t * long.reduce((a, b) => a + b, 0), i = 0;
  while (i < long.length - 1 && left > long[i]) left -= long[i++];
  const s = left / long[i];
  return [way[i][0] + (way[i + 1][0] - way[i][0]) * s, way[i][1] + (way[i + 1][1] - way[i][1]) * s];
}

export class Waving {
  readonly cloths: ClothSim;
  readonly lines = new RopeSim({ capacity: 8 });
  readonly boat = { position: new Vector3(7, 0, 3), quaternion: new Quaternion() };
  readonly truck = { position: new Vector3(-ENDS, QUAY, LANE), quaternion: new Quaternion() };
  readonly flags: number[] = [];
  readonly washing: number[] = [];
  readonly awnings: number[] = [];
  readonly sails: number[] = [];
  readonly banners: number[] = [];
  readonly tarp: number;
  /** m/s, and where it goes to, from +X. */
  wind = 7;
  driving = true;
  private speed = 9;
  private time = 0;
  private readonly turn = new Euler();

  /** `rich`: twenty cloths of 24 x 16; otherwise six of 12 x 8. */
  constructor(readonly rich = true) {
    const c = (this.cloths = new ClothSim({ capacity: rich ? 20 : 6, columns: rich ? 24 : 12, rows: rich ? 16 : 8, ground: (_x, z) => (z < 0 ? QUAY : -3), wind: (_x, y, _z, out) => this.air(y, out) })), { boat, truck } = this;
    this.sway(0);
    for (const x of MASTS.slice(0, rich ? 3 : 1)) {
      const [w, h] = [3, 1.9], top = MAST_TOP - 0.25;
      c.addBody({ kind: 'post', from: [x, QUAY, MAST_Z], to: [x, MAST_TOP, MAST_Z], radius: 0.05 });
      this.flags.push(c.add({ kind: 'flag', size: [w, h], pins: 'left', place: (u, v) => [x + 0.09 + u * w, top - v * h, MAST_Z] }));
    }
    // Washing hangs from pegs on a line that sags.
    const [x0, x1] = LINE.x, sheets: readonly (readonly [number, number, number])[] = rich ? [[0.05, 1.75, 1.6], [0.35, 1.1, 1.05], [0.545, 0.95, 1.2], [0.72, 1.6, 1.5]] : [[0.1, 1.9, 1.6], [0.56, 1.7, 1.35]];
    LINE.z.slice(0, rich ? 2 : 1).forEach((z, row) => {
      for (const x of LINE.x) c.addBody({ kind: 'post', from: [x, QUAY, z], to: [x, LINE.top + 0.1, z], radius: 0.05 });
      const rope = this.lines.add({ kind: 'mooring', radius: 0.008, weight: 0.4, from: { x: x0, y: LINE.top, z }, to: { x: x1, y: LINE.top, z }, length: (x1 - x0) * 1.008 }), p = { x: 0, y: 0, z: 0 };
      this.lines.settle(6);
      sheets.forEach(([at, w, h], i) => {
        const from = row ? 1 - at - w / (x1 - x0) : at;
        this.washing.push(c.add({ kind: 'washing', size: [w, h * (row ? 0.9 : 1)], pins: (u, v) => v === 0 && [0, 0.33, 0.67, 1].some((k) => Math.abs(u - k) <= 0.5 / (c.columns - 1) + 1e-9), place: (u, v) => { this.lines.at(rope, from + (u * w * 0.985) / (x1 - x0), p); return [p.x, p.y - v * h, z + 0.02 * Math.sin(u * 9 + i)]; } }));
      });
    });
    // An awning slopes from the wall over a bar; its hem hangs free.
    for (const x of AWNING.x.slice(0, rich ? 2 : 1)) {
      const w = rich ? AWNING.wide : 5, way = [[AWNING.wall, AWNING.top], [AWNING.wall + AWNING.out, AWNING.bar], [AWNING.wall + AWNING.out + 0.03, AWNING.bar - 0.36]] as const, slope = Math.hypot(AWNING.out, AWNING.top - AWNING.bar), whole = slope + 0.36, bar = Math.round((slope / whole) * (c.rows - 1)) / (c.rows - 1);
      this.awnings.push(c.add({
        kind: 'awning', size: [w * 1.005, whole * 1.01], pins: (_u, v) => v === 0 || Math.abs(v - bar) < 1e-6,
        place: (u, v) => { const [z, y] = v <= bar ? along([way[0], way[1]], v / bar) : along([way[1], way[2]], (v - bar) / (1 - bar)); return [x + u * w, y, z]; },
      }));
    }
    // Sails: held along one edge and at the far corner, cut a little fuller than the way between.
    const sail = (head: readonly number[], tack: readonly number[], clew: readonly number[]): number => {
      const luff = Math.hypot(...line(head, tack, 1).map((v, i) => v - head[i])), foot = Math.hypot(...clew.map((v, i) => v - tack[i])), reach = Math.hypot(...clew.map((v, i) => v - head[i])), up = (luff ** 2 + reach ** 2 - foot ** 2) / (2 * luff), wide = Math.sqrt(reach ** 2 - up ** 2);
      return c.add({ kind: 'sail', on: boat, size: [1, 1], cut: (u, v) => [u * v * wide * 1.09, v * (luff + (up - luff) * u)], pins: (u, v) => u === 0 || v === 0 || (u === 1 && v === 1), place: (u, v) => line(line(head, tack, v), line(head, clew, v), u) });
    };
    this.sails.push(sail(RIG.head, RIG.bow, RIG.clew));
    if (rich) {
      this.sails.push(sail(RIG.head, RIG.tack, RIG.end));
      c.addBody({ kind: 'post', on: boat, from: [0.4, 0.7, 0], to: [0.4, 5.1, 0], radius: 0.05 });
      for (const x of BANNERS) {
        c.addBody({ kind: 'post', from: [x, QUAY, BANNER_Z], to: [x, QUAY + 3.5, BANNER_Z], radius: 0.07 });
        this.banners.push(c.add({ kind: 'flag', weight: 0.2, size: [1.45, 0.62], pins: (u, v) => u === 0 || (u > 0.99 && v < 0.01) || (u > 0.99 && v > 0.99), place: (u, v) => [x + 0.13 + v * 0.62, QUAY + 3.3 - u * 1.43, BANNER_Z] }));
      }
    }
    // A tarpaulin over what the truck carries, drawn tight and hooked to the rails: with a hundredth more cloth the wind of
    // the drive pushes its middle back by a foot.
    const [cx, cy] = CARGO.at, [long, high, wide] = CARGO.size, rail = 1.02, top = cy + high / 2 + 0.03, side = wide / 2 + 0.05, over = [[-side - 0.04, rail], [-side, top], [side, top], [side + 0.04, rail]] as const, whole = 2 * Math.hypot(top - rail, 0.04) + 2 * side;
    c.addBody({ kind: 'box', on: truck, at: CARGO.at, size: CARGO.size });
    c.addBody({ kind: 'box', on: truck, at: CAB.at, size: CAB.size });
    this.tarp = c.add({
      kind: 'tarp', on: truck, size: [long + 0.3, whole * 1.003], place: (u, v) => { const [z, y] = along(over, v); return [cx + (u - 0.5) * (long + 0.3), y, z]; },
      pins: (u, v) => (v === 0 || v === 1) && [1, 4, 7, 10].some((k) => Math.abs(u - k / 11) <= 0.5 / (c.columns - 1) - 1e-9 || Math.abs(u - k / 11) < 1e-9),
    });
  }

  /** Near the ground there is less wind than at the top of a mast. */
  private air(y: number, out: { x: number; y: number; z: number }): void {
    const w = this.wind * Math.min(1, 0.45 + 0.075 * Math.max(0, y - QUAY));
    out.x = w * 0.91;
    out.y = 0;
    out.z = -w * 0.41;
  }

  /** The truck comes by at once. */
  pass(): void {
    this.truck.position.x = -ENDS * 0.75;
    this.driving = true;
  }

  private sway(dt: number): void {
    this.time += dt;
    const t = this.time, s = Math.min(1, this.wind / 14) * 0.9 + 0.08;
    this.boat.position.set(7 + 0.14 * s * Math.sin(t * 0.43), 0.02 + 0.12 * s * Math.sin(t * 1.27), 3 + 0.16 * s * Math.sin(t * 0.61 + 1));
    this.boat.quaternion.setFromEuler(this.turn.set(-0.05 - 0.06 * s * Math.sin(t * 1.53 + 0.4), 0.12, 0.03 * s * Math.sin(t * 1.1)));
  }

  update(dt: number): void {
    this.sway(dt);
    this.speed += ((this.driving ? 9 : 0) - this.speed) * Math.min(1, dt * 1.5);
    const p = this.truck.position;
    p.x += this.speed * dt;
    if (p.x > ENDS) p.x -= 2 * ENDS;
    p.y = QUAY + 0.012 * Math.sin(p.x * 2.1) * Math.min(1, this.speed);
    this.truck.quaternion.setFromEuler(this.turn.set(0.008 * Math.sin(p.x * 1.3), 0, 0.006 * Math.sin(p.x * 1.9)));
    this.cloths.update(dt);
  }
}
export type { ClothFrame };
