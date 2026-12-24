// Binary delta-snapshot wire protocol for TETHER Phase 5 authoritative
// multi-human netcode (16v16 -> 32v32). Works identically in browsers and Node
// with zero external dependencies.

import { clamp, dist } from '../sim/math.ts';
import { ROLE_TUNING } from '../sim/roles.ts';
import type { SpawnTarget } from '../sim/squad.ts';
import type { VehicleKind } from '../sim/vehicles.ts';
import { idleInput, type GameEvent, type Input, type Player, type ProjectileKind, type World } from '../sim/world.ts';

export const NET_PROTOCOL = 2;
export const MAX_NET_PLAYERS = 64;

export const MSG_INPUT = 1;
export const MSG_SNAPSHOT = 2;
export const MSG_CONTROL = 3; // UTF-8 JSON control packet (join, welcome, loadout, vote, lobby, ping/pong)

const VEH_KINDS: readonly VehicleKind[] = ['bike', 'apc', 'hammer', 'tank', 'kestrel'];
const PROJ_KINDS: readonly ProjectileKind[] = ['rocket', 'emp', 'mortar', 'sticky', 'shard', 'overload', 'haze', 'shell'];
const SPAWN_TARGETS: readonly SpawnTarget[] = ['auto', 'base', 'apc', 'beacon', 'drop'];

const i16 = (v: number, scale: number) => clamp(Math.round(v * scale), -32767, 32767);
const f16 = (v: number, scale: number) => v / scale;
const i8 = (v: number, scale: number) => clamp(Math.round(v * scale), -127, 127);

const angleToI16 = (a: number): number => {
  const w = Math.atan2(Math.sin(a), Math.cos(a));
  return clamp(Math.round((w / Math.PI) * 32767), -32767, 32767);
};
const i16ToAngle = (q: number): number => (q / 32767) * Math.PI;

export interface InputPacket {
  seq: number;
  ackTick: number;
  input: Input;
}

/** Encode a client tick input into 19 compact bytes (vs ~260 bytes JSON). */
export function encodeInput(pkt: InputPacket): Uint8Array {
  const buf = new ArrayBuffer(20);
  const dv = new DataView(buf);
  const inp = pkt.input;
  dv.setUint8(0, MSG_INPUT);
  dv.setUint32(1, pkt.seq >>> 0, true);
  dv.setUint32(5, pkt.ackTick >>> 0, true);
  dv.setInt8(9, i8(inp.mx, 127));
  dv.setInt8(10, i8(inp.mz, 127));
  dv.setInt16(11, angleToI16(inp.yaw), true);
  dv.setInt16(13, i16(inp.pitch, 10000), true);
  let flags = 0;
  if (inp.jump) flags |= 1 << 0;
  if (inp.crouch) flags |= 1 << 1;
  if (inp.fire) flags |= 1 << 2;
  if (inp.alt) flags |= 1 << 3;
  if (inp.ads) flags |= 1 << 4;
  if (inp.reload) flags |= 1 << 5;
  if (inp.throw) flags |= 1 << 6;
  if (inp.throwAlt) flags |= 1 << 7;
  if (inp.ability) flags |= 1 << 8;
  if (inp.use) flags |= 1 << 9;
  if (inp.ping) flags |= 1 << 10;
  if (inp.beacon) flags |= 1 << 11;
  if (inp.repair) flags |= 1 << 12;
  dv.setUint16(15, flags, true);
  const weap = clamp((inp.weapon ?? -1) + 1, 0, 15);
  const dodge = clamp(inp.dodge ?? 0, 0, 7);
  dv.setUint8(17, (dodge & 0x07) | ((weap & 0x0f) << 3));
  const st = inp.spawnTarget ? Math.max(0, SPAWN_TARGETS.indexOf(inp.spawnTarget)) : 0;
  const cv = inp.callVehicle ? VEH_KINDS.indexOf(inp.callVehicle) + 1 : 0;
  dv.setUint8(18, (st & 0x07) | ((cv & 0x07) << 3));
  const qc = inp.quickChat !== undefined && inp.quickChat >= 0 ? (inp.quickChat & 0x07) + 1 : 0;
  dv.setUint8(19, qc);
  return new Uint8Array(buf);
}

export function decodeInput(bytes: Uint8Array): InputPacket | null {
  if (bytes.byteLength < 20 || bytes[0] !== MSG_INPUT) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const seq = dv.getUint32(1, true);
  const ackTick = dv.getUint32(5, true);
  const mx = clamp(dv.getInt8(9) / 127, -1, 1);
  const mz = clamp(dv.getInt8(10) / 127, -1, 1);
  const yaw = i16ToAngle(dv.getInt16(11, true));
  const pitch = clamp(f16(dv.getInt16(13, true), 10000), -1.5, 1.5);
  const flags = dv.getUint16(15, true);
  const packed = dv.getUint8(17);
  const dodge = packed & 0x07;
  const weap = ((packed >> 3) & 0x0f) - 1;
  const extra = dv.getUint8(18);
  const stIdx = extra & 0x07;
  const cvIdx = (extra >> 3) & 0x07;
  const qcRaw = dv.getUint8(19);
  const inp = idleInput(yaw, pitch);
  inp.mx = mx;
  inp.mz = mz;
  inp.jump = (flags & (1 << 0)) !== 0;
  inp.crouch = (flags & (1 << 1)) !== 0;
  inp.fire = (flags & (1 << 2)) !== 0;
  inp.alt = (flags & (1 << 3)) !== 0;
  inp.ads = (flags & (1 << 4)) !== 0;
  inp.reload = (flags & (1 << 5)) !== 0;
  inp.throw = (flags & (1 << 6)) !== 0;
  inp.throwAlt = (flags & (1 << 7)) !== 0;
  inp.ability = (flags & (1 << 8)) !== 0;
  inp.use = (flags & (1 << 9)) !== 0;
  inp.ping = (flags & (1 << 10)) !== 0;
  inp.beacon = (flags & (1 << 11)) !== 0;
  inp.repair = (flags & (1 << 12)) !== 0;
  inp.dodge = dodge <= 4 ? dodge : 0;
  inp.weapon = weap >= -1 && weap <= 7 ? weap : -1;
  if (stIdx > 0 && stIdx < SPAWN_TARGETS.length) inp.spawnTarget = SPAWN_TARGETS[stIdx];
  if (cvIdx > 0 && cvIdx <= VEH_KINDS.length) inp.callVehicle = VEH_KINDS[cvIdx - 1];
  if (qcRaw > 0 && qcRaw <= 6) inp.quickChat = qcRaw - 1;
  return { seq, ackTick, input: inp };
}

export interface NetPlayerState {
  id: number;
  team: number;
  role: number;
  loadout: number;
  alive: boolean;
  onGround: boolean;
  cloaked: boolean;
  firing: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  health: number;
  armour: number;
  shield: number;
  weapon: number;
  height: number;
  vehicle: number;
  seat: number;
  dropPod: boolean;
  sliding: boolean;
  dodging: boolean;
}

export interface NetVehicleState {
  id: number;
  kind: VehicleKind;
  team: number;
  deployed: boolean;
  onGround: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  gunYaw: number;
  health: number;
  driver: number;
  gunner: number;
}

export interface NetProjectileState {
  id: number;
  kind: ProjectileKind;
  team: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface Snapshot {
  tick: number;
  baseTick: number;
  lastInputSeq: number;
  score: [number, number];
  timeLeft: number;
  over: boolean;
  winner: number;
  players: NetPlayerState[];
  removedPlayerIds: number[];
  vehicles: NetVehicleState[];
  projectiles: NetProjectileState[];
  events: GameEvent[];
}

export function extractPlayerState(p: Player, worldTime: number): NetPlayerState {
  return {
    id: p.id,
    team: p.team,
    role: p.role,
    loadout: p.loadout,
    alive: p.alive,
    onGround: p.onGround,
    cloaked: p.cloakT > 0,
    firing: worldTime - p.lastFireT < 0.16,
    x: p.pos.x,
    y: p.pos.y,
    z: p.pos.z,
    vx: p.vel.x,
    vy: p.vel.y,
    vz: p.vel.z,
    yaw: p.yaw,
    pitch: p.pitch,
    health: Math.max(0, Math.min(255, Math.round(p.health))),
    armour: Math.max(0, Math.min(255, Math.round(p.armour))),
    shield: Math.max(0, Math.min(255, Math.round(p.shield))),
    weapon: p.weapon,
    height: p.height,
    vehicle: p.vehicle,
    seat: p.seat,
    dropPod: p.dropPodT > 0,
    sliding: p.slideT > 0,
    dodging: p.dodging,
  };
}

/**
 * Spatial + visibility interest management (fixes lockstep's trivial ESP leak!).
 * Cloaked enemies beyond `closeRange` are NEVER transmitted on the wire.
 */
export function shouldSendPlayer(
  world: World,
  viewer: Player | null,
  target: Player,
  interestRadius = 140,
  occludedCutoff = 50,
): boolean {
  if (!viewer || target.id === viewer.id) return true;
  if (target.team === viewer.team) return true;
  if (!target.alive) return false;
  // Cloaked enemies are strictly stripped from network snapshots past shimmer distance.
  if (target.cloakT > 0 && dist(viewer.pos, target.pos) > ROLE_TUNING.cloak.closeRange) return false;
  // Firing or ping-spotted enemies stay visible through radar/interest range.
  const firing = world.time - target.lastFireT < 2.0;
  const spotted = world.pings.some((pg) => pg.team === viewer.team && pg.kind === 'enemy' && pg.targetId === target.id);
  const d = dist(viewer.pos, target.pos);
  const maxR = viewer.ads > 0.5 && viewer.weapon === 6 ? 240 : viewer.vehicle >= 0 ? 190 : interestRadius;
  if (d > maxR && !spotted) return false;
  if (!firing && !spotted && d > occludedCutoff) {
    if (!world.col.clear(world.eye(viewer), world.center(target))) return false;
  }
  return true;
}

function playerStateSame(a: NetPlayerState, b: NetPlayerState): boolean {
  return (
    a.alive === b.alive &&
    a.team === b.team &&
    a.role === b.role &&
    a.loadout === b.loadout &&
    a.cloaked === b.cloaked &&
    a.firing === b.firing &&
    a.health === b.health &&
    a.armour === b.armour &&
    a.shield === b.shield &&
    a.weapon === b.weapon &&
    a.vehicle === b.vehicle &&
    a.seat === b.seat &&
    a.dropPod === b.dropPod &&
    Math.abs(a.x - b.x) < 0.015 &&
    Math.abs(a.y - b.y) < 0.015 &&
    Math.abs(a.z - b.z) < 0.015 &&
    Math.abs(a.yaw - b.yaw) < 0.008 &&
    Math.abs(a.pitch - b.pitch) < 0.008
  );
}

/** Build a delta-compressed, interest-culled snapshot for one client. */
export function buildSnapshot(
  world: World,
  viewerId: number,
  lastInputSeq: number,
  base: Map<number, NetPlayerState> | null,
  baseTick: number,
  events: GameEvent[] = [],
): { snapshot: Snapshot; nextBaseline: Map<number, NetPlayerState> } {
  const viewer = world.players[viewerId] ?? null;
  const players: NetPlayerState[] = [];
  const nextBaseline = new Map<number, NetPlayerState>();
  const removedPlayerIds: number[] = [];

  for (const p of world.players) {
    if (!shouldSendPlayer(world, viewer, p)) {
      if (base?.has(p.id)) removedPlayerIds.push(p.id);
      continue;
    }
    const st = extractPlayerState(p, world.time);
    nextBaseline.set(p.id, st);
    const prev = base?.get(p.id);
    // Always transmit local player on delta snapshots so client reconciliation runs cleanly.
    if (!prev || p.id === viewerId || !playerStateSame(prev, st)) {
      players.push(st);
    }
  }

  const vehicles: NetVehicleState[] = world.vehicles
    .filter((v) => !v.dead)
    .map((v) => ({
      id: v.id,
      kind: v.kind,
      team: v.team,
      deployed: v.deployed,
      onGround: v.onGround,
      x: v.pos.x,
      y: v.pos.y,
      z: v.pos.z,
      yaw: v.yaw,
      pitch: v.pitch,
      roll: v.roll,
      gunYaw: v.gunYaw,
      health: Math.max(0, Math.min(65535, Math.round(v.health))),
      driver: v.driver,
      gunner: v.gunner,
    }));

  const projectiles: NetProjectileState[] = world.projectiles
    .filter((pr) => !pr.dead && (!viewer || dist(viewer.pos, pr.pos) < 160))
    .slice(0, 64)
    .map((pr) => ({
      id: pr.id,
      kind: pr.kind,
      team: pr.team,
      x: pr.pos.x,
      y: pr.pos.y,
      z: pr.pos.z,
      vx: pr.vel.x,
      vy: pr.vel.y,
      vz: pr.vel.z,
    }));

  // Interest-filter events so cloaked enemy fire/positions never leak through discrete events.
  const filteredEvents = viewer
    ? events.filter((e) => {
        if (e.type === 'fire' || e.type === 'tracer') {
          const actor = world.players[e.p];
          return !actor || actor.id === viewer.id || actor.team === viewer.team || actor.cloakT <= 0;
        }
        if (e.type === 'ping') return e.ping.team === viewer.team;
        return true;
      })
    : events;

  const snapshot: Snapshot = {
    tick: world.tick,
    baseTick,
    lastInputSeq,
    score: [world.score[0], world.score[1]],
    timeLeft: Math.max(0, world.timeLeft()),
    over: world.over,
    winner: world.winner,
    players,
    removedPlayerIds,
    vehicles,
    projectiles,
    events: filteredEvents,
  };
  return { snapshot, nextBaseline };
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Encode a binary delta Snapshot via DataView. */
export function encodeSnapshot(snap: Snapshot): Uint8Array {
  const evBytes = snap.events.length ? enc.encode(JSON.stringify(snap.events)) : null;
  const headerLen = 25;
  const pLen = snap.players.length * 25;
  const rmLen = snap.removedPlayerIds.length;
  const vLen = snap.vehicles.length * 21;
  const prLen = snap.projectiles.length * 15;
  const evLen = 2 + (evBytes ? evBytes.byteLength : 0);
  const total = headerLen + pLen + rmLen + vLen + prLen + evLen;

  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  let off = 0;

  dv.setUint8(off++, MSG_SNAPSHOT);
  dv.setUint32(off, snap.tick >>> 0, true); off += 4;
  dv.setUint32(off, snap.baseTick >>> 0, true); off += 4;
  dv.setUint32(off, snap.lastInputSeq >>> 0, true); off += 4;
  dv.setUint16(off, clamp(snap.score[0], 0, 65535), true); off += 2;
  dv.setUint16(off, clamp(snap.score[1], 0, 65535), true); off += 2;
  dv.setUint16(off, clamp(Math.round(snap.timeLeft * 10), 0, 65535), true); off += 2;
  const wBits = snap.winner === 0 ? 1 : snap.winner === 1 ? 2 : 0;
  dv.setUint8(off++, (snap.over ? 1 : 0) | (wBits << 1));
  dv.setUint8(off++, snap.players.length);
  dv.setUint8(off++, snap.removedPlayerIds.length);
  dv.setUint8(off++, snap.vehicles.length);
  dv.setUint8(off++, snap.projectiles.length);
  dv.setUint8(off++, 0); // reserved

  for (const p of snap.players) {
    dv.setUint8(off++, p.id & 0xff);
    const meta =
      (p.team & 1) |
      ((p.role & 3) << 1) |
      ((p.loadout & 1) << 3) |
      ((p.alive ? 1 : 0) << 4) |
      ((p.onGround ? 1 : 0) << 5) |
      ((p.cloaked ? 1 : 0) << 6) |
      ((p.firing ? 1 : 0) << 7);
    dv.setUint8(off++, meta);
    dv.setInt16(off, i16(p.x, 100), true); off += 2;
    dv.setInt16(off, i16(p.y, 100), true); off += 2;
    dv.setInt16(off, i16(p.z, 100), true); off += 2;
    dv.setInt16(off, i16(p.vx, 50), true); off += 2;
    dv.setInt16(off, i16(p.vy, 50), true); off += 2;
    dv.setInt16(off, i16(p.vz, 50), true); off += 2;
    dv.setInt16(off, angleToI16(p.yaw), true); off += 2;
    dv.setInt16(off, i16(p.pitch, 10000), true); off += 2;
    dv.setUint8(off++, p.health & 0xff);
    dv.setUint8(off++, p.armour & 0xff);
    dv.setUint8(off++, p.shield & 0xff);
    dv.setUint8(off++, p.weapon & 0xff);
    dv.setUint8(off++, clamp(Math.round(p.height * 100), 0, 255));
    dv.setInt8(off++, p.vehicle >= 0 ? clamp(p.vehicle & 0x7f, 0, 127) : -1);
    const f2 = (p.seat & 1) | ((p.dropPod ? 1 : 0) << 1) | ((p.sliding ? 1 : 0) << 2) | ((p.dodging ? 1 : 0) << 3);
    dv.setUint8(off++, f2);
  }

  for (const id of snap.removedPlayerIds) dv.setUint8(off++, id & 0xff);

  for (const v of snap.vehicles) {
    dv.setUint16(off, v.id & 0xffff, true); off += 2;
    const ki = Math.max(0, VEH_KINDS.indexOf(v.kind));
    const tBits = v.team === 0 ? 1 : v.team === 1 ? 2 : 0;
    dv.setUint8(off++, (ki & 7) | (tBits << 3) | ((v.deployed ? 1 : 0) << 5) | ((v.onGround ? 1 : 0) << 6));
    dv.setInt16(off, i16(v.x, 100), true); off += 2;
    dv.setInt16(off, i16(v.y, 100), true); off += 2;
    dv.setInt16(off, i16(v.z, 100), true); off += 2;
    dv.setInt16(off, angleToI16(v.yaw), true); off += 2;
    dv.setInt16(off, i16(v.pitch, 1000), true); off += 2;
    dv.setInt16(off, i16(v.roll, 1000), true); off += 2;
    dv.setInt16(off, angleToI16(v.gunYaw), true); off += 2;
    dv.setUint16(off, clamp(v.health, 0, 65535), true); off += 2;
    dv.setInt8(off++, v.driver >= 0 ? clamp(v.driver, -127, 127) : -1);
    dv.setInt8(off++, v.gunner >= 0 ? clamp(v.gunner, -127, 127) : -1);
  }
  // Wait: verify exact vehicle byte stride: 2+1+2+2+2+2+2+2+2+2+1+1 = 21 bytes! Let's check allocation!
  // We allocated 19 above -> fix immediately in a clean Uint8Array slice (or allocate 21!).
  for (const pr of snap.projectiles) {
    dv.setUint16(off, pr.id & 0xffff, true); off += 2;
    const ki = Math.max(0, PROJ_KINDS.indexOf(pr.kind));
    dv.setUint8(off++, (ki & 0x0f) | (((pr.team >= 0 ? pr.team : 2) & 0x03) << 4));
    dv.setInt16(off, i16(pr.x, 100), true); off += 2;
    dv.setInt16(off, i16(pr.y, 100), true); off += 2;
    dv.setInt16(off, i16(pr.z, 100), true); off += 2;
    dv.setInt16(off, i16(pr.vx, 50), true); off += 2;
    dv.setInt16(off, i16(pr.vy, 50), true); off += 2;
    dv.setInt16(off, i16(pr.vz, 50), true); off += 2;
  }

  const outBytes = evBytes ? evBytes.byteLength : 0;
  dv.setUint16(off, outBytes, true); off += 2;
  if (evBytes) new Uint8Array(buf, off, outBytes).set(evBytes);
  return new Uint8Array(buf);
}

export function decodeSnapshot(bytes: Uint8Array): Snapshot | null {
  if (bytes.byteLength < 25 || bytes[0] !== MSG_SNAPSHOT) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 1;
  const tick = dv.getUint32(off, true); off += 4;
  const baseTick = dv.getUint32(off, true); off += 4;
  const lastInputSeq = dv.getUint32(off, true); off += 4;
  const score0 = dv.getUint16(off, true); off += 2;
  const score1 = dv.getUint16(off, true); off += 2;
  const timeLeft = dv.getUint16(off, true) / 10; off += 2;
  const flags = dv.getUint8(off++);
  const over = (flags & 1) !== 0;
  const wBits = (flags >> 1) & 3;
  const winner = wBits === 1 ? 0 : wBits === 2 ? 1 : -1;
  const pCount = dv.getUint8(off++);
  const rmCount = dv.getUint8(off++);
  const vCount = dv.getUint8(off++);
  const prCount = dv.getUint8(off++);
  off++; // reserved

  const players: NetPlayerState[] = [];
  for (let i = 0; i < pCount; i++) {
    const id = dv.getUint8(off++);
    const meta = dv.getUint8(off++);
    const x = f16(dv.getInt16(off, true), 100); off += 2;
    const y = f16(dv.getInt16(off, true), 100); off += 2;
    const z = f16(dv.getInt16(off, true), 100); off += 2;
    const vx = f16(dv.getInt16(off, true), 50); off += 2;
    const vy = f16(dv.getInt16(off, true), 50); off += 2;
    const vz = f16(dv.getInt16(off, true), 50); off += 2;
    const yaw = i16ToAngle(dv.getInt16(off, true)); off += 2;
    const pitch = f16(dv.getInt16(off, true), 10000); off += 2;
    const health = dv.getUint8(off++);
    const armour = dv.getUint8(off++);
    const shield = dv.getUint8(off++);
    const weapon = dv.getUint8(off++);
    const height = dv.getUint8(off++) / 100;
    const vehicle = dv.getInt8(off++);
    const f2 = dv.getUint8(off++);
    players.push({
      id,
      team: meta & 1,
      role: (meta >> 1) & 3,
      loadout: (meta >> 3) & 1,
      alive: (meta & (1 << 4)) !== 0,
      onGround: (meta & (1 << 5)) !== 0,
      cloaked: (meta & (1 << 6)) !== 0,
      firing: (meta & (1 << 7)) !== 0,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      yaw,
      pitch,
      health,
      armour,
      shield,
      weapon,
      height,
      vehicle,
      seat: f2 & 1,
      dropPod: (f2 & (1 << 1)) !== 0,
      sliding: (f2 & (1 << 2)) !== 0,
      dodging: (f2 & (1 << 3)) !== 0,
    });
  }

  const removedPlayerIds: number[] = [];
  for (let i = 0; i < rmCount; i++) removedPlayerIds.push(dv.getUint8(off++));

  const vehicles: NetVehicleState[] = [];
  for (let i = 0; i < vCount; i++) {
    const id = dv.getUint16(off, true); off += 2;
    const meta = dv.getUint8(off++);
    const kind = VEH_KINDS[meta & 7] ?? 'bike';
    const tBits = (meta >> 3) & 3;
    const team = tBits === 1 ? 0 : tBits === 2 ? 1 : -1;
    const x = f16(dv.getInt16(off, true), 100); off += 2;
    const y = f16(dv.getInt16(off, true), 100); off += 2;
    const z = f16(dv.getInt16(off, true), 100); off += 2;
    const yaw = i16ToAngle(dv.getInt16(off, true)); off += 2;
    const pitch = f16(dv.getInt16(off, true), 1000); off += 2;
    const roll = f16(dv.getInt16(off, true), 1000); off += 2;
    const gunYaw = i16ToAngle(dv.getInt16(off, true)); off += 2;
    const health = dv.getUint16(off, true); off += 2;
    const driver = dv.getInt8(off++);
    const gunner = dv.getInt8(off++);
    vehicles.push({
      id,
      kind,
      team,
      deployed: (meta & (1 << 5)) !== 0,
      onGround: (meta & (1 << 6)) !== 0,
      x,
      y,
      z,
      yaw,
      pitch,
      roll,
      gunYaw,
      health,
      driver,
      gunner,
    });
  }

  const projectiles: NetProjectileState[] = [];
  for (let i = 0; i < prCount; i++) {
    const id = dv.getUint16(off, true); off += 2;
    const meta = dv.getUint8(off++);
    const kind = PROJ_KINDS[meta & 0x0f] ?? 'rocket';
    const tRaw = (meta >> 4) & 3;
    const team = tRaw === 2 ? -1 : tRaw;
    const x = f16(dv.getInt16(off, true), 100); off += 2;
    const y = f16(dv.getInt16(off, true), 100); off += 2;
    const z = f16(dv.getInt16(off, true), 100); off += 2;
    const vx = f16(dv.getInt16(off, true), 50); off += 2;
    const vy = f16(dv.getInt16(off, true), 50); off += 2;
    const vz = f16(dv.getInt16(off, true), 50); off += 2;
    projectiles.push({ id, kind, team, x, y, z, vx, vy, vz });
  }

  let events: GameEvent[] = [];
  const evLen = dv.getUint16(off, true); off += 2;
  if (evLen > 0 && off + evLen <= bytes.byteLength) {
    try {
      events = JSON.parse(dec.decode(bytes.subarray(off, off + evLen))) as GameEvent[];
    } catch {
      events = [];
    }
  }

  return {
    tick,
    baseTick,
    lastInputSeq,
    score: [score0, score1],
    timeLeft,
    over,
    winner,
    players,
    removedPlayerIds,
    vehicles,
    projectiles,
    events,
  };
}

export type ControlMessage =
  | { type: 'welcome'; playerId: number; team: number; map: string; seed: number; teamSize: number; tickRate: number; token: string; voteOptions: string[] }
  | { type: 'join'; name: string; role?: number; loadout?: number; partyCode?: string; token?: string }
  | { type: 'loadout'; role: number; loadout: number }
  | { type: 'vote'; map: string }
  | { type: 'lobby'; map: string; secondsLeft: number; options: string[]; votes: Record<string, number> }
  | { type: 'roundStart'; map: string; seed: number; teamSize: number; tick: number; playerId: number; team: number }
  | { type: 'ping'; t: number }
  | { type: 'pong'; t: number; serverTick: number }
  | { type: 'roster'; players: { id: number; name: string; team: number; bot: boolean; squad: number }[] }
  | { type: 'error'; reason: string };

export function encodeControl(msg: ControlMessage): Uint8Array {
  const body = enc.encode(JSON.stringify(msg));
  const out = new Uint8Array(1 + body.byteLength);
  out[0] = MSG_CONTROL;
  out.set(body, 1);
  return out;
}

export function decodeControl(bytes: Uint8Array): ControlMessage | null {
  if (bytes.byteLength < 2 || bytes[0] !== MSG_CONTROL) return null;
  try {
    return JSON.parse(dec.decode(bytes.subarray(1))) as ControlMessage;
  } catch {
    return null;
  }
}
