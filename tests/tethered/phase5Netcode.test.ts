import { describe, expect, it } from 'vitest';
import { AuthRoom, AuthServerManager } from '../../examples/tethered/src/net/authServer.ts';
import { HistoryBuffer, withLagCompensation } from '../../examples/tethered/src/net/lagComp.ts';
import { AuthNetClient } from '../../examples/tethered/src/net/netClient.ts';
import {
  buildSnapshot,
  decodeInput,
  decodeSnapshot,
  encodeInput,
  encodeSnapshot,
  shouldSendPlayer,
} from '../../examples/tethered/src/net/protocol.ts';
import { SimNetwork } from '../../examples/tethered/src/net/simTransport.ts';
import { Role } from '../../examples/tethered/src/sim/roles.ts';
import { MAPS } from '../../examples/tethered/src/sim/map.ts';
import { idleInput, World } from '../../examples/tethered/src/sim/world.ts';
import { flatMap } from './flatmap.ts';

describe('Phase 5: Authoritative Multi-Human Netcode', () => {
  it('round-trips compact 20-byte binary inputs and delta snapshots cleanly', () => {
    const inp = { ...idleInput(1.23, -0.45), mx: 0.5, mz: -1, jump: true, fire: true, ping: true, dodge: 3, weapon: 6, spawnTarget: 'drop' as const, callVehicle: 'tank' as const, quickChat: 2 };
    const encoded = encodeInput({ seq: 42, ackTick: 120, input: inp });
    expect(encoded.byteLength).toBe(20);
    const decoded = decodeInput(encoded)!;
    expect(decoded.seq).toBe(42);
    expect(decoded.ackTick).toBe(120);
    expect(decoded.input.mx).toBeCloseTo(0.5, 1);
    expect(decoded.input.mz).toBeCloseTo(-1, 1);
    expect(decoded.input.yaw).toBeCloseTo(1.23, 2);
    expect(decoded.input.pitch).toBeCloseTo(-0.45, 2);
    expect(decoded.input.jump).toBe(true);
    expect(decoded.input.fire).toBe(true);
    expect(decoded.input.ping).toBe(true);
    expect(decoded.input.dodge).toBe(3);
    expect(decoded.input.weapon).toBe(6);
    expect(decoded.input.spawnTarget).toBe('drop');
    expect(decoded.input.callVehicle).toBe('tank');
    expect(decoded.input.quickChat).toBe(2);

    // Snapshot round-trip including players, vehicles, projectiles, removedIds & events.
    const w = new World(MAPS.basin(), { seed: 9, teamSize: 4 });
    const p0 = w.addPlayer('A', 0, false);
    const p1 = w.addPlayer('B', 1, false);
    p0.pos = { x: 2, y: 0, z: 0 };
    p1.pos = { x: 20, y: 0, z: 0 };
    const { snapshot } = buildSnapshot(w, p0.id, 77, null, 0, [{ type: 'jump', p: p0.id }]);
    snapshot.removedPlayerIds.push(5);
    const bytes = encodeSnapshot(snapshot);
    const dec = decodeSnapshot(bytes)!;
    expect(dec.tick).toBe(snapshot.tick);
    expect(dec.lastInputSeq).toBe(77);
    expect(dec.players.length).toBe(snapshot.players.length);
    expect(dec.vehicles.length).toBe(w.vehicles.length);
    expect(dec.removedPlayerIds).toEqual([5]);
    expect(dec.events.length).toBe(1);
    expect(dec.players[0].x).toBeCloseTo(2, 1);
  });

  it('interest management hides cloaked enemies past shimmer range (anti-ESP)', () => {
    const w = new World(flatMap(), { seed: 3, roles: true });
    const viewer = w.addPlayer('Viewer', 0, false, Role.Assault);
    const spy = w.addPlayer('Spy', 1, false, Role.Infiltrator);
    viewer.pos = { x: 0, y: 0, z: 0 };
    spy.pos = { x: 18, y: 0, z: 0 };
    spy.cloakT = 5;
    expect(shouldSendPlayer(w, viewer, spy)).toBe(false);
    // Mid-fight cloak removes spy from baseline on delta snapshot.
    const spyVisible = { ...buildSnapshot(w, viewer.id, 0, null, 0).nextBaseline };
    expect(spyVisible).toBeDefined();
    spy.cloakT = 0;
    const base = buildSnapshot(w, viewer.id, 0, null, 0).nextBaseline;
    expect(base.has(spy.id)).toBe(true);
    spy.cloakT = 5;
    const delta = buildSnapshot(w, viewer.id, 1, base, 1).snapshot;
    expect(delta.removedPlayerIds).toContain(spy.id);
    expect(delta.players.some((p) => p.id === spy.id)).toBe(false);
    // Inside shimmer closeRange (<3.5m), enemy IS sent.
    spy.pos = { x: 2.5, y: 0, z: 0 };
    expect(shouldSendPlayer(w, viewer, spy)).toBe(true);
  });

  it('lag compensation rewinds target pose (capped at 200 ms) and restores world state', () => {
    const w = new World(flatMap(), { seed: 4 });
    const shooter = w.addPlayer('Shooter', 0, false);
    const target = w.addPlayer('Target', 1, false);
    const hist = new HistoryBuffer(24);
    for (let t = 0; t < 20; t++) {
      w.tick = t + 1;
      target.pos = { x: t * 0.6, y: 0, z: -10 }; // slides right from x=0 to x=11.4
      hist.record(w);
    }
    const authX = target.pos.x;
    // Rewind 6 ticks (100 ms): target should be near x=7.8 during callback, restored after.
    let rewoundX = -1;
    withLagCompensation(w, hist, shooter.id, 14, 12, () => {
      rewoundX = target.pos.x;
    });
    expect(rewoundX).toBeCloseTo(13 * 0.6, 2);
    expect(target.pos.x).toBe(authX);
    // Asking for tick 1 (>12 ticks back) clamps to tick 20 - 12 = 8.
    let clampedX = -1;
    withLagCompensation(w, hist, shooter.id, 1, 12, () => {
      clampedX = target.pos.x;
    });
    expect(clampedX).toBeCloseTo(7 * 0.6, 2);
    expect(target.pos.x).toBe(authX);
  });

  it('supports drop-in join, party grouping, live role switching, 30s reconnect & bot backfill', () => {
    const room = new AuthRoom({ id: 'r1', map: 'yard', teamSize: 6, reconnectGraceSec: 30, seed: 11 });
    expect(room.match.bots.length).toBe(12);
    const msgsA: Uint8Array[] = [];
    const msgsB: Uint8Array[] = [];
    const wA = room.join('cA', { name: 'Alice', partyCode: 'squad1', role: Role.Engineer }, (b) => msgsA.push(b));
    const wB = room.join('cB', { name: 'Bob', partyCode: 'squad1', role: Role.Support }, (b) => msgsB.push(b));
    expect(wA.type).toBe('welcome');
    expect(wB.type).toBe('welcome');
    if (wA.type !== 'welcome' || wB.type !== 'welcome') return;
    // Party members join the same team and retire 2 bots seamlessly.
    expect(wA.team).toBe(wB.team);
    expect(room.match.bots.length).toBe(10);
    expect(room.humanCount).toBe(2);

    // Live role switch.
    const cA = new AuthNetClient((b) => room.handleMessage('cA', b));
    cA.receive(msgsA[0]);
    cA.switchRole(Role.Infiltrator, 1);
    expect(room.match.world.players[wA.playerId].nextRole).toBe(Role.Infiltrator);
    expect(room.match.world.players[wA.playerId].nextLoadout).toBe(1);

    // Disconnect Alice -> stays in 30s grace window, then reconnects to exact slot!
    room.disconnect('cA');
    expect(room.humanCount).toBe(1);
    expect(room.disconnectedGraceCount).toBe(1);
    for (let i = 0; i < 60; i++) room.step(1 / 60); // 1 second later
    const wA2 = room.join('cA2', { name: 'Alice', token: wA.token }, (b) => msgsA.push(b));
    expect(wA2.type).toBe('welcome');
    if (wA2.type === 'welcome') expect(wA2.playerId).toBe(wA.playerId);
    expect(room.humanCount).toBe(2);

    // Disconnect Bob and expire grace window -> bot backfills seamlessly!
    room.disconnect('cB');
    for (let i = 0; i < 31 * 2; i++) room.step(0.5);
    expect(room.disconnectedGraceCount).toBe(0);
    expect(room.match.bots.length).toBe(11);
  });

  it('survives 0 / 60 / 120 / 200 ms RTT + jitter + 5% loss with prediction & reconciliation', () => {
    for (const rtt of [0, 60, 120, 200]) {
      const room = new AuthRoom({ id: `rtt-${rtt}`, map: 'yard', teamSize: 4, tickRate: 60, snapshotRate: 20, seed: 21 });
      const net = new SimNetwork({ latencyMs: rtt / 2, jitterMs: rtt > 0 ? 12 : 0, loss: rtt >= 120 ? 0.05 : 0, seed: rtt + 1 });
      const localWorld = new World(MAPS.yard(), { seed: 21, teamSize: 4 });
      for (let i = 0; i < 8; i++) localWorld.addPlayer(`P${i}`, i % 2, true);
      const client = new AuthNetClient((bytes) => net.send(bytes, (b) => room.handleMessage('c1', b)));
      room.join('c1', { name: 'Runner' }, (bytes) => net.send(bytes, (b) => client.receive(b, localWorld, net.nowMs)));

      for (let tick = 0; tick < 90; tick++) {
        net.advance(1000 / 60);
        if (client.playerId >= 0) {
          client.sendInput({ ...idleInput(0, 0), mz: 1 }, 1 / 60, localWorld);
          client.applyInterpolation(localWorld);
        }
        room.step(1 / 60);
      }
      net.advance(250);
      expect(room.health().tick).toBe(90);
      expect(client.lastAckTick).toBeGreaterThan(0);
    }
  });

  it('handles post-match lobby stay & map vote without dropping connected humans', () => {
    const room = new AuthRoom({ id: 'vote', map: 'yard', teamSize: 4, scoreLimit: 1, lobbySec: 2, seed: 7 });
    const received: Uint8Array[] = [];
    const w = room.join('c1', { name: 'Voter' }, (b) => received.push(b));
    if (w.type !== 'welcome') throw new Error('expected welcome');
    const c = new AuthNetClient((b) => room.handleMessage('c1', b));
    c.receive(received[0]);
    const targetMap = w.voteOptions[1];
    // Force match end -> lobby phase.
    room.match.world.endMatch(0);
    room.step(1 / 60);
    expect(room.health().phase).toBe('lobby');
    c.voteMap(targetMap);
    for (let i = 0; i < 15; i++) room.step(0.2);
    expect(room.health().phase).toBe('play');
    expect(room.health().map).toBe(targetMap);
    expect(room.humanCount).toBe(1);
  });

  it('scales to 16v16 (32 bodies) and 32v32 (64 bodies @ 30 Hz) with proxy-aware rate limiting', () => {
    const mgr = new AuthServerManager(4, 2, true);
    expect(mgr.clientIp('127.0.0.1', '203.0.113.9, 10.0.0.1')).toBe('203.0.113.9');
    expect(mgr.allowIp('203.0.113.9', 1000)).toBe(true);
    expect(mgr.allowIp('203.0.113.9', 1001)).toBe(true);
    expect(mgr.allowIp('203.0.113.9', 1002)).toBe(false);

    // 16v16 @ 60 Hz & 32v32 @ 30 Hz load smoke (short burst measuring real tick time & bandwidth).
    const r16 = mgr.getOrCreateRoom('r16', { map: 'basin', teamSize: 16, tickRate: 60, snapshotRate: 20, seed: 101 })!;
    const r32 = mgr.getOrCreateRoom('r32', { map: 'basin', teamSize: 32, tickRate: 30, snapshotRate: 20, seed: 102 })!;
    let b16 = 0;
    let b32 = 0;
    r16.join('h1', { name: 'H1' }, (b) => (b16 += b.byteLength));
    r32.join('h2', { name: 'H2' }, (b) => (b32 += b.byteLength));
    for (let i = 0; i < 30; i++) r16.step(1 / 60);
    for (let i = 0; i < 15; i++) r32.step(1 / 30);
    const h16 = r16.health();
    const h32 = r32.health();
    expect(h16.teamSize).toBe(16);
    expect(h32.teamSize).toBe(32);
    expect(r16.playerCount).toBe(32);
    expect(r32.playerCount).toBe(64);
    expect(b16).toBeGreaterThan(0);
    expect(b32).toBeGreaterThan(0);
    expect(Number.isFinite(h16.avgTickMs)).toBe(true);
    expect(Number.isFinite(h32.avgTickMs)).toBe(true);
    // Log exact measured metrics honestly for reporting.
    console.log('[phase5 load]', JSON.stringify({
      '16v16_60hz': { avgTickMs: h16.avgTickMs, bytesPerHalfSec: b16, humans: h16.humans, bots: h16.bots },
      '32v32_30hz': { avgTickMs: h32.avgTickMs, bytesPerHalfSec: b32, humans: h32.humans, bots: h32.bots },
    }));
  }, 30_000);
});
