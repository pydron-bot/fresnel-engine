/**
 * What a face does by itself (`src/assets/humanoid/faceMotion.ts`): it blinks, its eyes go to things before the head
 * does, its mouth opens with the loudness of its speech, and it has a mood. Numbers only: `update` works out how much of
 * each shape of `face.ts` there is now. Its chances come from its own seed, never from the game's, so a game's
 * fingerprints are the same with and without faces.
 */
import type { Matrix4, Vector3Like } from 'three';
import { FACE_AT, FACE_MOVES, FACE_SHAPES, type FaceShape } from './face';

export type FaceMood = 'calm' | 'happy' | 'angry' | 'afraid' | 'hurt';
export const FACE_MOODS: readonly FaceMood[] = ['calm', 'happy', 'angry', 'afraid', 'hurt'];

/** How much of each shape a mood is, how often it blinks (against calm), how far its lids hang, and how hard it presses them shut now and then. */
const MOODS: Readonly<Record<FaceMood, { readonly shapes: Partial<Record<FaceShape, number>>; readonly blinks: number; readonly lids: number; readonly press?: number }>> = {
  calm: { shapes: { smile: 0.36, browUp: 0.2, wide: 0.2 }, blinks: 1, lids: 0 },
  happy: { shapes: { smile: 1, squint: 0.5, browUp: 0.25, stretch: 0.3 }, blinks: 1.1, lids: 0 },
  angry: { shapes: { browDown: 1, squint: 0.4, frown: 0.6 }, blinks: 0.6, lids: 0 },
  afraid: { shapes: { wide: 1, browUp: 0.55, browSad: 0.8, stretch: 0.42, open: 0.2 }, blinks: 1.5, lids: 0 },
  hurt: { shapes: { squint: 1, browDown: 1.2, browSad: 0.42, stretch: 1, frown: 0.25 }, blinks: 0.5, lids: 0.3, press: 1 },
};

const INDEX = Object.fromEntries(FACE_SHAPES.map((s, i) => [s, i])) as Record<FaceShape, number>;
/** Seconds: the lids fall, stay, rise. */
const FALL = 0.07, SHUT = 0.035, RISE = 0.15, BLINK = FALL + SHUT + RISE;
/** The most the eyes turn, radians: aside, up, down. Past it the head has to. */
const ASIDE = 0.56, UP = 0.36, DOWN = 0.44;
/** The head follows the eyes after this long, s. */
const HEAD_AFTER = 0.13;
/** A new target this near the last one is the same thing, told anew, m. */
const SAME = 0.3;

/** Where the numbers go: a `LivelyFace`. */
export interface FaceTarget {
  readonly shapes: Float32Array;
  lookX: number;
  lookY: number;
  /** How far each eye turns in, radians: on something close. */
  cross: number;
  /** How far the lids hang at rest, 0 to 1 (0 if left out). */
  readonly lids?: number;
}

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const toward = (dt: number, time: number): number => 1 - Math.exp(-dt / time);

export class FaceMotion {
  mood: FaceMood = 'calm';
  /** 0 to 1: how strongly the mood shows. */
  strength = 1;
  /** Loudness of the owner's speech now, 0 to 1. Set it every frame, 0 when silent. */
  loudness = 0;
  /**
   * What the head should turn to: the same as {@link look}, a moment later. `character.look(face.forHead)` every
   * frame makes the eyes go first.
   */
  forHead: Vector3Like | null = null;

  private target: Vector3Like | null = null;
  /** Where the target was last seen. */
  private readonly seen = { x: 0, y: 0, z: 0 };
  private since = 0;
  private state: number;
  private readonly now = new Float32Array(FACE_MOVES);
  private blinkIn: number;
  private blinkAt = BLINK;
  private lids = 0;
  private press = 0;
  private eyeX = 0;
  private eyeY = 0;
  private aimX = 0;
  private aimY = 0;
  private wanderX = 0;
  private wanderY = 0;
  private wanderIn = 0;
  private cross = 0;
  private mouth = 0;
  private lipRound = 0;
  private lipWide = 0;
  private wantRound = 0;
  private wantWide = 0;
  private rising = false;
  private clock: number;

  constructor(seed = 1) {
    this.state = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
    this.blinkIn = 0.4 + 3.6 * this.chance();
    this.clock = this.chance() * 100;
  }

  /** 0 to 1, from the face's own seed. */
  private chance(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), this.state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Look at something, in the world; it may move, or be a new vector every frame. Null: about, straight ahead. */
  look(target: Vector3Like | null): void {
    if (target === this.target) return;
    const at = this.seen, same = target !== null && this.target !== null && Math.hypot(target.x - at.x, target.y - at.y, target.z - at.z) < SAME;
    this.target = target;
    this.see();
    // The head's wait is not begun again while it lasts, or something quick would never have the head turn.
    if (same || this.since < HEAD_AFTER) return;
    this.since = 0;
    this.wanderIn = 0;
  }

  private see(): void {
    if (!this.target) return;
    this.seen.x = this.target.x;
    this.seen.y = this.target.y;
    this.seen.z = this.target.z;
  }

  /** Time goes on while nobody sees the face: only {@link forHead} does. */
  wait(dt: number): void {
    this.since += dt;
    this.see();
    if (this.since >= HEAD_AFTER) this.forHead = this.target;
  }

  /** Calm, silent and looking at nothing, for somebody new. */
  reset(): void {
    this.mood = 'calm';
    this.strength = 1;
    this.loudness = this.mouth = this.lids = this.press = this.lipRound = this.lipWide = 0;
    this.target = this.forHead = null;
    this.since = this.wanderIn = 0;
    this.blinkAt = BLINK;
    this.now.fill(0);
  }

  blink(): void {
    if (this.blinkAt >= BLINK) this.blinkAt = 0;
  }

  /** `head`: where the face is (`LivelyFace.matrix`); without it the eyes only wander. */
  update(dt: number, out: FaceTarget, head?: Matrix4): void {
    this.clock += dt;
    this.wait(dt);
    const mood = MOODS[this.mood], strength = clamp(this.strength, 0, 1);
    this.gaze(dt, head);

    // ---- Lids.
    this.blinkIn -= dt * (1 + (mood.blinks - 1) * strength);
    if (this.blinkIn <= 0) {
      this.blink();
      // Mostly every few seconds, now and then two in a row.
      this.blinkIn = this.chance() < 0.13 ? 0.34 : 1.6 + 4.6 * this.chance() ** 1.4;
    }
    let shut = 0;
    if (this.blinkAt < BLINK) {
      const t = (this.blinkAt += dt);
      const f = t < FALL ? t / FALL : t < FALL + SHUT ? 1 : Math.max(0, 1 - (t - FALL - SHUT) / RISE);
      shut = f * f * (3 - 2 * f);
    }

    // ---- Mood, never quite still.
    const k = toward(dt, 0.16), n = this.now;
    for (let i = 0; i < FACE_MOVES; i++) n[i] += ((mood.shapes[FACE_SHAPES[i]] ?? 0) * strength - n[i]) * k;
    this.lids += (mood.lids * strength - this.lids) * k;
    this.press += ((mood.press ?? 0) * strength * clamp(Math.sin(this.clock * 1.9) * 2.6 - 1.2, 0, 1) - this.press) * toward(dt, 0.09);
    const drift = 0.5 + 0.5 * Math.sin(this.clock * 0.7) * Math.sin(this.clock * 0.43 + 1);

    // ---- Speech: the jaw goes with the loudness, the lips take a new shape with every swell.
    const loud = clamp(this.loudness, 0, 1), was = this.mouth;
    this.mouth += (loud - was) * toward(dt, loud > was ? 0.028 : 0.07);
    const up = loud > was + 0.04;
    if (up && !this.rising) {
      const c = this.chance();
      this.wantRound = c < 0.42 ? 0.25 + this.chance() * 0.55 : 0;
      this.wantWide = c >= 0.42 ? 0.1 + this.chance() * 0.4 : 0;
    }
    this.rising = up;
    const talk = Math.min(1, this.mouth * 4), l = toward(dt, 0.05);
    this.lipRound += (this.wantRound * talk - this.lipRound) * l;
    this.lipWide += (this.wantWide * talk - this.lipWide) * l;

    const s = out.shapes;
    for (let i = 0; i < FACE_MOVES; i++) s[i] = n[i];
    const open = 0.8 * Math.sqrt(this.mouth) * this.mouth ** 0.25;
    s[INDEX.open] = Math.min(1, n[INDEX.open] * (1 - 0.5 * talk) + open);
    s[INDEX.round] = this.lipRound;
    s[INDEX.stretch] = Math.min(1, n[INDEX.stretch] * (1 - 0.4 * talk) + this.lipWide * 0.6);
    s[INDEX.smile] *= 1 - 0.3 * talk - 0.4 * this.lipRound;
    s[INDEX.browUp] = Math.min(1.2, s[INDEX.browUp] + 0.32 * this.mouth + 0.08 * drift);
    // The upper lid goes with the eye: down with it, and up a little.
    const down = clamp(-this.eyeY / DOWN, 0, 1), lift = clamp(this.eyeY / UP, 0, 1);
    s[INDEX.wide] = Math.min(1.2, s[INDEX.wide] + 0.5 * lift);
    const hang = 1 - (1 - (out.lids ?? 0)) * (1 - this.lids) * (1 - this.press) * (1 - 0.42 * down), lid = hang + (1 - hang) * shut;
    s[INDEX.blinkL] = s[INDEX.blinkR] = lid;
    // Lids that meet have nothing left to squint or widen.
    s[INDEX.squint] *= 1 - lid;
    s[INDEX.wide] *= 1 - lid;
    out.lookX = this.eyeX;
    out.lookY = this.eyeY;
    out.cross = this.cross;
  }

  private gaze(dt: number, head?: Matrix4): void {
    this.wanderIn -= dt;
    let x = 0, y = 0, cross = 0, held = false;
    if (this.target && head) {
      // Into the head's frame: its axes may be scaled.
      const m = head.elements, dx = this.target.x - m[12], dy = this.target.y - m[13], dz = this.target.z - m[14];
      const lx = (dx * m[0] + dy * m[1] + dz * m[2]) / Math.hypot(m[0], m[1], m[2]), ly = (dx * m[4] + dy * m[5] + dz * m[6]) / Math.hypot(m[4], m[5], m[6]) - FACE_AT.eye.y / 1000;
      const lz = (dx * m[8] + dy * m[9] + dz * m[10]) / Math.hypot(m[8], m[9], m[10]) - 0.075, flat = Math.hypot(lx, lz);
      x = Math.atan2(lx, lz);
      y = Math.atan2(ly, flat);
      // Behind the back there is nothing to see until the head has turned: aside as far as they go.
      held = Math.abs(x) < 2.6;
      if (held) cross = clamp(Math.atan2(FACE_AT.eye.x / 1000, flat), 0, 0.22);
      else x = y = 0;
    }
    if (this.wanderIn <= 0) {
      // At somebody: from one of their eyes to the other. Otherwise: about.
      const wide = held ? 0.022 : 0.17;
      this.wanderX = (this.chance() * 2 - 1) * wide;
      this.wanderY = (this.chance() * 2 - 1) * wide * 0.45;
      this.wanderIn = (held ? 0.5 : 0.35) + 2.2 * this.chance() ** 2;
    }
    x = clamp(x + this.wanderX, -ASIDE, ASIDE);
    y = clamp(y + this.wanderY, -DOWN, UP);
    // Lids often fall on a long way over.
    if (Math.hypot(x - this.aimX, y - this.aimY) > 0.4 && this.chance() < 0.6) this.blink();
    this.aimX = x;
    this.aimY = y;
    const k = toward(dt, 0.02);
    this.eyeX += (x - this.eyeX) * k;
    this.eyeY += (y - this.eyeY) * k;
    this.cross += (cross - this.cross) * toward(dt, 0.08);
  }
}
