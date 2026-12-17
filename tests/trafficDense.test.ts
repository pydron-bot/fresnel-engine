import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { wrapVehicleAngle as wrapAngle } from '../src/index';
import { RoadGraph, TrafficSystem, type CityMapFile, type TrafficAgent } from '../src/kits/urban/index';
import { penetration } from './fixtures/vehicleOverlap';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';

/**
 * 6.6.1: a long, dense headless run of the City's traffic (96 moving + 26 parked cars) with Curbside's physics tables
 * (bodies, specs, the long vehicles' rear axles), a car shoved onto physics every 2 s near the player (as the player,
 * the police or a blast would): how often each car's steering swaps sides (twitchy back-and-forth), whether any goes
 * round in circles (a lot of turning for little ground), and how deep any two vehicles ever get inside each other.
 *
 * 6.6.0 on the same run (seed 1337, 300 s): 2991 of 3000 sampled frames had two vehicles over 0.3 m inside each
 * other (2.6 m at worst: a car in a bus's tail, a turning bus through the queue); woken cars' yaw swapped sides
 * 1.4 times a second; seed 4242 had a car circling.
 */
const DT = 1 / 60;

function cityGraph(): { graph: RoadGraph; spawn: { x: number; z: number } } {
  const map = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8')) as CityMapFile;
  return { graph: RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges), spawn: map.places.spawn };
}

export interface DenseStats {
  /** Per-car rate of yaw-rate sign changes (|yaw rate| over 0.1 rad/s), flips / s: worst car (driven ≥ 20 s), mean. */
  maxFlipRate: number;
  meanFlipRate: number;
  /** The same over woken cars (the recovery driver) and lane-following ones. */
  looseFlipRate: number;
  laneFlipRate: number;
  /** Cars that went round in circles (≥ 1.5 turns in a 20 s window, under 25 m from where it began). */
  circling: number[];
  /** Deepest overlap seen between two vehicles, m, and how many sampled frames had one over 0.3 m. */
  worstOverlap: number;
  overlapFrames: number;
  woken: number;
  /** Woken cars whose driver gave up getting back to its lane (it waits, hazards on, until recycled). */
  gaveUp: number;
  meanLaneSpeed: number;
}

export function runDenseTraffic(seconds: number, seed = 1337): DenseStats {
  const { graph, spawn } = cityGraph();
  let r = seed >>> 0;
  const rand = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296;
  const traffic = new TrafficSystem(new THREE.Scene(), graph, 96, () => 0, {
    profile: CURBSIDE_CITY_TRAFFIC,
    parkedCount: 26,
    seed,
    physics: {
      specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
      bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
      healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
    },
  });
  const player = new THREE.Vector3(spawn.x, 0, spawn.z);
  const n = traffic.agents.length;
  const flips = new Float64Array(n);
  const driven = new Float64Array(n);
  const lastSign = new Int8Array(n);
  const turned = new Float64Array(n);
  const lastYaw = new Float64Array(n);
  const lastX = new Float64Array(n);
  const lastZ = new Float64Array(n);
  const winX = new Float64Array(n);
  const winZ = new Float64Array(n);
  const winT = new Float64Array(n);
  const circling = new Set<number>();
  const gave = new Set<number>();
  let worstOverlap = 0;
  let overlapFrames = 0;
  let woken = 0;
  let looseFlips = 0;
  let laneFlips = 0;
  let looseTime = 0;
  let laneSpeed = 0;
  let laneSamples = 0;
  const steps = Math.round(seconds / DT);
  for (let f = 0; f < steps; f++) {
    const t = f * DT;
    player.set(spawn.x + Math.cos(t * 0.03) * 30, 0, spawn.z + Math.sin(t * 0.03) * 30);
    if (f % 120 === 60) {
      const near = traffic.agents.filter((a) => !a.parked && !a.loose && Math.hypot(a.x - player.x, a.z - player.z) < 90);
      if (near.length > 0) {
        const a = near[Math.floor(rand() * near.length)];
        const ang = rand() * Math.PI * 2;
        a.sim.vx += Math.cos(ang) * 6;
        a.sim.vz += Math.sin(ang) * 6;
        a.sim.yawRate += (rand() - 0.5) * 3;
        traffic.wake(a);
        woken++;
      }
    }
    traffic.update(DT, t, player, 0.3);
    traffic.consumeEvents();
    for (const a of traffic.agents) {
      const i = a.id;
      if (a.away || a.parked || !a.occupied || a.wrecked) {
        lastSign[i] = 0;
        winT[i] = 0;
        continue;
      }
      driven[i] += DT;
      if (a.loose) looseTime += DT;
      else {
        laneSpeed += a.speed;
        laneSamples++;
      }
      if (a.recoverGaveUp) gave.add(i);
      const sgn = a.yawRate > 0.1 ? 1 : a.yawRate < -0.1 ? -1 : 0;
      if (sgn !== 0) {
        if (lastSign[i] !== 0 && sgn !== lastSign[i]) {
          flips[i]++;
          if (a.loose) looseFlips++;
          else laneFlips++;
        }
        lastSign[i] = sgn;
      }
      if (winT[i] === 0 || Math.hypot(a.x - lastX[i], a.z - lastZ[i]) > 4) {
        // A fresh window (also after a recycle: put somewhere else, out of view).
        winT[i] = t + 1e-9;
        winX[i] = a.x;
        winZ[i] = a.z;
        turned[i] = 0;
      } else {
        turned[i] += Math.abs(wrapAngle(a.yaw - lastYaw[i]));
        if (t - winT[i] > 20) {
          if (turned[i] > Math.PI * 3 && Math.hypot(a.x - winX[i], a.z - winZ[i]) < 25) circling.add(i);
          winT[i] = 0;
        }
      }
      lastYaw[i] = a.yaw;
      lastX[i] = a.x;
      lastZ[i] = a.z;
    }
    if (f % 6 === 0) {
      let worst = 0;
      const ag: TrafficAgent[] = traffic.agents;
      for (let i = 0; i < ag.length; i++) {
        const a = ag[i];
        if (a.away) continue;
        for (let j = i + 1; j < ag.length; j++) {
          const b = ag[j];
          if (b.away || (a.parked && b.parked && !a.loose && !b.loose)) continue;
          worst = Math.max(worst, penetration(a.sim, b.sim));
        }
      }
      worstOverlap = Math.max(worstOverlap, worst);
      if (worst > 0.3) overlapFrames++;
    }
  }
  const rates: number[] = [];
  for (let i = 0; i < n; i++) if (driven[i] >= 20) rates.push(flips[i] / driven[i]);
  const total = driven.reduce((s, v) => s + v, 0);
  return {
    maxFlipRate: Math.max(...rates),
    meanFlipRate: rates.reduce((s, v) => s + v, 0) / rates.length,
    looseFlipRate: looseFlips / Math.max(1e-6, looseTime),
    laneFlipRate: laneFlips / Math.max(1e-6, total - looseTime),
    circling: [...circling],
    worstOverlap,
    overlapFrames,
    woken,
    gaveUp: gave.size,
    meanLaneSpeed: laneSpeed / Math.max(1, laneSamples),
  };
}

describe('6.6.1 — dense City traffic, headless: steering, circling, interpenetration', () => {
  it('three minutes of 122 cars with a car shoved every 2 s: no twitching, no circling, nobody inside anybody', () => {
    const st = runDenseTraffic(Number(process.env.DENSE_SECONDS ?? 180), Number(process.env.SEED ?? 1337));
    if (process.env.DENSE_LOG) console.log(JSON.stringify(st));
    expect(st.woken).toBeGreaterThan(60);
    // Nobody circles forever.
    expect(st.circling).toEqual([]);
    // No visible interpenetration: lane cars stop short of every body; woken ones are parted by physics.
    expect(st.overlapFrames).toBe(0);
    expect(st.worstOverlap).toBeLessThan(0.3);
    // Steering settles: lane cars hardly ever swap sides; woken cars' recovery driver no longer hunts.
    expect(st.laneFlipRate).toBeLessThan(0.1);
    expect(st.looseFlipRate).toBeLessThan(0.8);
    expect(st.maxFlipRate).toBeLessThan(0.5);
    // ...and traffic still flows.
    expect(st.meanLaneSpeed).toBeGreaterThan(2);
  }, 600000);
});
