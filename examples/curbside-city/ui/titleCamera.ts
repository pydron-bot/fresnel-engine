/**
 * The camera behind the title: slow shots of the real town round where the player starts, one after another through
 * black. It is planned from the streets themselves, so every map has its own, and it stays near the start because
 * that is where the traffic and the people are.
 *
 * Pure but for the camera it moves: the plan can be tested without a page.
 */
import type { PerspectiveCamera } from 'three/webgpu';

export interface TitleStreet {
  nodes: readonly { x: number; z: number }[];
  edges: readonly { from: number; to: number }[];
}

export interface TitleShot {
  /** Eye at the start and the end, m; `y` is above the ground. */
  from: [x: number, y: number, z: number];
  to: [x: number, y: number, z: number];
  /** What it looks at, start and end. */
  lookFrom: [x: number, y: number, z: number];
  lookTo: [x: number, y: number, z: number];
  fov: number;
  /** For the caption: a point in the district being shown. */
  at: { x: number; z: number };
}

export const SHOT_SECONDS = 13;
/** Fade out at the end of a shot, and in at the start of the next, s. */
export const SHOT_FADE = 0.7;
/** How far from the start a shot may be, m: traffic keeps within some 130 m of the player and people within 80, so past this the streets are empty. */
export const SHOT_REACH = 120;
/** From this far out a shot looks back towards the start, where the people are, m. */
const LOOK_BACK = 35;

const ease = (t: number): number => t * t * (3 - 2 * t);

interface Stretch {
  x: number;
  z: number;
  /** Unit vector along the road. */
  dx: number;
  dz: number;
  length: number;
}

/** Straight stretches of road near the start: the long ones and the close ones first. */
function stretches(streets: TitleStreet, x: number, z: number): Stretch[] {
  const out: Stretch[] = [];
  for (const e of streets.edges) {
    if (e.from > e.to) continue;
    const a = streets.nodes[e.from];
    const b = streets.nodes[e.to];
    if (!a || !b) continue;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    if (length < 24 || Math.hypot(mx - x, mz - z) > SHOT_REACH) continue;
    out.push({ x: mx, z: mz, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length, length });
  }
  const worth = (r: Stretch): number => Math.min(r.length, 100) - Math.hypot(r.x - x, r.z - z);
  return out.sort((p, q) => worth(q) - worth(p));
}

/** Up to `count` shots on different streets, each of another kind: along the road low, across it, and rising. */
export function planTitleShots(streets: TitleStreet, start: { x: number; z: number }, count = 5): TitleShot[] {
  const roads = stretches(streets, start.x, start.z);
  const chosen: Stretch[] = [];
  for (const apart of [90, 45, 0]) {
    for (const r of roads) {
      if (chosen.length >= count) break;
      if (chosen.every((c) => Math.hypot(c.x - r.x, c.z - r.z) > apart)) chosen.push(r);
    }
  }
  return chosen.map((r, i) => {
    const run = Math.min(r.length * 0.45, 34);
    // Down the middle of the road: out from the start when it is close by, else back towards it.
    const outward = r.dx * (r.x - start.x) + r.dz * (r.z - start.z) < 0 ? -1 : 1;
    const way = Math.hypot(r.x - start.x, r.z - start.z) > LOOK_BACK ? -outward : outward;
    const dx = r.dx * way;
    const dz = r.dz * way;
    const along = (s: number, side: number, y: number): [number, number, number] => [r.x + dx * s - dz * side, y, r.z + dz * s + dx * side];
    if (i % 3 === 1) {
      // From above the far lane, sliding sideways along the street with the shopfronts passing.
      return { from: along(-run * 0.5, 2.4, 3.2), to: along(run * 0.5, 2.4, 3.2), lookFrom: along(-run * 0.5 + 9, -9, 2.6), lookTo: along(run * 0.5 + 9, -9, 2.6), fov: 44, at: r };
    }
    if (i % 3 === 2) {
      // Up from bumper height to the lamps.
      return { from: along(-run * 0.4, 1, 1.4), to: along(-run * 0.1, 1, 9), lookFrom: along(run, 0, 2.4), lookTo: along(run * 1.6, 0, 3), fov: 48, at: r };
    }
    return { from: along(-run * 0.55, -1.6, 1.5), to: along(run * 0.45, -1.6, 2.3), lookFrom: along(run * 0.9, -0.4, 2.6), lookTo: along(run * 1.9, -0.4, 3.4), fov: 40, at: r };
  });
}

export class TitleCamera {
  private index = 0;
  private t = 0;
  private started = false;

  constructor(
    private readonly shots: readonly TitleShot[],
    private readonly ground: (x: number, z: number) => number,
    private readonly hooks: {
      /** 0 clear, 1 black. */
      fade(alpha: number): void;
      /** A new shot begins. */
      shot(shot: TitleShot): void;
      /** Hold still: the first shot, without moving or cutting. */
      still(): boolean;
    },
  ) {}

  /** From the top, the next time it is shown. */
  reset(): void {
    this.started = false;
  }

  /** The shot on now. */
  get current(): TitleShot | undefined {
    return this.shots[this.index];
  }

  /** Move `camera` on by `dt` s. False with no shot to take (a map without streets): leave the camera be. */
  update(camera: PerspectiveCamera, dt: number): boolean {
    if (this.shots.length === 0) return false;
    if (!this.started) {
      this.started = true;
      this.index = 0;
      this.t = 0;
      this.hooks.shot(this.shots[0]);
    }
    const still = this.hooks.still();
    if (!still) this.t += Math.min(dt, 0.1);
    if (this.t >= SHOT_SECONDS) {
      this.t = 0;
      this.index = (this.index + 1) % this.shots.length;
      this.hooks.shot(this.shots[this.index]);
    }
    const s = this.shots[this.index];
    const k = still ? 0.35 : ease(this.t / SHOT_SECONDS) * 0.7 + (this.t / SHOT_SECONDS) * 0.3;
    const mix = (a: readonly number[], b: readonly number[], i: number): number => a[i] + (b[i] - a[i]) * k;
    const x = mix(s.from, s.to, 0);
    const z = mix(s.from, s.to, 2);
    const lx = mix(s.lookFrom, s.lookTo, 0);
    const lz = mix(s.lookFrom, s.lookTo, 2);
    camera.up.set(0, 1, 0);
    camera.position.set(x, this.ground(x, z) + mix(s.from, s.to, 1), z);
    camera.lookAt(lx, this.ground(lx, lz) + mix(s.lookFrom, s.lookTo, 1), lz);
    if (camera.fov !== s.fov) {
      camera.fov = s.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    this.hooks.fade(still ? 0 : Math.max(0, 1 - this.t / SHOT_FADE, 1 - (SHOT_SECONDS - this.t) / SHOT_FADE));
    return true;
  }
}
