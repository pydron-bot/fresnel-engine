/**
 * Sounds in a place. `SoundSpace` puts each sound at the side, distance and height it comes from, dulls it behind
 * walls, bends its pitch as it passes, adds a small echo between walls, and keeps the number that play at once under
 * a limit: when it is reached, the least audible one goes. `SoundKit` plays recordings through one; a game's own
 * oscillators and noise connect to `PlacedSound.input`.
 *
 * It is made to cost little on a phone. A voice is a low-pass, a gain and a `StereoPanner`, kept for the next sound
 * when one ends (not with `binaural`). Their params are worked out once a block (`k-rate`) and written about 20 times a
 * second, and only when they changed enough to hear. Nothing is made per frame.
 */
import type { Heard } from './soundPack';
import type { WideSound } from './wideSound';

/** What stands in the way of sound. */
export interface SoundWalls {
  /** Is something solid between a and b? Numbers only, so that asking leaves no garbage. */
  blocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  /** A line stops this short of both ends, m, so that a bar's own wall doesn't muffle its music. Default 1.2; less where people hug walls. */
  ends?: number;
  /** How far beside a source the two points are that are looked at in turn, m, which soften corners. Default 2; less in corridors. */
  beside?: number;
}

/** What an ear hears of something at (x, y, z), walls aside, written into `out`. `y` NaN: at the ear's height. `locate` is the engine's own. */
export type SoundLaw = (ear: Ear, x: number, y: number, z: number, near: number, far: number, out: Heard) => Heard;

/** All but `echo` and `binaural` are read as they are needed, so a game may change them while it runs. */
export interface SoundSpaceOptions {
  /** Placed sounds at once. Default 24. */
  voices?: number;
  /** How many of those loops may hold, so that a gunshot always finds room. Default 16. */
  loops?: number;
  /** What muffles. Default nothing. */
  walls?: SoundWalls | null;
  /** Lines tested against `walls` a frame, for the sounds playing. Default 2. */
  rays?: number;
  /** New sounds a frame that have a line of their own, so that they start muffled. Default 4. */
  fresh?: number;
  /** Seconds between two looks at a sound that plays; one shorter than six of them stays as it began. Default 0.05. */
  every?: number;
  /** How sides, distances and heights are heard, in place of `locate`. */
  law?: SoundLaw;
  /** Place sounds round the head for headphones (HRTF). It costs several times as much: not for phones. Default false. */
  binaural?: boolean;
  /**
   * What `room()` turns up: two short delays, or a hall this many seconds long, which costs more. A hall lets through
   * what is below `hz` (default 2400); with `each`, every sound gives it as much as the `law` says (`Heard.echo`).
   * Default 'delays'.
   */
  echo?: 'none' | 'delays' | { hall: number; hz?: number; each?: boolean };
}

/** The listener. A game writes into it each frame. */
export interface Ear {
  x: number;
  y: number;
  z: number;
  /** What is "ahead": what is to the right of it on the screen is heard on the right. */
  dirX: number;
  dirZ: number;
  /** m/s, for the pitch shift. */
  vx: number;
  vz: number;
  /** Seconds the facing takes to follow a turn, so that sound does not swing or shake with the camera. 0: at once. */
  ease: number;
  /** How much duller sounds behind are, 0 … 1. */
  behind: number;
  /** How far up it looks, radians: only `binaural` minds. Default 0. */
  tilt?: number;
}

export interface PlaceOptions {
  /** Where. Left out: at the ear, in the middle, never muffled (its own footsteps, the rain, a bed). */
  x?: number;
  z?: number;
  /** Height. Left out: the ear's own. */
  y?: number;
  /** How fast it moves, m/s. Given, its pitch shifts as it passes. */
  vx?: number;
  vz?: number;
  gain?: number;
  /** Heard in full within this, m, and not at all past `far`. Defaults 8 and 90. */
  near?: number;
  far?: number;
  /** How much walls dull it, 0 … 1. Default 1. */
  muffle?: number;
  /** Its weight when voices run out. Default 1. */
  rank?: number;
  /** Heard to its end from where it began, however the ear moves on: a recording that already passes by. */
  fixed?: boolean;
  /** It goes on until it is released: it starts from silence, and counts against `loops`. */
  loop?: boolean;
  /** False: only from left to right in a space that is `binaural`. The low notes of an engine have hardly a side round the head. */
  binaural?: boolean;
}

/** Below this nothing is heard, and no voice is spent. */
export const FAINT = 0.012;
/** Sounds at the ear, which are only a gain each. */
const AT_EAR = 24;
const LOOK_EVERY = 0.05;
/** The fade of a voice another takes, s. */
const STOLEN = 0.03;
/** A loop takes another's voice only when it is this much louder, so that two near-equals don't swap back and forth. */
const LOUDER = 1.5;
/** Behind a wall: low-pass, Hz, what is left of the level, and how fast it comes and goes, s. */
const WALL_HZ = 900;
const WALL_LOSS = 0.6;
/** A loop under this has faded away: well under `FAINT`, so that no wall takes its voice only for it to ask again at once. */
export const FADED = FAINT * (1 - WALL_LOSS);
const WALL_EASE = 0.15;
const ENDS = 1.2;
const BESIDE = 2;
/** Sources nearer than this many `ends` are not asked about. */
const CLOSE = 2.5;
const FRESH_RAYS = 4;
/** Speed of sound, m/s, and how far a passing pitch may go. */
const SOUND = 343;
export const LOWEST_SHIFT = 0.8;
const HIGHEST_SHIFT = 1.25;
/** Walls this near make a street echo, m, looked for in this many directions. */
const STREET = 22;
const STREET_WAYS = 12;

const bits = (n: number): number => {
  let c = 0;
  for (; n; n &= n - 1) c++;
  return c;
};
/** An automation worked out once a block costs a fraction of one worked out for every sample. (Older Safari has no choice.) */
export function coarse(param: AudioParam): void {
  if ('automationRate' in param) param.automationRate = 'k-rate';
}
/** A quick fade worked out once a block is a row of steps, which click on a low tone: for its last moments a voice has every sample. */
function fadeOut(param: AudioParam, now: number, fade: number): void {
  if ('automationRate' in param) param.automationRate = 'a-rate';
  param.setTargetAtTime(0, now, fade / 5);
}
/** A param of a node that played another sound before. */
function setAfresh(param: AudioParam, value: number): void {
  param.cancelScheduledValues(0);
  param.value = value;
}

/** The engine's `SoundLaw`: inverse distance, duller far off and behind, never quite in one ear alone. */
export function locate(ear: Ear, x: number, y: number, z: number, near: number, far: number, out: Heard): Heard {
  const rx = x - ear.x, ry = y === y ? y - ear.y : 0, rz = z - ear.z;
  const d = Math.sqrt(rx * rx + ry * ry + rz * rz);
  const t = Math.min(1, Math.max(0, (d - near) / Math.max(0.01, far - near)));
  // Inverse distance, drawn down to nothing at `far`.
  out.gain = d <= near ? 1 : (near / d) * (1 - t * t);
  out.cutoff = 18000 * Math.pow(0.1, t);
  out.pan = 0;
  if (d < 0.5) return out;
  const look = Math.sqrt(ear.dirX * ear.dirX + ear.dirZ * ear.dirZ) || 1;
  // + to the right of the view. Overhead it is drawn to the middle, which is all that two channels can say of height.
  out.pan = ((-rx * ear.dirZ + rz * ear.dirX) / (look * d)) * 0.8 * Math.min(1, d / near);
  if (ear.behind > 0) out.cutoff *= 1 - 0.45 * ear.behind * Math.max(0, -(rx * ear.dirX + rz * ear.dirZ) / (look * d));
  return out;
}

/** How much a source's speed and the ear's own raise (or lower) its pitch. */
export function passingPitch(ear: Ear, x: number, z: number, vx: number, vz: number): number {
  const rx = x - ear.x, rz = z - ear.z, d = Math.sqrt(rx * rx + rz * rz);
  if (d < 0.5) return 1;
  const f = (SOUND + (ear.vx * rx + ear.vz * rz) / d) / Math.max(1, SOUND + (vx * rx + vz * rz) / d);
  return Math.min(HIGHEST_SHIFT, Math.max(LOWEST_SHIFT, f));
}

/** The nodes of one voice. At the ear it is a gain alone. */
interface Chain {
  input: AudioNode;
  filter: BiquadFilterNode | null;
  gain: GainNode;
  pan: StereoPannerNode | null;
  head: PannerNode | null;
  /** Its own share of the hall. */
  send: GainNode | null;
}

/** One sound playing in a `SoundSpace`. Connect sources to `input`. */
export class PlacedSound {
  readonly input: AudioNode;
  /** False once it has ended, or another sound took its voice. */
  live = true;
  /** How loud it was when last looked at, walls and all. */
  level = 0;
  /** Its level at the source. */
  gain: number;
  /** @internal */ x = 0;
  /** @internal */ y = NaN;
  /** @internal */ z = 0;
  /** @internal */ vx = 0;
  /** @internal */ vz = 0;
  /** @internal */ moving = false;
  /** @internal */ near = 8;
  /** @internal */ far = 90;
  /** @internal */ muffle = 1;
  /** @internal */ rank = 1;
  /** @internal */ fixed = false;
  /** @internal */ until = Infinity;
  /** Which of the three points at it are behind a wall, a bit each. @internal */ hidden = 0;
  /** @internal */ turn = 0;
  /** @internal */ asked = 0;
  /** @internal */ wall = 0;
  /** @internal */ last = 0;
  /** @internal */ next = 0;
  /** @internal */ base = 1;
  /** @internal */ tune: AudioParam | null = null;
  // What was last written to the params.
  /** @internal */ sentGain = 0;
  /** @internal */ sentCutoff = 0;
  /** @internal */ sentPan = 0;
  /** @internal */ sentUp = 0;
  /** @internal */ sentAhead = 0;
  /** @internal */ sentPitch = 0;
  /** @internal */ sentEcho = 0;

  /** @internal */
  constructor(private readonly space: SoundSpace, /** @internal */ readonly chain: Chain, readonly placed: boolean, readonly loop: boolean, gain: number) {
    this.input = chain.input;
    this.gain = gain;
  }

  /** It is here now. `y` NaN: at the ear's height. Without speeds its pitch stays as it is. */
  move(x: number, y: number, z: number, vx?: number, vz?: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.moving = vx !== undefined && vz !== undefined;
    if (vx !== undefined && vz !== undefined) {
      this.vx = vx;
      this.vz = vz;
    }
  }

  /** Have `param` (a playback rate, an oscillator's frequency) follow `base` and the shift in pitch as it passes. */
  pitch(param: AudioParam, base: number): void {
    this.base = base;
    if (this.tune === param) return;
    this.tune = param;
    this.sentPitch = base * this.space.shift(this);
    param.value = this.sentPitch;
  }

  /** One of its sources ends at `until` (the context's time). After the last of them the voice is free for another. */
  keep(until: number): void {
    this.until = this.until === Infinity ? until : Math.max(this.until, until);
  }

  /** Fade it out over `fade` seconds and let the voice go. Its sources are the caller's to stop. */
  release(fade = 0.1): void {
    if (this.live) this.space.release(this, fade);
  }
}

/**
 * Something heard from a whole side, as its `WideSound` says: `SoundSpace.wide`. Connect a source to each of `inputs`,
 * two that differ (two places in one noise), or it is heard from one point.
 */
export class WidePlace {
  /** False once it has been let go. */
  live = true;
  /** @internal */ next = 0;
  /** @internal */ sentGain = 0;
  /** @internal */ readonly sentPans: [number, number] = [0, 0];

  /** @internal */
  constructor(private readonly space: SoundSpace, readonly sound: WideSound, /** On top of the sound's own level. */ public gain: number, /** @internal */ readonly parts: readonly [Chain, Chain]) {}

  get inputs(): [AudioNode, AudioNode] {
    return [this.parts[0].input, this.parts[1].input];
  }

  /** Fade it out over `fade` seconds. Its sources are the caller's to stop. */
  release(fade = 0.3): void {
    if (this.live) this.space.releaseWide(this, fade);
  }
}

export class SoundSpace {
  /** Sounds with no place of their own meet here: connect what is always at the ear. */
  readonly here: GainNode;
  /** The ear as it is heard with: `ear` with its facing eased. */
  readonly facing: Ear = { x: 0, y: 0, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0 };
  private readonly bus: GainNode;
  /** What the echo is fed from: all that is placed, or each sound's own share. */
  private readonly tap: GainNode;
  private readonly placed: PlacedSound[] = [];
  private readonly atEar: PlacedSound[] = [];
  private readonly wides: WidePlace[] = [];
  private readonly idle: Chain[] = [];
  private readonly idleAtEar: Chain[] = [];
  private readonly leaving: { chain: Chain; at: number }[] = [];
  private readonly heard: Heard = { gain: 1, pan: 0, cutoff: 18000 };
  private readonly topCutoff: number;
  private loops = 0;
  private frames = 0;
  private fresh = 0;
  private flat = false;
  private started = false;
  /** Directions with a wall near by, a bit each, and whether anyone wants to know. */
  private street = 0;
  private streetAsked = false;
  private streetWay = 0;
  private wanted = 0;
  private amount = 0;
  private sentRoom = 0;
  private echo: { send: GainNode; nodes: AudioNode[] } | null = null;
  private sending = false;

  constructor(readonly context: BaseAudioContext, private readonly out: AudioNode, private readonly options: SoundSpaceOptions = {}, readonly ear: Ear = { x: 0, y: 0, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0 }) {
    // A phone's headset can bring the context down to 16 kHz.
    this.topCutoff = context.sampleRate ? context.sampleRate * 0.45 : 18000;
    this.bus = context.createGain();
    this.bus.connect(out);
    this.tap = typeof options.echo === 'object' && options.echo.each ? context.createGain() : this.bus;
    this.here = context.createGain();
    // As loud as a panner in the middle makes a sound in one channel.
    this.here.gain.value = Math.SQRT1_2;
    this.here.connect(out);
  }

  /** Only louder, quieter, left and right: no walls, echo, pitch shift or dulling behind. Changes what plays at once. */
  get plain(): boolean {
    return this.flat;
  }
  set plain(on: boolean) {
    if (on === this.flat) return;
    this.flat = on;
    for (const v of this.placed) v.next = 0;
    for (const w of this.wides) w.next = 0;
  }

  /** Placed sounds playing now. */
  get count(): number {
    return this.placed.length;
  }

  /**
   * How shut in the ear is by walls near by, 0 in the open … 1. For `room()`. It is only looked at once a game has read
   * this, and takes about half a second to come up.
   */
  get enclosed(): number {
    this.streetAsked = true;
    return bits(this.street) / STREET_WAYS;
  }

  /** False while the browser holds the sound (a call, an app switch): what is started then would all sound at once later. */
  private get awake(): boolean {
    const state: string = this.context.state;
    // (An offline context is `suspended` while whoever renders it steps the sound.)
    return (state !== 'suspended' && state !== 'interrupted' && state !== 'closed') || 'startRendering' in this.context;
  }

  /** Once a drawn frame, after `ear` is written. */
  frame(dt: number): void {
    const now = this.context.currentTime, { ear, facing, options } = this;
    this.frames++;
    this.fresh = 0;
    facing.x = ear.x;
    facing.y = ear.y;
    facing.z = ear.z;
    facing.vx = ear.vx;
    facing.vz = ear.vz;
    facing.behind = this.flat ? 0 : ear.behind;
    facing.tilt = ear.tilt;
    this.turn(dt);
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      if (now < this.leaving[i].at) continue;
      this.unhook(this.leaving[i].chain);
      this.leaving.splice(i, 1);
    }
    this.step(this.placed, now);
    this.step(this.atEar, now);
    for (let i = 0; i < this.wides.length; i++) if (now >= this.wides[i].next) this.spread(this.wides[i], now, false);
    if (options.walls && !this.flat) this.look(options.walls);
    else this.street = 0;
    this.stepRoom(dt, now);
  }

  /** The facing follows the ear's by the shorter way round. */
  private turn(dt: number): void {
    const { ear, facing } = this, { ease } = ear;
    const length = Math.sqrt(ear.dirX * ear.dirX + ear.dirZ * ear.dirZ);
    if (length < 1e-6) return;
    const x = ear.dirX / length, z = ear.dirZ / length;
    if (!this.started || ease <= 0 || dt > 0.5) {
      this.started = true;
      facing.dirX = x;
      facing.dirZ = z;
      return;
    }
    const cross = facing.dirX * z - facing.dirZ * x, dot = facing.dirX * x + facing.dirZ * z;
    const by = Math.atan2(cross, dot) * (1 - Math.exp(-dt / ease)), c = Math.cos(by), s = Math.sin(by);
    const { dirX, dirZ } = facing;
    facing.dirX = dirX * c - dirZ * s;
    facing.dirZ = dirX * s + dirZ * c;
  }

  private step(list: PlacedSound[], now: number): void {
    const short = 6 * (this.options.every ?? LOOK_EVERY);
    for (let i = list.length - 1; i >= 0; i--) {
      const v = list[i];
      if (now >= v.until) this.end(v);
      else if (now >= v.next && !v.fixed && (v.loop || v.until - now > short)) this.update(v, now, false);
    }
  }

  /** @internal */
  shift(v: PlacedSound): number {
    return v.moving && !this.flat ? passingPitch(this.facing, v.x, v.z, v.vx, v.vz) : 1;
  }

  private locate(x: number, y: number, z: number, near: number, far: number): Heard {
    return (this.options.law ?? locate)(this.facing, x, y, z, near, far, this.heard);
  }

  /** Work out how `v` is heard, and write what changed enough to notice. */
  private update(v: PlacedSound, now: number, first: boolean): void {
    const past = now - v.last, { chain } = v;
    v.last = now;
    v.next = now + (this.options.every ?? LOOK_EVERY);
    let level = v.gain;
    if (v.placed) {
      const heard = this.locate(v.x, v.y, v.z, v.near, v.far);
      const behind = this.flat ? 0 : (bits(v.hidden) / 3) * v.muffle;
      v.wall = first || past > 0.5 ? behind : v.wall + (behind - v.wall) * (1 - Math.exp(-past / WALL_EASE));
      level *= heard.gain * (1 - WALL_LOSS * v.wall);
      let { cutoff } = heard;
      if (v.wall > 0.001 && cutoff > WALL_HZ) cutoff *= Math.pow(WALL_HZ / cutoff, v.wall);
      cutoff = Math.min(cutoff, this.topCutoff);
      if (first) setAfresh(chain.filter!.frequency, (v.sentCutoff = cutoff));
      else if (Math.abs(cutoff - v.sentCutoff) > 0.02 * v.sentCutoff) chain.filter!.frequency.setTargetAtTime((v.sentCutoff = cutoff), now, 0.08);
      if (chain.pan) {
        if (first) setAfresh(chain.pan.pan, (v.sentPan = heard.pan));
        else if (Math.abs(heard.pan - v.sentPan) > 0.01) chain.pan.pan.setTargetAtTime((v.sentPan = heard.pan), now, 0.06);
      } else if (chain.head) this.aim(v, chain.head, first);
      if (chain.send) {
        const { echo = 1 } = heard;
        if (first) setAfresh(chain.send.gain, (v.sentEcho = echo));
        else if (Math.abs(echo - v.sentEcho) > 0.01) chain.send.gain.setTargetAtTime((v.sentEcho = echo), now, 0.08);
      }
    }
    v.level = level;
    if (first) setAfresh(chain.gain.gain, (v.sentGain = v.loop ? 0 : level));
    if (Math.abs(level - v.sentGain) > Math.max(0.001, 0.023 * v.sentGain)) chain.gain.gain.setTargetAtTime((v.sentGain = level), now, 0.06);
    if (v.tune) {
      const f = v.base * this.shift(v);
      if (Math.abs(f - v.sentPitch) > 0.001 * Math.abs(v.sentPitch)) v.tune.setTargetAtTime((v.sentPitch = f), now, 0.05);
    }
  }

  /** Round the head: where it is as seen from the ear, one metre off (its loudness is worked out here, not by the browser). */
  private aim(v: PlacedSound, head: PannerNode, first: boolean): void {
    const { facing: e } = this, rx = v.x - e.x, ry = v.y === v.y ? v.y - e.y : 0, rz = v.z - e.z;
    const d = Math.max(0.01, Math.sqrt(rx * rx + ry * ry + rz * rz));
    const right = (-rx * e.dirZ + rz * e.dirX) / d, level = (rx * e.dirX + rz * e.dirZ) / d, tilt = e.tilt ?? 0;
    // As seen from a head that looks up or down.
    const c = Math.cos(tilt), s = Math.sin(tilt), up = (ry / d) * c - level * s, ahead = level * c + (ry / d) * s;
    if (!first && Math.abs(right - v.sentPan) + Math.abs(up - v.sentUp) + Math.abs(ahead - v.sentAhead) < 0.01) return;
    v.sentAhead = ahead;
    v.sentPan = right;
    v.sentUp = up;
    head.positionX.value = right;
    head.positionY.value = up;
    head.positionZ.value = -ahead;
  }

  /** This frame's lines: to the sounds that are loudest and were asked about longest ago, and now and then along the street. */
  private look(walls: SoundWalls): void {
    let rays = this.options.rays ?? 2;
    if (this.streetAsked && this.frames % 3 === 0 && rays > 0) {
      rays--;
      const { facing: e } = this, a = (this.streetWay / STREET_WAYS) * Math.PI * 2, bit = 1 << this.streetWay;
      const hit = walls.blocked(e.x, e.y, e.z, e.x + Math.sin(a) * STREET, e.y, e.z + Math.cos(a) * STREET);
      this.street = hit ? this.street | bit : this.street & ~bit;
      this.streetWay = (this.streetWay + 1) % STREET_WAYS;
    }
    for (; rays > 0; rays--) {
      let best: PlacedSound | null = null, most = 0;
      for (let i = 0; i < this.placed.length; i++) {
        const v = this.placed[i], due = v.level * (this.frames - v.asked);
        if (v.muffle > 0 && v.level >= FADED && due > most) {
          most = due;
          best = v;
        }
      }
      if (!best) return;
      best.asked = this.frames;
      const bit = 1 << best.turn;
      best.hidden = this.cast(walls, best.x, best.y, best.z, best.turn) ? best.hidden | bit : best.hidden & ~bit;
      best.turn = (best.turn + 1) % 3;
    }
  }

  /** Is the source, or the point beside it that `turn` is for, behind something? */
  private cast(walls: SoundWalls, x: number, y: number, z: number, turn: number): boolean {
    const { facing: e } = this, oy = y === y ? y : e.y, { ends = ENDS, beside = BESIDE } = walls;
    let dx = x - e.x, dz = z - e.z;
    const flat = Math.sqrt(dx * dx + dz * dz), dy = oy - e.y;
    if (flat * flat + dy * dy < (CLOSE * ends) ** 2) return false;
    if (turn > 0 && flat > 0.01) {
      const by = ((turn === 1 ? 1 : -1) * beside) / flat, ox = dx;
      dx -= dz * by;
      dz += ox * by;
    }
    const k = ends / Math.sqrt(dx * dx + dy * dy + dz * dz);
    return walls.blocked(e.x + dx * k, e.y + dy * k, e.z + dz * k, e.x + dx * (1 - k), e.y + dy * (1 - k), e.z + dz * (1 - k));
  }

  /** Start a sound. Null when it is not worth a voice: too faint, or all of them are louder. */
  place(o: PlaceOptions): PlacedSound | null {
    if (!this.awake) return null;
    const { x, z, loop = false, rank = 1, near = 8, far = 90, muffle = 1, gain = 1 } = o, y = o.y ?? NaN;
    const placed = x !== undefined && z !== undefined, list = placed ? this.placed : this.atEar;
    let level = gain, hidden = 0;
    if (placed) level *= this.locate(x, y, z, near, far).gain;
    if (level < FAINT) return null;
    const { currentTime: now } = this.context, most = placed ? this.options.voices ?? 24 : AT_EAR;
    // While no frame runs (a menu), nobody else lets go of what has ended.
    if (list.length >= most) for (let i = list.length - 1; i >= 0; i--) if (now > list[i].until) this.end(list[i]);
    const full = placed && loop && this.loops >= (this.options.loops ?? 16);
    const crowded = full || list.length >= most;
    let worst: PlacedSound | null = null;
    if (crowded) {
      for (let i = 0; i < list.length; i++) if ((!full || list[i].loop) && (!worst || list[i].level * list[i].rank < worst.level * worst.rank)) worst = list[i];
      if (!worst || level * rank <= worst.level * worst.rank * (loop ? LOUDER : 1)) return null;
    }
    const { walls } = this.options;
    if (placed && walls && !this.flat && muffle > 0 && this.fresh < (this.options.fresh ?? FRESH_RAYS)) {
      this.fresh++;
      if (this.cast(walls, x, y, z, 0)) {
        hidden = 7;
        level *= 1 - WALL_LOSS * muffle;
        if (level < FAINT || (worst && level * rank <= worst.level * worst.rank * (loop ? LOUDER : 1))) return null;
      }
    }
    if (worst) this.release(worst, STOLEN);
    const v = new PlacedSound(this, this.chain(placed, o.binaural !== false), placed, loop, gain);
    if (placed) {
      v.move(x, y, z, o.vx, o.vz);
      v.near = near;
      v.far = far;
      v.muffle = muffle;
      v.hidden = hidden;
      v.asked = this.frames;
      if (loop) this.loops++;
    }
    v.rank = rank;
    v.fixed = o.fixed === true;
    list.push(v);
    this.update(v, now, true);
    // Not all at once.
    v.next += (this.frames % 3) * ((this.options.every ?? LOOK_EVERY) / 3);
    return v;
  }

  /**
   * Something from a whole side (a coast, the wind), or from all round, as `sound` says; it follows what is written
   * there. Two voices, outside the limit. It starts from silence.
   */
  wide(sound: WideSound, gain = 1): WidePlace {
    const w = new WidePlace(this, sound, gain, [this.part(), this.part()]);
    this.wides.push(w);
    this.spread(w, this.context.currentTime, true);
    return w;
  }

  private part(): Chain {
    const c = this.context, gain = c.createGain(), pan = c.createStereoPanner ? c.createStereoPanner() : null;
    coarse(gain.gain);
    gain.gain.value = 0;
    if (pan) {
      coarse(pan.pan);
      gain.connect(pan).connect(this.out);
    } else gain.connect(this.out);
    return { input: gain, filter: null, gain, pan, head: null, send: null };
  }

  /** The two voices to the side it is on, and as far apart as it is wide. */
  private spread(w: WidePlace, now: number, first: boolean): void {
    w.next = now + 0.1;
    const { facing } = this, side = this.flat ? 0 : w.sound.side;
    const across = -w.sound.dirX * facing.dirZ + w.sound.dirZ * facing.dirX;
    const middle = 0.65 * across * side, apart = this.flat ? 0 : 0.2 + 0.5 * (1 - side * Math.abs(across));
    // Each half the power: together as loud as one voice in the middle.
    const gain = w.sound.level * w.gain * Math.SQRT1_2, louder = Math.abs(gain - w.sentGain) > Math.max(0.001, 0.023 * w.sentGain);
    for (let i = 0; i < 2; i++) {
      const p = w.parts[i], pan = Math.min(0.85, Math.max(-0.85, middle + (i ? apart : -apart)));
      if (louder) p.gain.gain.setTargetAtTime(gain, now, 0.2);
      if (!p.pan || (!first && Math.abs(pan - w.sentPans[i]) <= 0.01)) continue;
      w.sentPans[i] = pan;
      if (first) p.pan.pan.value = pan;
      else p.pan.pan.setTargetAtTime(pan, now, 0.12);
    }
    if (louder) w.sentGain = gain;
  }

  /** @internal */
  releaseWide(w: WidePlace, fade: number): void {
    const now = this.context.currentTime;
    w.live = false;
    this.wides.splice(this.wides.indexOf(w), 1);
    for (const chain of w.parts) {
      fadeOut(chain.gain.gain, now, fade);
      this.leaving.push({ chain, at: now + fade });
    }
  }

  /** How much the place echoes, 0 … 1; it follows over half a second. 0 costs nothing. */
  room(amount: number): void {
    this.wanted = Math.min(1, Math.max(0, amount));
  }

  private stepRoom(dt: number, now: number): void {
    const to = this.flat || this.options.echo === 'none' ? 0 : this.wanted;
    this.amount = dt > 0.5 ? to : this.amount + (to - this.amount) * (1 - Math.exp(-dt / 0.5));
    if (this.amount < 0.005) {
      if (this.sending) {
        this.sending = false;
        this.tap.disconnect(this.echo!.send);
      }
      return;
    }
    this.echo ??= this.buildEcho();
    if (!this.sending) {
      this.sending = true;
      this.tap.connect(this.echo.send);
      setAfresh(this.echo.send.gain, (this.sentRoom = 0));
    }
    if (Math.abs(this.amount - this.sentRoom) > 0.01) this.echo.send.gain.setTargetAtTime((this.sentRoom = this.amount), now, 0.1);
  }

  private buildEcho(): { send: GainNode; nodes: AudioNode[] } {
    const c = this.context, { echo = 'delays' } = this.options, send = c.createGain(), dull = c.createBiquadFilter();
    coarse(send.gain);
    // One channel in: what comes back has no side of its own.
    send.channelCount = 1;
    send.channelCountMode = 'explicit';
    dull.type = 'lowpass';
    dull.frequency.value = Math.min((typeof echo === 'object' && echo.hz) || 2400, this.topCutoff);
    send.connect(dull);
    if (typeof echo === 'object') {
      const hall = c.createConvolver(), n = Math.max(1, Math.floor(c.sampleRate * echo.hall)), tail = c.createBuffer(2, n, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = tail.getChannelData(ch);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
      }
      hall.buffer = tail;
      dull.connect(hall).connect(this.out);
      return { send, nodes: [send, dull, hall] };
    }
    // From one side to the other and back, each time weaker.
    const left = c.createDelay(0.1), right = c.createDelay(0.1), toRight = c.createGain(), toLeft = c.createGain(), both = c.createChannelMerger(2);
    left.delayTime.value = 0.043;
    right.delayTime.value = 0.061;
    toRight.gain.value = toLeft.gain.value = 0.28;
    dull.connect(left).connect(toRight).connect(right);
    dull.connect(right).connect(toLeft).connect(left);
    left.connect(both, 0, 0);
    right.connect(both, 0, 1);
    both.connect(this.out);
    return { send, nodes: [send, dull, left, right, toRight, toLeft, both] };
  }

  private chain(placed: boolean, round: boolean): Chain {
    const head = round && this.options.binaural === true;
    const chain = (head ? undefined : (placed ? this.idle : this.idleAtEar).pop()) ?? this.build(placed, head);
    if (!placed) chain.gain.connect(this.here);
    else {
      (chain.pan ?? chain.head ?? chain.gain).connect(this.bus);
      chain.send?.connect(this.tap);
    }
    return chain;
  }

  private build(placed: boolean, round: boolean): Chain {
    const c = this.context, gain = c.createGain();
    coarse(gain.gain);
    if (!placed) return { input: gain, filter: null, gain, pan: null, head: null, send: null };
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    coarse(filter.frequency);
    filter.connect(gain);
    let pan: StereoPannerNode | null = null, head: PannerNode | null = null;
    if (round) {
      head = c.createPanner();
      head.panningModel = 'HRTF';
      head.distanceModel = 'linear';
      head.rolloffFactor = 0;
      gain.connect(head);
    } else if (typeof c.createStereoPanner === 'function') {
      pan = c.createStereoPanner();
      coarse(pan.pan);
      gain.connect(pan);
    }
    let send: GainNode | null = null;
    if (this.tap !== this.bus) {
      send = c.createGain();
      coarse(send.gain);
      gain.connect(send);
    }
    return { input: filter, filter, gain, pan, head, send };
  }

  /** @internal */
  release(v: PlacedSound, fade: number): void {
    const now = this.context.currentTime;
    this.remove(v);
    if (fade > 0) fadeOut(v.chain.gain.gain, now, fade);
    // Its sources may still be playing into it, so it is not kept for another.
    this.leaving.push({ chain: v.chain, at: now + fade });
  }

  /**
   * It ended by itself: the voice waits for another. Not one round the head: browsers glide from its last direction to
   * the next over some 40 ms, so that a shot would start on the side of the one before.
   */
  private end(v: PlacedSound): void {
    this.remove(v);
    this.unhook(v.chain);
    if (!v.chain.head) (v.placed ? this.idle : this.idleAtEar).push(v.chain);
  }

  private remove(v: PlacedSound): void {
    const list = v.placed ? this.placed : this.atEar, i = list.indexOf(v);
    if (i >= 0) list.splice(i, 1);
    if (v.placed && v.loop) this.loops--;
    v.live = false;
    v.tune = null;
  }

  private unhook(chain: Chain): void {
    (chain.pan ?? chain.head ?? chain.gain).disconnect();
    chain.send?.disconnect();
  }

  dispose(): void {
    for (const list of [this.placed, this.atEar]) while (list.length > 0) this.end(list[0]);
    while (this.wides.length > 0) this.wides[0].release(0);
    for (const l of this.leaving) this.unhook(l.chain);
    this.leaving.length = this.idle.length = this.idleAtEar.length = 0;
    for (const n of this.echo?.nodes ?? []) n.disconnect();
    this.echo = null;
    this.sending = false;
    this.bus.disconnect();
    this.tap.disconnect();
    this.here.disconnect();
  }
}
