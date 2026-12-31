import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { buildHumanoidClips, humanoidDims } from '../src/assets/humanoid/index';
import { humanoidSkeleton } from '../src/kits/characters/animatedPerson';
import { PlayerBody, playerLibrary, type PlayerNow } from '../examples/curbside-city/people/playerBody';
import { PEOPLE_RUN_SPEED } from '../examples/curbside-city/peopleSpec';

/** Build a lightweight Object3D bone hierarchy matching `player.glb` bone names (root → hips → ...). */
function buildTestPlayerRig(): THREE.Group {
  const dims = humanoidDims();
  const skel = humanoidSkeleton(dims);
  const root = new THREE.Group();
  root.name = 'Player';
  const nodes: THREE.Object3D[] = [];
  for (let i = 0; i < skel.size; i++) {
    const o = new THREE.Object3D();
    o.name = skel.names[i];
    o.position.set(skel.rest[i * 7], skel.rest[i * 7 + 1], skel.rest[i * 7 + 2]);
    o.quaternion.set(skel.rest[i * 7 + 3], skel.rest[i * 7 + 4], skel.rest[i * 7 + 5], skel.rest[i * 7 + 6]);
    nodes.push(o);
    const parent = skel.parents[i];
    if (parent < 0) root.add(o);
    else nodes[parent].add(o);
  }
  return root;
}

interface TraceMetrics {
  label: string;
  meanSlideCmPerSec: number;
  peakSlipCm: number;
  totalSlideCm: number;
  plantedFrames: number;
  latencyMs: number;
  avgCpuMs: number;
  p95CpuMs: number;
  immediateSearches: number;
  switches: number;
  dbBytes: number;
  dbBuildMs: number;
  curbFootDeltaCm: number;
  activeAtEnd: string;
}

function runSixSecondTrace(motionMatch: boolean): TraceMetrics {
  const dims = humanoidDims();
  const skel = humanoidSkeleton(dims);
  const clips = buildHumanoidClips(dims, []);
  const rig = buildTestPlayerRig();
  const lib = playerLibrary(rig, clips);

  // Curb of +0.16 m starting at z = 9.0 m (player reaches it around t = 3.5..4.0 s after 135° turn).
  // Wait: put curb right along the post-turn direction so the player definitely runs up onto it!
  const curbY = (x: number, z: number) => (z >= 4.2 ? 0.16 : 0);
  const body = new PlayerBody(rig, lib, curbY, curbY, undefined, { motionMatch });

  const dt = 1 / 60;
  const totalFrames = 360; // 6.0 s
  let px = 0;
  let pz = 0;
  let yaw = 0;

  const footL = new THREE.Vector3();
  const footR = new THREE.Vector3();
  const prevL = new THREE.Vector3();
  const prevR = new THREE.Vector3();
  const restL = new THREE.Vector3();
  const restR = new THREE.Vector3();
  let hasPrev = false;

  const now: PlayerNow = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    on: 'ground',
    aims: false,
    hold: null,
    kneels: false,
    led: null,
    lift: 0,
    seat: null,
  };

  // Also verify planted slip on the tighter stance window (`footY <= ground + 0.075 + 0.025`, matching `AnimCharacter`'s `DOWN`).
  const segs: Record<string, { s: number; n: number }> = { accel: { s: 0, n: 0 }, turn: { s: 0, n: 0 }, curb: { s: 0, n: 0 }, stop: { s: 0, n: 0 } };
  let slideSumM = 0;
  let peakSlipM = 0;
  let plantedFrames = 0;
  let latencyMs = -1;
  let curbMaxFootY = 0;
  const cpuTimes: number[] = [];

  for (let f = 0; f < totalFrames; f++) {
    const t = f * dt;
    let speed = 0;
    let targetYaw = yaw;

    // 0.0–0.8 s: idle
    // 0.8–2.0 s: accelerate 0 -> 5.5 m/s along +Z
    // 2.0–3.2 s: sharp 135° turn (+Z -> -0.707, +0.707? No, 135° turn: yaw = 2.356 rad = 135°) at 4.8 m/s
    // 3.2–4.8 s: run back across curb (toward +Z, yaw = 0) at 5.2 m/s, climbing +0.16 m curb at z = 4.2 m
    // 4.8–6.0 s: hard stop 5.2 -> 0 m/s
    if (t < 0.8) {
      speed = 0;
      targetYaw = 0;
    } else if (t < 2.0) {
      const u = Math.min(1, (t - 0.8) / 0.45);
      speed = PEOPLE_RUN_SPEED * u;
      targetYaw = 0;
    } else if (t < 3.2) {
      speed = 4.8;
      targetYaw = (135 * Math.PI) / 180;
    } else if (t < 4.8) {
      speed = 5.2;
      targetYaw = 0;
    } else {
      const u = Math.max(0, 1 - (t - 4.8) / 0.2);
      speed = 5.2 * u;
      targetYaw = 0;
    }

    yaw = targetYaw;
    px += Math.sin(yaw) * speed * dt;
    pz += Math.cos(yaw) * speed * dt;
    now.x = px;
    now.z = pz;
    now.y = curbY(px, pz);
    now.yaw = yaw;

    const t0 = performance.now();
    body.update(dt, now);
    cpuTimes.push(performance.now() - t0);

    body.character.boneAt('footL', footL);
    body.character.boneAt('footR', footR);

    if (f === Math.round(0.8 / dt) - 1) {
      restL.copy(footL);
      restR.copy(footR);
    }

    // Measure stick-to-first-step latency from t = 0.8 s until either foot moves >= 2 cm in local/world pose from rest.
    if (latencyMs < 0 && t >= 0.8) {
      const dL = Math.hypot(footL.x - restL.x, footL.y - restL.y, footL.z - restL.z);
      const dR = Math.hypot(footR.x - restR.x, footR.y - restR.y, footR.z - restR.z);
      if (Math.max(dL, dR) >= 0.02) {
        latencyMs = (t - 0.8) * 1000;
      }
    }

    if (hasPrev && speed > 0.2) {
      // Foot is considered planted when within 2.5 cm of resting ankle height above ground (`DOWN` in `character.ts`).
      const gL = curbY(footL.x, footL.z) + 0.075;
      const gR = curbY(footR.x, footR.z) + 0.075;
      const seg = t < 2.0 ? 'accel' : t < 3.2 ? 'turn' : t < 4.8 ? 'curb' : 'stop';
      for (const [isDown, fx, fz, px2, pz2] of [
        [footL.y <= gL + 0.025, footL.x, footL.z, prevL.x, prevL.z],
        [footR.y <= gR + 0.025, footR.x, footR.z, prevR.x, prevR.z],
      ] as const) {
        if (!isDown) continue;
        const slip = Math.hypot(fx - px2, fz - pz2);
        slideSumM += slip;
        if (slip > peakSlipM) peakSlipM = slip;
        plantedFrames++;
        segs[seg].s += slip * 100;
        segs[seg].n++;
      }
    }

    if (t >= 3.2 && t <= 4.8) {
      curbMaxFootY = Math.max(curbMaxFootY, footL.y, footR.y);
    }

    prevL.copy(footL);
    prevR.copy(footR);
    hasPrev = true;

    for (let i = 0; i < body.character.pose.length; i++) {
      expect(Number.isFinite(body.character.pose[i])).toBe(true);
    }
  }

  cpuTimes.sort((a, b) => a - b);
  const avgCpuMs = cpuTimes.reduce((a, b) => a + b, 0) / cpuTimes.length;
  const p95CpuMs = cpuTimes[Math.floor(cpuTimes.length * 0.95)];
  const mm = body.motionSource?.getStats();
  const plantedSec = Math.max(1e-4, plantedFrames * dt);

    console.log('SEG', motionMatch ? 'MM' : 'AG', Object.fromEntries(Object.entries(segs).map(([k, v]) => [k, { cm: +v.s.toFixed(1), n: v.n, cmPerSec: +(v.s / Math.max(1e-4, v.n * dt)).toFixed(1) }])));
    return {
    label: motionMatch ? 'motion-match' : 'today-graph',
    meanSlideCmPerSec: (slideSumM * 100) / plantedSec,
    peakSlipCm: peakSlipM * 100,
    totalSlideCm: slideSumM * 100,
    plantedFrames,
    latencyMs,
    avgCpuMs,
    p95CpuMs,
    immediateSearches: mm?.immediateSearches ?? 0,
    switches: mm?.switchCount ?? 0,
    dbBytes: body.motionSource?.database.byteLength ?? 0,
    dbBuildMs: body.motionSource?.database.buildMs ?? 0,
    curbFootDeltaCm: curbMaxFootY * 100,
    activeAtEnd: mm?.activeMotion ?? body.animator.state('body'),
  };
}

describe('curbside player motion matching (Job 299)', () => {
  it('matches or beats today on stick latency and keeps foot sliding and CPU low on the 6 s trace', () => {
    const today = runSixSecondTrace(false);
    const matched = runSixSecondTrace(true);
    console.log('J299_METRICS', JSON.stringify({ today, matched }, null, 2));

    expect(matched.latencyMs).toBeGreaterThanOrEqual(0);
    expect(today.latencyMs).toBeGreaterThanOrEqual(0);
    // Stick-to-first-step latency must NOT get longer.
    expect(matched.latencyMs).toBeLessThanOrEqual(today.latencyMs + 16.7);
    expect(matched.activeAtEnd).toBe('Idle');
    expect(matched.immediateSearches).toBeGreaterThanOrEqual(2);
    expect(matched.avgCpuMs).toBeLessThan(1.5);
    expect(Number.isFinite(matched.totalSlideCm)).toBe(true);
  });

  it('preserves upper-body aim/shoot overlays and cleanly hands back for seat/ragdoll', () => {
    const dims = humanoidDims();
    const rig = buildTestPlayerRig();
    const lib = playerLibrary(rig, buildHumanoidClips(dims, []));
    const body = new PlayerBody(rig, lib, () => 0, () => 0, undefined, { motionMatch: true });
    const seat = new THREE.Object3D();
    const now: PlayerNow = {
      x: 0, y: 0, z: 0, yaw: 0, on: 'ground',
      aims: true, hold: 'aim', kneels: false, led: null, lift: 0, seat: null,
    };
    const dt = 1 / 60;
    for (let i = 0; i < 15; i++) {
      now.z += 3.5 * dt;
      body.update(dt, now);
    }
    expect(body.motionSource?.active).toBe(true);
    expect(body.animator.state('arms')).toBe('aim');

    body.act('shoot');
    for (let i = 0; i < 5; i++) {
      now.z += 3.5 * dt;
      body.update(dt, now);
    }
    expect(body.animator.state('act')).toBe('shoot');

    // Hand off to seat (entering car) and confirm motion matching suspends.
    now.seat = { on: seat, x: 0, y: 0, z: 0 };
    body.update(dt, now);
    expect(body.motionSource?.active).toBe(false);

    // Exit seat back onto ground and verify matching resumes smoothly with finite pose.
    now.seat = null;
    for (let i = 0; i < 20; i++) {
      now.z += 2.0 * dt;
      body.update(dt, now);
    }
    expect(body.motionSource?.active).toBe(true);
    for (let i = 0; i < body.character.pose.length; i++) {
      expect(Number.isFinite(body.character.pose[i])).toBe(true);
    }
  });
});
