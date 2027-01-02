/**
 * How the gulls live: they wheel on long glides and climb with their wings, hang in the wind over the boat, drop to the
 * water, sit on the piles and in the harbour, and go to shelter ahead of the storm and the night. No graphics, so tests
 * can watch them. x east, z south, y up, metres; a heading of 0 looks along +z.
 */
import { BREAKWATERS, contactAt, heightAt, ISLES, JETTY, LAMPS, LIGHTHOUSE, PIER_TOP, type Contact } from './layout';
import { WIND } from './wind';

/** What the birds feel and see. */
export interface Outside {
  /** 0 … 1: how hard it blows, how dark it is, how it rains. */
  sea: number;
  dusk: number;
  rain: number;
  /** Optional visual squall gust `[0..1]` (`?squall=1`; omitted/0 keeps wind constant). */
  gust?: number;
  /** Height of the water. */
  water(x: number, z: number): number;
}
export interface BoatAt {
  x: number;
  z: number;
  vx: number;
  vz: number;
}
/** Where a gull is and what it does with its wings, at one moment. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** How far it leans into its turn; + to the left. */
  bank: number;
  /** 0 gliding … 1 beating hard, and where in the beat the wings are, radians. */
  effort: number;
  beat: number;
  /** 0 wings spread … 1 folded; 0 legs tucked up … 1 standing on them. */
  fold: number;
  stand: number;
}

interface Flock {
  x: number;
  z: number;
  /** Height over the ground or the water, and how far out they range. */
  y: number;
  r: number;
  count: number;
}
/** The harbour, the lighthouse, the skerries, and one flock that follows the boat. */
const FLOCKS: readonly Flock[] = [
  { x: 12, z: 186, y: 14, r: 46, count: 10 },
  { x: 470, z: -130, y: 30, r: 48, count: 5 },
  { x: -470, z: 20, y: 17, r: 52, count: 5 },
  { x: 0, z: 0, y: 8, r: 17, count: 6 },
];
const HARBOUR = 0, FOLLOWERS = 3;
export const GULLS = FLOCKS.reduce((n, f) => n + f.count, 0);

/** Somewhere to sit. */
interface Seat {
  x: number;
  z: number;
  /** Top of what it stands on; null on the water. */
  y: number | null;
  zone: number;
  taken: boolean;
}
/** The legs' length under the body. */
const LEGS = 0.2;
export const STEP = 1 / 60;
const TAU = Math.PI * 2, UPWIND = Math.atan2(-WIND.x, -WIND.z);
const GRAVITY = 9.8;
/** Whole steps, so a landing or a take-off never ends on part of one. */
const steps = (seconds: number): number => Math.ceil(seconds / STEP);

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const ease = (dt: number, seconds: number): number => 1 - Math.exp(-dt / seconds);

const touch: Contact = { nx: 0, nz: 0, depth: 0 };
/** Nothing standing within `r` metres. */
const clear = (x: number, z: number, r: number): boolean => !contactAt(x, z, r, true, touch);

function seats(): Seat[] {
  const out: Seat[] = [];
  const add = (x: number, z: number, y: number | null, zone: number): void => void out.push({ x, z, y, zone, taken: false });
  // Tops of the jetty's piles, but not next to a lamp.
  for (let z = JETTY.z0 + 15; z < JETTY.z1; z += 6) for (const side of [-1.6, 1.6]) {
    if (LAMPS.every((l) => Math.hypot(l.x - JETTY.x - side, l.z - z) > 2.2)) add(JETTY.x + side, z, JETTY.deck + 1.06, HARBOUR);
  }
  // Along the parapets of the harbour walls, on the sea side.
  for (const arm of BREAKWATERS) for (let i = 1; i < arm.length - 1; i++) {
    const a = arm[i], b = arm[i + 1], long = Math.hypot(b.x - a.x, b.z - a.z), out_ = Math.sign(arm[0].x);
    const nx = ((b.z - a.z) / long) * out_, nz = (-(b.x - a.x) / long) * out_;
    for (const t of [0.3, 0.42, 0.7]) add(a.x + (b.x - a.x) * t + nx * 2.62, a.z + (b.z - a.z) * t + nz * 2.62, PIER_TOP + 0.97, HARBOUR);
  }
  // On the still water inside.
  for (let i = 0; out.length < 40 && i < 60; i++) {
    const x = -46 + ((i * 37) % 97), z = 162 + ((i * 23) % 71);
    if (Math.abs(x - 10) > 16 && clear(x, z, 5) && out.every((s) => s.y !== null || Math.hypot(s.x - x, s.z - z) > 3.5)) add(x, z, null, HARBOUR);
  }
  // In the lee of the islets.
  [ISLES[0], ISLES[1]].forEach((isle, k) => {
    for (let i = 0, n = 0; i < 80 && n < 12; i++) {
      const a = Math.atan2(WIND.z, WIND.x) + ((i * 0.618) % 1 - 0.5) * 2.2, d = 0.3 + ((i * 0.377) % 1) * 0.5;
      const x = isle.x + Math.cos(a) * isle.rx * d, z = isle.z + Math.sin(a) * isle.rz * d, y = heightAt(x, z);
      const level = Math.hypot(heightAt(x + 0.5, z) - heightAt(x - 0.5, z), heightAt(x, z + 0.5) - heightAt(x, z - 0.5));
      if (y < 1.4 || level > 0.5 || Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 9 || out.some((s) => Math.hypot(s.x - x, s.z - z) < 1.6)) continue;
      add(x, z, y, k + 1);
      n++;
    }
  });
  return out;
}

/** A landing or a take-off: a curve from one place and speed (`p`, `v`) to another (`q`, `w`) in `long` steps. */
interface Arc {
  at: number;
  long: number;
  p: number[];
  v: number[];
  q: number[];
  w: number[];
}
function along(a: Arc, k: number, axis: 0 | 1 | 2): number {
  const k2 = k * k, k3 = k2 * k, seconds = a.long * STEP;
  return (2 * k3 - 3 * k2 + 1) * a.p[axis] + (k3 - 2 * k2 + k) * seconds * a.v[axis] + (3 * k2 - 2 * k3) * a.q[axis] + (k3 - k2) * seconds * a.w[axis];
}
/** Nothing but air on the way, up to the last step before the seat or after the first off it. */
function open(a: Arc, from: number, to: number): boolean {
  for (let k = from; k <= to; k += 0.08) if (along(a, k, 1) < Math.max(0, heightAt(along(a, k, 0), along(a, k, 2))) + 0.15) return false;
  return true;
}

type Mode = 'fly' | 'land' | 'sit' | 'rise';
/** What a flying bird is about: circling, off to a place, down to the water and up again, or on station by the boat. */
type Errand = 'circle' | 'go' | 'stoop' | 'skim' | 'escort' | 'seat';

class Gull implements Pose {
  x = 0; y = 10; z = 0; yaw = 0; pitch = 0; bank = 0; effort = 0; beat = 0; fold = 0; stand = 0;
  mode: Mode = 'fly';
  errand: Errand = 'circle';
  seat: Seat | null = null;
  readonly scale: number;
  /** Speed through the air, and up. */
  speed = 9.5;
  up = 0;
  /** Making for shelter, or in it. */
  hiding = false;
  /** Sat down on the water, or skimmed it, since anyone last asked. */
  wet = false;
  private bankPace = 0;
  private yawPace = 0;
  private beating = false;
  /** Climb to here, then glide until this far under it. Drawn anew every time, so there is no rhythm to it. */
  private high = 12;
  private sag = 2;
  /** Seconds left of the errand, of sitting still, of looking one way. */
  private left = 0;
  private glance = 0;
  private lookYaw = 0;
  private lean = 0;
  private tx = 0;
  private tz = 0;
  /** Rising and sinking air, and the gusts that rock it: each wanders about nought. */
  private lift = 0;
  private rock = 0;
  private ground = 0;
  /** Room to leave over the boat's mast. */
  private over = 0;
  private lookout = 0;
  private slotAside = 0;
  private slotUp = 0;
  private slotAlong = 0;
  private arc: Arc = { at: 0, long: 1, p: [0, 0, 0], v: [0, 0, 0], q: [0, 0, 0], w: [0, 0, 0] };
  /** How grim it must get before this one leaves. */
  private readonly nerve: number;
  readonly last: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0, effort: 0, beat: 0, fold: 0, stand: 0 };

  constructor(readonly flock: number, private readonly rnd: () => number, private readonly all: { birds: Gull[]; readonly seats: Seat[] }) {
    this.scale = 1.08 + rnd() * 0.24;
    this.nerve = 0.44 + rnd() * 0.24;
    this.beat = rnd() * TAU;
  }

  private between(a: number, b: number): number {
    return a + (b - a) * this.rnd();
  }

  /** Put it somewhere at once, as the weather has it: at the start, and when the picture cuts to another place. */
  scatter(o: Outside, boat: BoatAt): void {
    this.leaveSeat();
    const home = this.home(boat), f = FLOCKS[this.flock];
    this.hiding = grim(o) > this.nerve;
    this.effort = 0;
    this.pitch = this.bank = this.bankPace = this.yawPace = this.up = 0;
    if (this.hiding || (this.flock === HARBOUR && this.rnd() < 0.4)) {
      const seat = this.pickSeat(home.x, home.z);
      if (seat) {
        this.x = seat.x; this.z = seat.z;
        this.yaw = this.lookYaw = UPWIND + this.between(-0.6, 0.6);
        this.fold = 1;
        this.settle();
        this.y = this.seatHeight(o);
        this.keep();
        return;
      }
    }
    const a = this.rnd() * TAU, d = f.r * Math.sqrt(this.between(0.1, 0.9));
    this.mode = 'fly';
    this.x = home.x + Math.cos(a) * d; this.z = home.z + Math.sin(a) * d;
    this.ground = Math.max(0, heightAt(this.x, this.z));
    this.y = this.high = this.ground + this.level();
    this.sag = this.between(1, 4);
    this.yaw = this.rnd() * TAU;
    this.fold = this.stand = 0;
    this.speed = 9.5;
    this.nextErrand(boat);
    this.left *= this.rnd();
    this.keep();
  }

  keep(): void {
    const l = this.last;
    l.x = this.x; l.y = this.y; l.z = this.z; l.yaw = this.yaw; l.pitch = this.pitch; l.bank = this.bank;
    l.effort = this.effort; l.beat = this.beat; l.fold = this.fold; l.stand = this.stand;
  }

  step(dt: number, o: Outside, boat: BoatAt): void {
    this.keep();
    const g = grim(o);
    if (g > this.nerve) this.hiding = true;
    else if (g < this.nerve - 0.12) this.hiding = false;
    if (this.mode === 'fly') this.fly(dt, o, boat);
    else if (this.mode === 'sit') this.sit(dt, o, boat);
    else this.follow(dt, o, boat);
    this.beat += dt * TAU * (1.9 + this.effort * 0.9) * (1.16 - this.scale * 0.1) * Math.min(1, this.effort * 6);
  }

  // ---------------------------------------------------------------- in the air
  private home(boat: BoatAt): { x: number; z: number } {
    return this.flock === FOLLOWERS ? boat : FLOCKS[this.flock];
  }
  /** A height to be at over the ground, tonight's and this bird's own. */
  private level(): number {
    return FLOCKS[this.flock].y * this.between(0.7, 1.35);
  }

  private nextErrand(boat: BoatAt): void {
    const home = this.home(boat), f = FLOCKS[this.flock], out = Math.hypot(this.x - home.x, this.z - home.z);
    this.errand = 'go';
    if (this.hiding) {
      if (this.pickSeat(this.x, this.z)) this.errand = 'seat';
      this.left = 90;
      return;
    }
    const pick = this.rnd();
    if (out < f.r * 1.15 && this.flock === HARBOUR && pick < 0.16 && this.pickSeat(this.x, this.z)) {
      this.errand = 'seat';
      this.left = 40;
    } else if (pick < (this.flock === FOLLOWERS ? 0.12 : 0.3) && this.pickWater(boat)) {
      this.errand = 'stoop';
      this.left = 14;
    } else if (out < f.r * 1.15 && pick < 0.72) {
      // Mostly on round the way it was going.
      this.errand = 'circle';
      this.lean = (this.rnd() < 0.75 ? Math.sign(this.lean) || 1 : -(Math.sign(this.lean) || 1)) * this.between(0.24, 0.55);
      this.left = this.between(3.5, 13);
    } else {
      const a = this.rnd() * TAU, d = f.r * Math.sqrt(this.rnd()) * 0.85;
      this.tx = home.x + Math.cos(a) * d; this.tz = home.z + Math.sin(a) * d;
      this.left = this.between(4, 9);
    }
  }

  private fly(dt: number, o: Outside, boat: BoatAt): void {
    const f = FLOCKS[this.flock], home = this.home(boat), blow = breeze(o.sea, this.y, o.gust);
    const wx = WIND.x * blow, wz = WIND.z * blow;
    this.left -= dt;
    if (this.hiding && this.errand !== 'seat') this.left = Math.min(this.left, 1.5);
    if (!this.hiding && this.errand === 'seat' && this.flock !== HARBOUR) { this.leaveSeat(); this.left = 0; }
    if (this.flock === FOLLOWERS) this.keepUp(boat, wx, wz);
    if (this.left <= 0) { this.leaveSeat(); this.nextErrand(boat); }

    // Where to, how fast.
    const out = Math.hypot(this.x - home.x, this.z - home.z);
    let bank = this.lean, pace = 9.5, dive = false, tight = 0.95;
    if (this.errand === 'circle') {
      if (out > f.r * 1.25) this.left = 0;
    } else {
      let vx: number, vz: number;
      if (this.errand === 'escort') {
        const pull = 0.55, sx = this.tx - this.x, sz = this.tz - this.z, far = Math.hypot(sx, sz), k = Math.min(pull, 5.5 / Math.max(far, 1e-3));
        vx = boat.vx + sx * k - wx;
        vz = boat.vz + sz * k - wz;
        pace = clamp(Math.hypot(vx, vz), 6, 17.5);
      } else {
        const sx = this.tx - this.x, sz = this.tz - this.z, far = Math.hypot(sx, sz) || 1;
        if (this.errand === 'stoop') pace = 12.5;
        if (this.errand === 'seat') pace = far > 40 ? 11 : 9;
        vx = (sx / far) * pace - wx;
        vz = (sz / far) * pace - wz;
        if (this.flock === FOLLOWERS && this.errand === 'go') {
          // The place it makes for goes along with the boat.
          this.tx += boat.vx * dt; this.tz += boat.vz * dt;
          const catching = clamp(4 + out * 0.12, 5, 10);
          vx = (sx / far) * catching + boat.vx - wx;
          vz = (sz / far) * catching + boat.vz - wz;
          pace = clamp(Math.hypot(vx, vz), 8.5, 17.5);
        }
        if (this.errand === 'go' && far < 9) this.left = 0;
        if (this.errand === 'seat') this.approach(wx, wz);
        if (this.errand === 'stoop' && far < 7) { this.errand = 'skim'; this.left = this.between(0.7, 1.7); this.wet = true; this.tx += (sx / far) * 40; this.tz += (sz / far) * 40; }
        else if (this.errand === 'skim' && this.left < 0.05) { this.errand = 'circle'; this.left = this.between(5, 9); this.beating = true; this.high = this.ground + this.level(); }
        dive = this.errand === 'stoop' || this.errand === 'skim';
      }
      if ((this.mode as Mode) === 'land') return this.follow(dt, o, boat);
      bank = clamp(wrap(Math.atan2(vx, vz) - this.yaw) * 1.15, -0.85, 0.85);
      tight = 1.25;
    }

    // Round the lighthouse, not through it; and not through one another.
    const lx = this.x - LIGHTHOUSE.x, lz = this.z - LIGHTHOUSE.z, off = Math.hypot(lx, lz);
    if (off < 17 && this.y < 42) bank = clamp(wrap(Math.atan2(lx, lz) - this.yaw) * 1.4, -0.9, 0.9);
    for (const b of this.all.birds) {
      if (b === this || b.mode !== 'fly' || b.flock !== this.flock) continue;
      const dx = this.x - b.x, dy = this.y - b.y, dz = this.z - b.z, d = Math.hypot(dx, dy * 1.4, dz);
      if (d > 3.2 || d < 1e-3) continue;
      this.up += (Math.sign(dy) || 1) * (3.2 - d) * dt * 2.4;
      bank += clamp(wrap(Math.atan2(dx, dz) - this.yaw), -1, 1) * (3.2 - d) * 0.12;
    }

    // Rocked by the gusts, it leans into the turn and comes round no faster than its lean and speed allow.
    this.rock += (-this.rock * 0.9 + (this.rnd() - 0.5) * (5 + o.sea * 16)) * dt;
    this.lift += (-this.lift * 0.22 + (this.rnd() - 0.5) * 7) * dt;
    this.turnWing(dt, clamp(bank + this.rock * 0.3, -tight, tight));
    this.yawPace = (GRAVITY * Math.tan(this.bank)) / Math.max(6, this.speed);
    this.yaw = wrap(this.yaw + this.yawPace * dt);
    this.speed += (pace - this.speed) * ease(dt, 0.9);

    // Beat until it is high enough, then glide until it has sunk too far. Over the woods that is above the crowns.
    this.lookout -= dt;
    if (this.lookout <= 0) {
      this.lookout = 0.12;
      const sx = Math.sin(this.yaw) * this.speed + wx, sz = Math.cos(this.yaw) * this.speed + wz, ax = this.x + sx * 1.6, az = this.z + sz * 1.6;
      this.ground = Math.max(0, heightAt(this.x, this.z), heightAt(ax, az), heightAt(this.x + sx * 3.6, this.z + sz * 3.6));
      this.over = Math.min(Math.hypot(this.x - boat.x, this.z - boat.z), Math.hypot(ax - boat.x, az - boat.z)) < 7 ? 5.4 : 0;
    }
    const low = this.errand === 'seat' ? 3 : 3.4, floor = Math.max(this.over, this.ground + (this.errand === 'seat' ? low : this.ground > 4.4 ? 19 : this.ground > 1.2 ? 11 : low));
    let climb: number;
    if (dive) {
      // The crest it is coming to counts as well as the water under it.
      const sx = Math.sin(this.yaw) * this.speed + wx, sz = Math.cos(this.yaw) * this.speed + wz, far = Math.hypot(this.tx - this.x, this.tz - this.z);
      const water = Math.max(o.water(this.x, this.z), o.water(this.x + sx * 0.4, this.z + sz * 0.4), o.water(this.x + sx * 0.8, this.z + sz * 0.8));
      const under = this.y - water - 0.55;
      climb = this.errand === 'stoop' ? clamp(Math.max((-under / Math.max(2, far - 5)) * this.speed, -1.3 * under - 0.25), -7, 3.5) : clamp(-under * 2.4, -2, 4);
      this.beating = this.errand === 'skim' && this.left < 0.35;
    } else {
      if (this.beating && this.y > this.high) {
        this.beating = false;
        this.sag = this.errand === 'escort' ? 0.2 + 2.2 * this.rnd() ** 2 : 0.9 + 8 * this.rnd() ** 1.8;
      } else if (!this.beating && (this.y < this.high - this.sag || this.y < floor)) {
        this.beating = true;
        const rise = this.errand === 'escort' ? this.slotUp : this.errand === 'seat' ? 5 : this.level();
        this.high = Math.max(this.ground + rise + this.between(-0.4, 0.8), this.y + 0.5, floor + 0.6);
      }
      const drag = 0.45 + 0.55 * Math.tan(this.bank) ** 2 + 0.008 * (this.speed - 9.5) ** 2;
      climb = this.effort * 3.7 - drag + this.lift * 1.3;
      if (this.errand === 'seat' && !this.beating) climb = Math.min(climb, clamp(this.ground + 5 - this.y, -2.6, 0));
      if (this.y < floor) climb = Math.max(climb, Math.min(6.5, (floor - this.y) * 0.9));
    }
    this.up += (climb - this.up) * ease(dt, dive ? 0.26 : 0.42);
    this.effort += ((this.beating ? this.haste : 0) - this.effort) * ease(dt, this.beating ? 0.2 : 0.32);
    this.pitch += (Math.atan2(this.up, this.speed) * 0.85 + this.effort * 0.07 - this.pitch) * ease(dt, 0.25);
    this.fold += ((dive ? 0.24 : Math.min(0.14, o.sea * 0.16)) - this.fold) * ease(dt, 0.35);
    this.stand += -this.stand * ease(dt, 0.4);

    this.x += (Math.sin(this.yaw) * this.speed + wx) * dt;
    this.z += (Math.cos(this.yaw) * this.speed + wz) * dt;
    this.y += this.up * dt;
  }
  /** A gull works harder to keep up with a fast boat than to gain a little height. */
  private get haste(): number {
    return clamp(0.72 + (this.speed - 10) * 0.05, 0.7, 1);
  }

  private turnWing(dt: number, want: number): void {
    this.bankPace += ((want - this.bank) * 11 - this.bankPace * 6.2) * dt;
    this.bank += this.bankPace * dt;
  }

  /** Over a boat with way on, or lying in a wind, a gull can hang still. Now and then one peels off for a turn. */
  private keepUp(boat: BoatAt, wx: number, wz: number): void {
    if (this.hiding || this.errand === 'stoop' || this.errand === 'skim') return;
    const wind = Math.hypot(boat.vx - wx, boat.vz - wz), near = Math.hypot(this.x - boat.x, this.z - boat.z) < 60;
    if (this.errand !== 'escort') {
      if (wind > 6.4 && near && this.left <= 0 && this.rnd() < 0.8) {
        this.errand = 'escort';
        this.left = this.between(9, 26);
        this.slotAside = this.between(2.5, 11) * (this.rnd() < 0.5 ? -1 : 1);
        this.slotUp = this.between(5, 8.5);
        this.slotAlong = this.between(-4, 15);
      }
      return;
    }
    if (wind < 5.6 || !near) { this.left = 0; this.errand = 'circle'; return; }
    // Its place, off to one side and mostly ahead, facing the air that comes over the boat; the gusts push it about in it.
    const ax = (boat.vx - wx) / wind, az = (boat.vz - wz) / wind;
    const aside = this.slotAside + this.rock * 2.2, on = this.slotAlong + this.lift * 2;
    this.tx = boat.x + ax * on + az * aside;
    this.tz = boat.z + az * on - ax * aside;
  }

  /** Somewhere open to drop to, ahead. */
  private pickWater(boat: BoatAt): boolean {
    const a = this.yaw + this.between(-0.6, 0.6), d = Math.max(24, (this.y - this.ground) * 2.6) * this.between(1, 1.3), s = Math.sin(a), c = Math.cos(a);
    // The way down and the way up again.
    for (let k = 0.55; k < 1.9; k += 0.15) {
      const x = this.x + s * d * k, z = this.z + c * d * k;
      if (heightAt(x, z) > -1.2 || Math.hypot(x - boat.x, z - boat.z) < 11 || !clear(x, z, 5)) return false;
    }
    this.tx = this.x + s * d; this.tz = this.z + c * d;
    return true;
  }

  // ---------------------------------------------------------------- landing and taking off
  private pickSeat(x: number, z: number): Seat | null {
    const free = this.all.seats.filter((s) => !s.taken);
    if (!free.length) return null;
    const far = (s: Seat): number => Math.hypot(s.x - x, s.z - z);
    // The nearest shelter, then any place in it.
    const zone = free.reduce((a, b) => (far(b) < far(a) ? b : a)).zone, there = free.filter((s) => s.zone === zone);
    const seat = there[Math.floor(this.rnd() * there.length)];
    this.leaveSeat();
    seat.taken = true;
    this.seat = seat;
    this.tx = seat.x; this.tz = seat.z;
    return seat;
  }
  private leaveSeat(): void {
    if (this.seat) this.seat.taken = false;
    this.seat = null;
  }
  private seatHeight(o: Outside): number {
    const s = this.seat!;
    return s.y === null ? o.water(this.x, this.z) + 0.03 * this.scale : s.y + LEGS * this.scale * 0.87;
  }

  /** In against the wind: round to the lee side of its seat, then straight at it, and down once it is low and near. */
  private approach(wx: number, wz: number): void {
    const s = this.seat;
    if (!s) return;
    const dx = s.x - this.x, dz = s.z - this.z, d = Math.hypot(dx, dz), top = s.y ?? 0, over = this.y - top;
    const lee = -(dx * WIND.x + dz * WIND.z), aside = dx * WIND.z - dz * WIND.x, ready = lee > 12 && Math.abs(aside) < lee * 0.8;
    if (d < 70) {
      this.tx = ready ? s.x : s.x + WIND.x * 28 - WIND.z * Math.sign(aside || 1) * 9;
      this.tz = ready ? s.z : s.z + WIND.z * 28 + WIND.x * Math.sign(aside || 1) * 9;
    }
    if (!ready || d > 26 || d < 12 || over < 1.2 || over > 9 || Math.abs(wrap(Math.atan2(dx, dz) - this.yaw)) > 0.5) return;
    const vx = Math.sin(this.yaw) * this.speed + wx, vz = Math.cos(this.yaw) * this.speed + wz;
    const y = top + LEGS * this.scale * (s.y === null ? 0.15 : 0.87), long = steps((2.05 * Math.hypot(dx, y - this.y, dz)) / (Math.hypot(vx, vz) + 0.7));
    const arc: Arc = { at: 0, long, p: [this.x, this.y, this.z], v: [vx, this.up, vz], q: [s.x, y, s.z], w: [(dx / d) * 0.5, -0.35, (dz / d) * 0.5] };
    if (!open(arc, 0.08, 0.93)) return;
    this.mode = 'land';
    this.arc = arc;
    this.lookYaw = UPWIND + this.between(-0.5, 0.5);
  }

  /** Along a landing or a take-off. */
  private follow(dt: number, o: Outside, boat: BoatAt): void {
    const a = this.arc, landing = this.mode === 'land';
    a.at++;
    if (!landing && a.at < 0) {
      // Wings out first.
      this.fold += -this.fold * ease(dt, 0.12);
      this.effort += (0.6 - this.effort) * ease(dt, 0.2);
      this.face(dt, this.lookYaw, 7);
      return;
    }
    const k = Math.min(1, a.at / a.long);
    // On the water, down to where the water is now.
    if (landing && this.seat?.y === null) a.q[1] += (this.seatHeight(o) - a.q[1]) * ease(dt, 0.25);
    const x = along(a, k, 0), y = along(a, k, 1), z = along(a, k, 2), vx = (x - this.x) / dt, vz = (z - this.z) / dt;
    this.up = (y - this.y) / dt;
    this.x = x; this.y = y; this.z = z;
    const pace = Math.hypot(vx, vz), end = landing ? clamp((k - 0.62) / 0.38, 0, 1) : 0;
    const head = Math.atan2(vx, vz), want = landing ? head + wrap(this.lookYaw - head) * end : Math.atan2(a.w[0] - WIND.x * breeze(o.sea, y, o.gust), a.w[2] - WIND.z * breeze(o.sea, y, o.gust));
    this.face(dt, want, 7);
    this.turnWing(dt, clamp(this.yawPace * pace * 0.07, -0.6, 0.6));
    this.effort += ((landing ? 0.25 + 0.75 * clamp((k - 0.35) * 2.4, 0, 1) : 1) - this.effort) * ease(dt, 0.16);
    this.pitch += ((landing ? 0.1 + 0.42 * Math.sin(clamp((k - 0.35) / 0.65, 0, 1) * Math.PI) : 0.3) - this.pitch) * ease(dt, 0.2);
    this.fold += -this.fold * ease(dt, 0.15);
    this.stand += ((landing && k > 0.55 && this.seat?.y !== null ? 1 : 0) - this.stand) * ease(dt, 0.22);
    if (k < 1) return;
    if (landing) return this.settle();
    this.mode = 'fly';
    const blow = breeze(o.sea, y, o.gust);
    this.speed = Math.hypot(a.w[0] - WIND.x * blow, a.w[2] - WIND.z * blow);
    this.ground = Math.max(0, heightAt(this.x, this.z));
    this.high = this.y + this.between(2, 6);
    this.beating = true;
    this.nextErrand(boat);
    if (this.errand === 'stoop') this.errand = 'circle';
  }

  private face(dt: number, want: number, quick: number): void {
    this.yawPace += (wrap(want - this.yaw) * quick - this.yawPace * 2 * Math.sqrt(quick)) * dt;
    this.yawPace = clamp(this.yawPace, -2.6, 2.6);
    this.yaw = wrap(this.yaw + this.yawPace * dt);
  }

  private settle(): void {
    this.mode = 'sit';
    this.wet = this.seat?.y === null;
    this.left = this.between(14, 70);
    this.glance = this.between(1, 5);
    this.speed = 0;
    this.lookYaw = this.yaw;
  }

  // ---------------------------------------------------------------- at rest
  private sit(dt: number, o: Outside, boat: BoatAt): void {
    const s = this.seat!, water = s.y === null;
    this.left -= dt;
    this.glance -= dt;
    if (this.glance <= 0) {
      this.glance = this.between(2.5, 14);
      this.lookYaw = UPWIND + this.between(-0.9, 0.9) * (this.hiding ? 0.35 : 1);
    }
    this.face(dt, this.lookYaw, 5);
    this.turnWing(dt, 0);
    this.pitch += ((water ? 0.02 : 0.12) - this.pitch) * ease(dt, 0.3);
    this.fold += (1 - this.fold) * ease(dt, 0.22);
    this.effort += -this.effort * ease(dt, 0.14);
    this.stand += ((water ? 0 : 1) - this.stand) * ease(dt, 0.2);
    this.y += (this.seatHeight(o) - this.y) * ease(dt, 0.08);
    this.up = 0;

    // Off when it has rested, or when the boat comes too close too fast.
    const dx = this.x - boat.x, dz = this.z - boat.z, d = Math.hypot(dx, dz) || 1, coming = (dx * boat.vx + dz * boat.vz) / d;
    const scared = d < 5 + coming * 1.6 && coming > 1.4;
    if (!scared && (this.hiding || this.left > 0)) return;
    const blow = breeze(o.sea, this.y + 3, o.gust), v = 7.6 + blow * 0.35;
    let best = -9;
    for (let i = -5; i <= 5; i++) {
      const a = UPWIND + i * 0.32, sx = Math.sin(a), sz = Math.cos(a);
      const wx = sx * v + WIND.x * blow, wz = sz * v + WIND.z * blow, run = Math.max(2.4, Math.hypot(wx, wz)), far = run * 0.95;
      const x = this.x + (wx / run) * far, z = this.z + (wz / run) * far, y = Math.max(this.y, heightAt(x, z) + 1) + 2.7;
      const arc: Arc = { at: scared ? -11 : -20, long: steps(1.9), p: [this.x, this.y, this.z], v: [0, 0, 0], q: [x, y, z], w: [wx, 1.9, wz] };
      const mark = (open(arc, 0.24, 1) ? 3 : 0) + ([3, 6, 10, 14].every((m) => clear(this.x + sx * m, this.z + sz * m, 1.4)) ? 1 : 0) - Math.abs(i) * 0.14 + (scared ? ((dx * sx + dz * sz) / d) * 1.4 : 0);
      if (mark <= best) continue;
      best = mark;
      this.arc = arc;
      this.lookYaw = a;
    }
    this.mode = 'rise';
    this.leaveSeat();
  }
}

/** Metres a second of wind at height `y`: less down among the waves. */
const breeze = (sea: number, y: number, gust = 0): number => (1.6 + sea * 9) * (1 + gust * 0.75) * clamp(0.55 + y * 0.03, 0.55, 1);
/** 0 a fine day … 1 no weather for birds. */
const grim = (o: Outside): number => Math.max(o.sea, o.rain * 0.9, o.dusk * 0.74);

export class GullSim {
  readonly birds: Gull[] = [];
  readonly seats = seats();
  private spare = 0;
  private started = false;
  private readonly was = { x: 0, z: 0, grim: 0 };

  constructor(seed = 20) {
    let a = seed;
    const rnd = (): number => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    FLOCKS.forEach((f, k) => {
      for (let i = 0; i < f.count; i++) this.birds.push(new Gull(k, rnd, this));
    });
  }

  /** Same small steps whatever the frame rate, so a slow phone sees the flight a fast screen does. */
  update(dt: number, o: Outside, boat: BoatAt): void {
    // A cut: another place, or another hour. Only those it left behind are put where they belong.
    const now = grim(o), cut = !this.started || Math.abs(now - this.was.grim) > 0.12, moved = Math.hypot(boat.x - this.was.x, boat.z - this.was.z) > 40;
    if (cut || moved) for (const b of this.birds) if (cut || b.flock === FOLLOWERS) b.scatter(o, boat);
    this.started = true;
    this.was.x = boat.x; this.was.z = boat.z; this.was.grim = now;
    this.spare = Math.min(this.spare + dt, 0.5);
    while (this.spare >= STEP) {
      this.spare -= STEP;
      for (const b of this.birds) b.step(STEP, o, boat);
    }
  }

  /** Bird `i` as it is now, between its last two steps. */
  pose(i: number, out: Pose): Pose {
    const b = this.birds[i], l = b.last, k = this.spare / STEP, mix = (p: number, q: number): number => p + (q - p) * k;
    out.x = mix(l.x, b.x); out.y = mix(l.y, b.y); out.z = mix(l.z, b.z);
    out.yaw = l.yaw + wrap(b.yaw - l.yaw) * k;
    out.pitch = mix(l.pitch, b.pitch); out.bank = mix(l.bank, b.bank);
    out.effort = mix(l.effort, b.effort); out.beat = mix(l.beat, b.beat);
    out.fold = mix(l.fold, b.fold); out.stand = mix(l.stand, b.stand);
    return out;
  }

  /** 0 … 1: how much of them there is to hear at (x, z). The ones on the wing do the talking. */
  heard(x: number, z: number): number {
    let sum = 0;
    for (const b of this.birds) sum += loud(b, x, z);
    return Math.min(1, sum);
  }

  /** Which of them cries, `pick` being 0 … 1: the nearer, the likelier. */
  crier(x: number, z: number, pick: number): Gull {
    let left = 0;
    for (const b of this.birds) left += loud(b, x, z);
    left *= pick;
    for (const b of this.birds) if ((left -= loud(b, x, z)) < 0) return b;
    return this.birds[0];
  }
}

/** What one of them adds to `heard`. */
const loud = (b: Gull, x: number, z: number): number => Math.max(0, 1 - Math.hypot(b.x - x, b.z - z) / 150) * (b.mode === 'sit' ? (b.hiding ? 0.02 : 0.1) : 0.24);
