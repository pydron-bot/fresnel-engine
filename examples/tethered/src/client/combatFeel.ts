// Local presentation, in metres of viewmodel space and radians. Never fed back to the simulation.
import { clamp, type V3 } from '../sim/math.ts';
import { W, PISTOL, RULES, WEAPONS } from '../sim/weapons.ts';
import type { Collider } from '../sim/physics.ts';
import type { GameEvent, Player } from '../sim/world.ts';

interface Action {
  /** Impulse in units of peak spring travel, plus natural frequency in radians per second. */
  primary: number;
  secondary: number;
  rate: number;
  twist: number;
  /** Delay to cycle the action and the duration of that movement. */
  cycle?: [number, number];
}

const actions: Record<number, Action> = {
  [W.Carbine]: { primary: 0.42, secondary: 0.81, rate: 46, twist: 0.17 },
  [W.Scatter]: { primary: 1, secondary: 1.24, rate: 26, twist: 0.38, cycle: [0.26, 0.37] },
  [W.Hydra]: { primary: 0.78, secondary: 1.18, rate: 23, twist: 0.24, cycle: [0.32, 0.34] },
  [W.Pistol]: { primary: 0.69, secondary: 0.48, rate: 43, twist: 0.31 },
  [W.Blade]: { primary: 0, secondary: 0, rate: 35, twist: 0 },
  [W.Smg]: { primary: 0.27, secondary: 0.11, rate: 60, twist: 0.26 },
  [W.Rail]: { primary: 1.04, secondary: 1.43, rate: 29, twist: 0.16, cycle: [0.17, 0.24] },
  [W.Mortar]: { primary: 0.95, secondary: 0.72, rate: 25, twist: 0.52, cycle: [0.21, 0.3] },
};

/** Closed form of x'' + 2 w x' + w² x = 0. A unit impulse peaks at x=1 after 1/w seconds. */
class ReturnSpring {
  value = 0;
  private velocity = 0;
  constructor(private readonly limit: number) {}
  clear() {
    this.value = this.velocity = 0;
  }
  push(size: number, w: number) {
    const scale = Math.E * w;
    this.velocity = clamp(this.velocity + size * scale, -this.limit * scale, this.limit * scale);
  }
  step(w: number, dt: number) {
    const decay = Math.exp(-w * dt);
    const dv = (this.velocity + w * this.value) * dt;
    this.value = clamp((this.value + dv) * decay, -this.limit, this.limit);
    this.velocity = (this.velocity - w * dv) * decay;
  }
}

function smooth(x: number) {
  const u = clamp(x, 0, 1);
  return u * u * (3 - 2 * u);
}

type Held = Pick<Player, 'ads' | 'weapon' | 'switchT' | 'reloadT' | 'railCharge' | 'load'>;

export class CombatFeel {
  private weapon = -1;
  private sinceFire = Infinity;
  private side = 1;
  private readonly kick = new ReturnSpring(1.5);
  private readonly torque = new ReturnSpring(0.55);
  private readonly lateral = new ReturnSpring(1);
  private readonly longitudinal = new ReturnSpring(1);
  private readonly jolt = new ReturnSpring(1);
  // Reused output. Changing the camera roll leaves the central aim ray unchanged.
  x = 0;
  y = 0;
  z = 0;
  pitch = 0;
  yaw = 0;
  roll = 0;
  cameraRoll = 0;

  reset() {
    this.setWeapon(-1);
    this.lateral.clear();
    this.longitudinal.clear();
    this.jolt.clear();
    this.x = this.y = this.z = this.pitch = this.yaw = this.roll = this.cameraRoll = 0;
  }

  private setWeapon(weapon: number) {
    this.weapon = weapon;
    this.sinceFire = Infinity;
    this.side = 1;
    this.kick.clear();
    this.torque.clear();
  }

  fire(weapon: number, alternate: boolean, duplex = false) {
    if (weapon !== this.weapon) this.setWeapon(weapon);
    const a = actions[weapon];
    const amount = alternate ? a.secondary : duplex ? 0.55 : a.primary;
    this.side *= -1;
    this.sinceFire = 0;
    this.kick.push(amount, a.rate);
    this.torque.push(amount * a.twist * this.side, a.rate * 0.8);
  }

  /** Project the incoming impulse into the viewer's right and forward axes. */
  hit(damage: number, head: boolean, yaw: number, dx: number, dz: number) {
    const distance = Math.hypot(dx, dz);
    const right = distance > 0.01 ? (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / distance : 0;
    const front = distance > 0.01 ? (-dx * Math.sin(yaw) - dz * Math.cos(yaw)) / distance : 1;
    const amount = clamp(damage / 56, 0, 1);
    this.lateral.push(right * amount, 16);
    this.longitudinal.push(front * amount, 18);
    this.jolt.push((head ? 1.65 : 0.72) * amount, 24);
  }

  update(p: Held, dt: number, motion: number) {
    if (p.weapon !== this.weapon) this.setWeapon(p.weapon);
    const a = actions[p.weapon];
    this.kick.step(a.rate, dt);
    this.torque.step(a.rate * 0.8, dt);
    this.lateral.step(16, dt);
    this.longitudinal.step(18, dt);
    this.jolt.step(24, dt);
    this.sinceFire += dt;

    const weight = clamp(motion, 0, 1) * (1 - 0.68 * smooth(p.ads));
    const recoil = this.kick.value * weight;
    const twist = this.torque.value * weight;
    const side = this.lateral.value * weight;
    const front = this.longitudinal.value * weight;
    const down = this.jolt.value * weight;
    const cycleTime = a.cycle ? clamp((this.sinceFire - a.cycle[0]) / a.cycle[1], 0, 1) : 0;
    const cycle = Math.sin(Math.PI * cycleTime) ** 2 * weight;

    // Rotate the grip to expose the coil, seat a fresh cell, snap back into the sights.
    // Sample the actual sim timer so switching away, pausing and holstered reloads work.
    const u = p.weapon === W.Pistol && p.reloadT > 0 ? 1 - p.reloadT / PISTOL.reload : 1;
    const lift = smooth(u / 0.23) * smooth((1 - u) / 0.28);
    const seat = smooth((u - 0.5) / 0.12) * smooth((0.76 - u) / 0.14);
    const draw = smooth(p.switchT / (WEAPONS[p.weapon].draw ?? RULES.switchTime));
    const brace = p.weapon === W.Rail ? p.railCharge : p.weapon === W.Hydra ? p.load / 3 : 0;
    // Per-weapon action personality: Scatter pump rack, Hydra drum tilt, Rail tension tremor, Mortar lob dip.
    const pump = p.weapon === W.Scatter ? cycle : 0;
    const drumTilt = p.weapon === W.Hydra ? (p.load / 3) * weight : 0;
    const railTremor = p.weapon === W.Rail && p.railCharge > 0.25 ? Math.sin(this.sinceFire * 95) * 0.0028 * (p.railCharge - 0.25) * weight : 0;
    const mortarDip = p.weapon === W.Mortar ? cycle : 0;
    const smgBuzz = p.weapon === W.Smg ? twist * 0.4 : 0;

    this.x = -0.055 * side - 0.04 * twist + railTremor + smgBuzz * 0.02 + motion * (0.018 * draw - 0.05 * lift);
    this.y = -0.3 * draw - 0.032 * cycle - 0.024 * pump - 0.03 * mortarDip - 0.04 * down + motion * (0.028 * lift + 0.023 * seat + 0.014 * drumTilt);
    this.z =
      0.069 * recoil + 0.038 * front + 0.046 * cycle + 0.042 * pump + motion * (0.05 * lift - 0.026 * seat - 0.018 * brace);
    this.pitch = 0.137 * recoil - 0.09 * down - 0.1 * cycle - 0.085 * pump + 0.09 * mortarDip + motion * (0.21 * lift - 0.095 * seat - 0.26 * draw + 0.09 * drumTilt);
    this.yaw = 0.065 * twist + 0.08 * side + motion * (0.16 * lift - 0.09 * draw);
    this.roll = 0.21 * twist + 0.16 * side + 0.1 * cycle + 0.11 * pump + motion * (0.57 * lift - 0.32 * draw + 0.08 * drumTilt);
    this.cameraRoll = 0.024 * twist + 0.046 * side;
  }
}

type Impact = Extract<GameEvent, { type: 'impact' }>;
const stoneCache = new WeakMap<Impact, boolean>();

/** The broadphase supplies just the boxes beside this hit. Share the result between sound and particles. */
export function stoneImpact(col: Collider, impact: Impact) {
  const cached = stoneCache.get(impact);
  if (cached !== undefined) return cached;
  const { pos, normal } = impact;
  const p = { x: pos.x - normal.x * 0.005, y: pos.y - normal.y * 0.005, z: pos.z - normal.z * 0.005 };
  const box = col
    .near({ min: p, max: p })
    .find(
      (b) =>
        p.x >= b.min.x && p.y >= b.min.y && p.z >= b.min.z && p.x <= b.max.x && p.y <= b.max.y && p.z <= b.max.z,
    );
  const stone = box
    ? box.kind === 'rock' ||
      box.kind === 'floor' ||
      (box.kind === 'cover' && normal.y < 0.5) ||
      (box.kind === 'tower' && normal.y > 0.5)
    : !!col.terrain && normal.y > 0.6;
  stoneCache.set(impact, stone);
  return stone;
}

/** Closest point of a passing tracer, excluding the muzzle and the actual impact. */
export function flyby(from: V3, to: V3, ear: V3): V3 | null {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    dz = to.z - from.z;
  const length2 = dx * dx + dy * dy + dz * dz;
  if (length2 < 16) return null;
  const along = (ear.x - from.x) * dx + (ear.y - from.y) * dy + (ear.z - from.z) * dz;
  if (along <= 0 || along >= length2 || along * along < 4 * length2 || (length2 - along) ** 2 < length2)
    return null;
  const t = along / length2;
  const x = from.x + dx * t,
    y = from.y + dy * t,
    z = from.z + dz * t;
  return (ear.x - x) ** 2 + (ear.y - y) ** 2 + (ear.z - z) ** 2 <= 2.25 ? { x, y, z } : null;
}
