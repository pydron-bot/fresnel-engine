// Authoritative Netcode Client (Phase 5):
// - Compact binary input streaming (20 bytes/tick)
// - Local client-side prediction + server reconciliation ring buffer
// - ~100 ms buffered entity interpolation for remote players & vehicles
// - Live role/loadout switching, post-match map vote, and reconnect tokens

import { lerp, wrapAngle } from '../sim/math.ts';
import { accelerate, Collider, CROUCH_HEIGHT, HEIGHT, MOVE } from '../sim/physics.ts';
import type { Input, World } from '../sim/world.ts';
import {
  decodeControl,
  decodeSnapshot,
  encodeControl,
  encodeInput,
  type ControlMessage,
  type NetPlayerState,
  type Snapshot,
} from './protocol.ts';

export interface InterpEntry {
  timeSec: number;
  tick: number;
  players: Map<number, NetPlayerState>;
  vehicles: Snapshot['vehicles'];
}

export interface NetStats {
  connected: boolean;
  rttMs: number;
  interpDelayMs: number;
  bytesInPerSec: number;
  bytesOutPerSec: number;
  reconciliations: number;
  lastErrorM: number;
  pendingInputs: number;
}

export class AuthNetClient {
  playerId = -1;
  team = -1;
  token: string | null = null;
  tickRate = 60;
  voteOptions: string[] = [];
  lobby: { map: string; secondsLeft: number; options: string[]; votes: Record<string, number> } | null = null;
  roster: { id: number; name: string; team: number; bot: boolean; squad: number }[] = [];
  lastAckTick = 0;
  private seq = 0;
  private pending: { seq: number; input: Input; dt: number }[] = [];
  private snapshots: InterpEntry[] = [];
  private knownPlayers = new Map<number, NetPlayerState>();
  private clockSec = 0;
  private lastSnapTimeSec = 0;
  private interpDelaySec = 0.1; // 100 ms interpolation buffer
  private rttMs = 0;
  private bytesInWin = 0;
  private bytesOutWin = 0;
  private winStart = 0;
  private bytesInPerSec = 0;
  private bytesOutPerSec = 0;
  private reconciliations = 0;
  private lastErrorM = 0;
  onWelcome?: (msg: Extract<ControlMessage, { type: 'welcome' }>) => void;
  onRoundStart?: (msg: Extract<ControlMessage, { type: 'roundStart' }>) => void;
  onLobby?: (msg: Extract<ControlMessage, { type: 'lobby' }>) => void;
  onEvents?: (events: Snapshot['events']) => void;
  onError?: (reason: string) => void;

  private sendBytes: (bytes: Uint8Array) => void;

  constructor(sendBytes: (bytes: Uint8Array) => void) {
    this.sendBytes = sendBytes;
  }

  join(name: string, opts: { role?: number; loadout?: number; partyCode?: string; token?: string } = {}): void {
    const out = encodeControl({
      type: 'join',
      name,
      role: opts.role,
      loadout: opts.loadout,
      partyCode: opts.partyCode,
      token: opts.token ?? this.token ?? undefined,
    });
    this.sendBytes(out);
    this.bytesOutWin += out.byteLength;
  }

  switchRole(role: number, loadout = 0): void {
    const out = encodeControl({ type: 'loadout', role, loadout });
    this.sendBytes(out);
    this.bytesOutWin += out.byteLength;
  }

  voteMap(map: string): void {
    const out = encodeControl({ type: 'vote', map });
    this.sendBytes(out);
    this.bytesOutWin += out.byteLength;
  }

  sendPing(nowMs = performance.now()): void {
    const out = encodeControl({ type: 'ping', t: nowMs });
    this.sendBytes(out);
    this.bytesOutWin += out.byteLength;
  }

  /** Advance local clock & send binary input packet with client-side prediction. */
  sendInput(input: Input, dt: number, predictWorld?: World): void {
    this.clockSec += dt;
    this.rollWindow();
    const seq = ++this.seq;
    const pkt = encodeInput({ seq, ackTick: this.lastAckTick, input });
    this.sendBytes(pkt);
    this.bytesOutWin += pkt.byteLength;
    this.pending.push({ seq, input, dt });
    if (this.pending.length > 64) this.pending.shift();
    if (predictWorld && this.playerId >= 0) {
      const me = predictWorld.players[this.playerId];
      if (me && me.alive && me.vehicle < 0 && me.dropPodT <= 0) {
        this.predictStep(predictWorld.col, me, input, dt);
      }
    }
  }

  /** Lightweight shared-collider movement prediction for instant <1-frame feel. */
  private predictStep(
    col: Collider,
    p: { pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number }; yaw: number; onGround: boolean; height: number; ads: number; slideT: number },
    inp: Input,
    dt: number,
  ): void {
    p.yaw = inp.yaw;
    p.height = inp.crouch || p.slideT > 0 ? CROUCH_HEIGHT : HEIGHT;
    const sy = Math.sin(p.yaw);
    const cy = Math.cos(p.yaw);
    let mx = inp.mx;
    let mz = inp.mz;
    const m = Math.hypot(mx, mz);
    if (m > 1) {
      mx /= m;
      mz /= m;
    }
    const speed = (p.height < HEIGHT && p.slideT <= 0 ? MOVE.crouchSpeed : MOVE.run) * (1 - 0.35 * p.ads);
    accelerate(p as never, (-sy * mz + cy * mx) * speed, (-cy * mz - sy * mx) * speed, dt, p.slideT > 0 && p.onGround);
    if (inp.jump && p.onGround) {
      p.vel.y = MOVE.jump;
      p.onGround = false;
    }
    if (!p.onGround) p.vel.y -= MOVE.gravity * dt;
    col.move(p as never, dt);
  }

  /** Consume an incoming binary packet from the server. */
  receive(bytes: Uint8Array, localWorld?: World, nowMs = performance.now()): void {
    this.bytesInWin += bytes.byteLength;
    const snap = decodeSnapshot(bytes);
    if (snap) {
      this.applySnapshot(snap, localWorld);
      return;
    }
    const ctrl = decodeControl(bytes);
    if (!ctrl) return;
    if (ctrl.type === 'welcome') {
      this.playerId = ctrl.playerId;
      this.team = ctrl.team;
      this.token = ctrl.token;
      this.tickRate = ctrl.tickRate;
      this.voteOptions = ctrl.voteOptions;
      this.newRound();
      this.onWelcome?.(ctrl);
    } else if (ctrl.type === 'roundStart') {
      // The frame can be another one: a new round deals the slots again.
      this.playerId = ctrl.playerId;
      this.team = ctrl.team;
      this.newRound();
      this.onRoundStart?.(ctrl);
    } else if (ctrl.type === 'lobby') {
      this.lobby = { map: ctrl.map, secondsLeft: ctrl.secondsLeft, options: ctrl.options, votes: ctrl.votes };
      this.onLobby?.(ctrl);
    } else if (ctrl.type === 'roster') {
      this.roster = ctrl.players;
    } else if (ctrl.type === 'pong') {
      this.rttMs = Math.max(0, Math.round(nowMs - ctrl.t));
    } else if (ctrl.type === 'error') {
      this.onError?.(ctrl.reason);
    }
  }

  /** Nothing from the last round (or the last connection) holds in this one; its ticks count from 0 again. */
  private newRound(): void {
    this.lobby = null;
    this.pending = [];
    this.snapshots = [];
    this.knownPlayers.clear();
    this.lastAckTick = 0;
  }

  private applySnapshot(snap: Snapshot, localWorld?: World): void {
    this.lastAckTick = Math.max(this.lastAckTick, snap.tick);
    const snapTime = this.clockSec;
    this.lastSnapTimeSec = snapTime;

    // Reconstruct full known map from delta snapshot + interest-culled removals.
    if (snap.baseTick === 0) this.knownPlayers.clear();
    for (const id of snap.removedPlayerIds) this.knownPlayers.delete(id);
    for (const p of snap.players) this.knownPlayers.set(p.id, p);

    const cloned = new Map<number, NetPlayerState>();
    for (const [id, st] of this.knownPlayers) cloned.set(id, { ...st });
    this.snapshots.push({ timeSec: snapTime, tick: snap.tick, players: cloned, vehicles: snap.vehicles });
    while (this.snapshots.length > 24) this.snapshots.shift();

    if (localWorld) {
      localWorld.score[0] = snap.score[0];
      localWorld.score[1] = snap.score[1];
      localWorld.over = snap.over;
      localWorld.winner = snap.winner;
      // Reconcile local player strictly against authoritative server state.
      const authMe = this.knownPlayers.get(this.playerId);
      const localMe = localWorld.players[this.playerId];
      if (authMe && localMe) {
        this.pending = this.pending.filter((item) => item.seq > snap.lastInputSeq);
        const err = Math.hypot(localMe.pos.x - authMe.x, localMe.pos.y - authMe.y, localMe.pos.z - authMe.z);
        this.lastErrorM = err;
        localMe.health = authMe.health;
        localMe.armour = authMe.armour;
        localMe.shield = authMe.shield;
        localMe.alive = authMe.alive;
        localMe.role = authMe.role;
        localMe.loadout = authMe.loadout;
        localMe.weapon = authMe.weapon;
        localMe.vehicle = authMe.vehicle;
        localMe.seat = authMe.seat;
        localMe.dropPodT = authMe.dropPod ? 1 : 0;
        if (err > 0.08 && authMe.alive && authMe.vehicle < 0 && !authMe.dropPod) {
          this.reconciliations++;
          localMe.pos.x = authMe.x;
          localMe.pos.y = authMe.y;
          localMe.pos.z = authMe.z;
          localMe.vel.x = authMe.vx;
          localMe.vel.y = authMe.vy;
          localMe.vel.z = authMe.vz;
          localMe.onGround = authMe.onGround;
          localMe.height = authMe.height;
          for (const rem of this.pending) {
            this.predictStep(localWorld.col, localMe, rem.input, rem.dt);
          }
        } else if (!authMe.alive || err > 1.8) {
          localMe.pos.x = authMe.x;
          localMe.pos.y = authMe.y;
          localMe.pos.z = authMe.z;
          localMe.vel.x = authMe.vx;
          localMe.vel.y = authMe.vy;
          localMe.vel.z = authMe.vz;
        }
      }
      // Hide any enemy culled out by server interest management (no stale ghost ESP!).
      for (const p of localWorld.players) {
        if (p.id === this.playerId) continue;
        if (!this.knownPlayers.has(p.id) && p.team !== this.team) {
          p.alive = false;
        }
      }
    }

    if (snap.events.length) this.onEvents?.(snap.events);
  }

  /** Apply ~100 ms buffered entity interpolation for all remote players & vehicles. */
  applyInterpolation(localWorld: World): void {
    if (!this.snapshots.length) return;
    const renderTime = Math.min(this.lastSnapTimeSec, this.clockSec - this.interpDelaySec);
    let a = this.snapshots[0];
    let b = this.snapshots[this.snapshots.length - 1];
    for (let i = 0; i < this.snapshots.length - 1; i++) {
      if (this.snapshots[i].timeSec <= renderTime && this.snapshots[i + 1].timeSec >= renderTime) {
        a = this.snapshots[i];
        b = this.snapshots[i + 1];
        break;
      }
    }
    const span = Math.max(1e-4, b.timeSec - a.timeSec);
    const t = Math.max(0, Math.min(1, (renderTime - a.timeSec) / span));

    for (const [id, sb] of b.players) {
      if (id === this.playerId) continue;
      const p = localWorld.players[id];
      if (!p) continue;
      const sa = a.players.get(id) ?? sb;
      p.prevPos.x = p.pos.x;
      p.prevPos.y = p.pos.y;
      p.prevPos.z = p.pos.z;
      p.pos.x = lerp(sa.x, sb.x, t);
      p.pos.y = lerp(sa.y, sb.y, t);
      p.pos.z = lerp(sa.z, sb.z, t);
      p.vel.x = lerp(sa.vx, sb.vx, t);
      p.vel.y = lerp(sa.vy, sb.vy, t);
      p.vel.z = lerp(sa.vz, sb.vz, t);
      p.yaw = sa.yaw + wrapAngle(sb.yaw - sa.yaw) * t;
      p.pitch = lerp(sa.pitch, sb.pitch, t);
      p.alive = sb.alive;
      p.onGround = sb.onGround;
      p.health = sb.health;
      p.armour = sb.armour;
      p.shield = sb.shield;
      p.weapon = sb.weapon;
      p.height = sb.height;
      p.vehicle = sb.vehicle;
      p.seat = sb.seat;
      p.cloakT = sb.cloaked ? 1 : 0;
      p.dropPodT = sb.dropPod ? 1 : 0;
    }

    for (const vb of b.vehicles) {
      const v = localWorld.vehicleById(vb.id);
      if (!v) continue;
      const va = a.vehicles.find((x) => x.id === vb.id) ?? vb;
      v.prevPos.x = v.pos.x;
      v.prevPos.y = v.pos.y;
      v.prevPos.z = v.pos.z;
      v.prevYaw = v.yaw;
      v.pos.x = lerp(va.x, vb.x, t);
      v.pos.y = lerp(va.y, vb.y, t);
      v.pos.z = lerp(va.z, vb.z, t);
      v.yaw = va.yaw + wrapAngle(vb.yaw - va.yaw) * t;
      v.pitch = lerp(va.pitch, vb.pitch, t);
      v.roll = lerp(va.roll, vb.roll, t);
      v.gunYaw = va.gunYaw + wrapAngle(vb.gunYaw - va.gunYaw) * t;
      v.health = vb.health;
      v.deployed = vb.deployed;
      v.driver = vb.driver;
      v.gunner = vb.gunner;
    }
  }

  private rollWindow(): void {
    if (this.clockSec - this.winStart >= 1.0) {
      const dur = Math.max(0.01, this.clockSec - this.winStart);
      this.bytesInPerSec = Math.round(this.bytesInWin / dur);
      this.bytesOutPerSec = Math.round(this.bytesOutWin / dur);
      this.bytesInWin = 0;
      this.bytesOutWin = 0;
      this.winStart = this.clockSec;
    }
  }

  stats(): NetStats {
    return {
      connected: this.playerId >= 0,
      rttMs: this.rttMs,
      interpDelayMs: Math.round(this.interpDelaySec * 1000),
      bytesInPerSec: this.bytesInPerSec,
      bytesOutPerSec: this.bytesOutPerSec,
      reconciliations: this.reconciliations,
      lastErrorM: Number(this.lastErrorM.toFixed(3)),
      pendingInputs: this.pending.length,
    };
  }
}
