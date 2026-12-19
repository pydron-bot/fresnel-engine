/**
 * E1 Engine-Only Headless DMS Performance & Stress Benchmark (`scripts/dms-bench.ts`).
 *
 * Benchmarks 1, 4, 8, and 16 active 21-body XPBD rigs across standing, pushes, falls, and recovery
 * (physics only, zero rendering). Also runs a 10,000-step randomized stress check for NaNs, joint
 * explosions, and floor tunneling.
 *
 *   npx vite-node scripts/dms-bench.ts
 */
import * as THREE from 'three';
import { cpus, platform, arch } from 'node:os';
import {
  ARTICULATED_BODY as B,
  ArticulatedHumanoid,
  DmsSupervisor,
  seededRandom,
} from '../src/kits/characters/index';

const DT = 1 / 60;
const FLAT = { heightAt: () => 0 };

function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

function benchCounts() {
  console.log(`=== E1 DMS HEADLESS BENCHMARK ===`);
  console.log(`Host: ${platform()} ${arch()}, ${cpus().length} cores (${cpus()[0]?.model ?? 'unknown'})`);
  console.log(`Node: ${process.version}, fixedStep: 1/60 s, warmup: 60 ticks, measured: 240 ticks`);
  console.log('rigs  total_med_ms  total_p95_ms  per_rig_med_ms  per_rig_p95_ms  <0.35ms?');

  for (const count of [1, 4, 8, 16]) {
    const rigs: ArticulatedHumanoid[] = [];
    const sups: DmsSupervisor[] = [];
    for (let i = 0; i < count; i++) {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(i * 2.5, 0, 0, (i * 0.7) % (Math.PI * 2));
      const dms = new DmsSupervisor(rig);
      rigs.push(rig);
      sups.push(dms);
    }

    // Warmup
    for (let f = 0; f < 60; f++) {
      for (let i = 0; i < count; i++) sups[i].step(DT, FLAT);
    }

    const tickTotals: number[] = [];
    const pushVec = new THREE.Vector3();
    for (let f = 0; f < 240; f++) {
      // Mix standing, pushes, falls, and recovery across the active crowd
      if (f === 30) {
        for (let i = 0; i < count; i++) {
          if (i % 3 === 1) rigs[i].applyImpulseAtBody(B.CHEST, pushVec.set(28, 0, 12));
          if (i % 3 === 2) {
            rigs[i].applyImpulseAtBody(B.CHEST, pushVec.set(0, 18, 60));
            sups[i].send('catchFall');
          }
        }
      }
      if (f === 120) {
        for (let i = 0; i < count; i++) {
          if (i % 4 === 0) sups[i].send('shot', { bodyIndex: B.CHEST, dir: new THREE.Vector3(0.4, 0, -1), impulse: 30 });
        }
      }
      const t0 = performance.now();
      for (let i = 0; i < count; i++) sups[i].step(DT, FLAT);
      tickTotals.push(performance.now() - t0);
    }

    const totalMed = quantile(tickTotals, 0.5);
    const totalP95 = quantile(tickTotals, 0.95);
    const perMed = totalMed / count;
    const perP95 = totalP95 / count;
    console.log(
      `${String(count).padStart(4)}  ${totalMed.toFixed(3).padStart(12)}  ${totalP95.toFixed(3).padStart(12)}  ${perMed.toFixed(3).padStart(14)}  ${perP95.toFixed(3).padStart(14)}  ${perMed < 0.35 ? 'PASS' : 'OVER'}`,
    );
  }
}

function stressTest10k() {
  console.log('\n=== E1 10,000-STEP RANDOMIZED STRESS TEST ===');
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const dms = new DmsSupervisor(rig);
  const rand = seededRandom(77777);
  let nans = 0;
  let explosions = 0;
  let shapeTunnels = 0;
  let pushCount = 0;
  let shotCount = 0;
  let minCenterY = Infinity;
  let minShapeY = Infinity;
  let maxSpeed = 0;
  const dir = new THREE.Vector3();
  const pv = new THREE.Vector3();

  const t0 = performance.now();
  for (let f = 0; f < 10_000; f++) {
    // Non-overlapping schedules (Follow-up Sec 3: old `f % 360 === 240` was shadowed by `f % 180 === 60`).
    if (f % 180 === 60) {
      const a = rand() * Math.PI * 2;
      const mag = 10 + rand() * 85;
      rig.applyImpulseAtBody(B.CHEST, dir.set(Math.sin(a) * mag, rand() * 12, Math.cos(a) * mag));
      pushCount++;
    } else if (f % 360 === 150) {
      dms.send('shot', {
        bodyIndex: Math.floor(rand() * B.COUNT),
        dir: dir.set(rand() - 0.5, rand() * 0.2, rand() - 0.5).normalize(),
        impulse: 15 + rand() * 45,
      });
      shotCount++;
    }
    dms.step(DT, FLAT);
    for (let i = 0; i < rig.bodies.length; i++) {
      const b = rig.bodies[i];
      if (!Number.isFinite(b.pos.x + b.pos.y + b.pos.z + b.quat.x + b.quat.y + b.quat.z + b.quat.w + b.vel.x + b.vel.y + b.vel.z)) {
        nans++;
      }
      if (b.pos.y < minCenterY) minCenterY = b.pos.y;
      if (b.probes.length) {
        for (const [lx, ly, lz, r] of b.probes) {
          pv.set(lx, ly, lz).applyQuaternion(b.quat).add(b.pos);
          const clearance = pv.y - r;
          if (clearance < minShapeY) minShapeY = clearance;
          if (clearance < -0.2) shapeTunnels++;
        }
      } else {
        const r = Math.min(b.halfSize.x, b.halfSize.y, b.halfSize.z);
        const clearance = b.pos.y - r;
        if (clearance < minShapeY) minShapeY = clearance;
        if (clearance < -0.2) shapeTunnels++;
      }
      const sp = b.vel.length();
      if (sp > maxSpeed) maxSpeed = sp;
      if (sp > 60) explosions++;
    }
  }
  const elapsed = (performance.now() - t0) / 1000;
  console.log({
    steps: 10_000,
    elapsedS: +elapsed.toFixed(2),
    pushCount,
    shotCount,
    nans,
    explosions,
    shapeTunnels,
    minCenterY: +minCenterY.toFixed(4),
    minShapeY: +minShapeY.toFixed(4),
    maxSpeed: +maxSpeed.toFixed(2),
  });
  if (pushCount === 0 || shotCount === 0 || nans || explosions || shapeTunnels) process.exitCode = 1;
}

benchCounts();
stressTest10k();
