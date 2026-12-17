import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CollisionWorld,
  FlowFieldGrid,
  steerSeek,
  steerArrive,
  steerFlee,
  steerPursuit,
  steerSeparation,
} from '../src/index';
import {
  RoadGraph,
  TrafficSystem,
  CrowdSystem,
} from '../src/kits/urban/index';
import {
  AutopilotDriver,
  VehicleActor,
} from '../src/kits/vehicles/index';

describe('Fresnel Engine v0.6.0 — RoadGraph, Steering & Traffic/Crowd AI', () => {
  it('builds a grid RoadGraph, cycles orthogonal traffic signals, and solves A* shortest paths', () => {
    const graph = RoadGraph.createGrid({ cols: 4, rows: 4, spacing: 40 });
    expect(graph.nodes.length).toBe(16);
    expect(graph.edges.length).toBeGreaterThan(32);

    // Opposite corners of 4x4 grid -> minimum Manhattan hop count = 3 + 3 = 6 edges -> 7 nodes
    const path = graph.findPath(0, 15);
    expect(path.length).toBe(7);
    expect(path[0]).toBe(0);
    expect(path[path.length - 1]).toBe(15);

    // Orthogonal directions at a signalled intersection should never both be green at once
    const sigNode = graph.nodes.find((n) => n.hasSignal)!;
    for (let t = 0; t < graph.signalCycleSec; t += 0.5) {
      const ns = graph.getSignalState(sigNode.id, 0, 1, t);
      const ew = graph.getSignalState(sigNode.id, 1, 0, t);
      expect(ns === 'green' && ew === 'green').toBe(false);
    }
  });

  it('computes accurate seek, arrive, flee, pursuit & separation steering vectors', () => {
    const s = steerSeek(0, 0, 10, 0, 5);
    expect(s.x).toBeCloseTo(5, 4);

    const a = steerArrive(0, 0, 3, 0, 10, 6);
    expect(a.x).toBeCloseTo(5, 4);

    const f = steerFlee(5, 0, 0, 0, 10, 10);
    expect(f.x).toBeGreaterThan(0);
    expect(steerFlee(20, 0, 0, 0, 10, 10).x).toBe(0);

    const p = steerPursuit(0, 0, 10, 0, 0, 5, 10);
    expect(p.z).toBeGreaterThan(0);

    const sep = steerSeparation(0, 0, [{ x: 1, z: 0 }], 3, 6);
    expect(sep.x).toBeLessThan(0);
  });

  it('updates batched TrafficSystem and CrowdSystem agents cleanly along lanes', () => {
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 40 });
    const traffic = new TrafficSystem(scene, graph, 10);
    const crowd = new CrowdSystem(scene, graph, 16);

    const startX = traffic.agents[0].x;
    const startZ = traffic.agents[0].z;
    for (let i = 0; i < 60; i++) {
      traffic.update(1 / 60, i / 60);
      crowd.update(1 / 60, i / 60);
    }
    const moved = Math.hypot(traffic.agents[0].x - startX, traffic.agents[0].z - startZ);
    expect(moved).toBeGreaterThan(1.0);
    expect(crowd.pedestrians.length).toBe(16);

    traffic.dispose();
    crowd.dispose();
  });

  it('keeps AI TrafficSystem cars and CrowdSystem pedestrians smooth & non-jerky through 90° intersection turns', () => {
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 36 });
    const traffic = new TrafficSystem(scene, graph, 8);
    const crowd = new CrowdSystem(scene, graph, 12);

    // Track per-frame position jumps and yaw jumps across 6 seconds (multiple 90° turns!)
    const prevCar = traffic.agents.map((a) => ({ x: a.x, z: a.z, yaw: a.yaw }));
    const prevPed = crowd.pedestrians.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw }));
    let maxCarYawStep = 0;
    let maxCarPosStep = 0;
    let maxPedYawStep = 0;
    let maxPedPosStep = 0;
    let sawCarTurn = false;

    const dt = 1 / 60;
    for (let step = 0; step < 360; step++) {
      traffic.update(dt, step * dt);
      crowd.update(dt, step * dt);

      for (let i = 0; i < traffic.agents.length; i++) {
        const a = traffic.agents[i];
        if (a.inTurn) sawCarTurn = true;
        const dp = Math.hypot(a.x - prevCar[i].x, a.z - prevCar[i].z);
        let dy = a.yaw - prevCar[i].yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        maxCarPosStep = Math.max(maxCarPosStep, dp);
        maxCarYawStep = Math.max(maxCarYawStep, Math.abs(dy));
        prevCar[i] = { x: a.x, z: a.z, yaw: a.yaw };
      }

      for (let i = 0; i < crowd.pedestrians.length; i++) {
        const p = crowd.pedestrians[i];
        const dp = Math.hypot(p.x - prevPed[i].x, p.z - prevPed[i].z);
        let dy = p.yaw - prevPed[i].yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        maxPedPosStep = Math.max(maxPedPosStep, dp);
        maxPedYawStep = Math.max(maxPedYawStep, Math.abs(dy));
        prevPed[i] = { x: p.x, z: p.z, yaw: p.yaw };
      }
    }

    expect(sawCarTurn).toBe(true);
    // Zero intersection lane teleports and zero jerky yaw snaps!
    expect(maxCarPosStep).toBeLessThan(0.55);
    expect(maxCarYawStep).toBeLessThan(0.06); // < 3.5 deg per 60Hz frame
    expect(maxPedPosStep).toBeLessThan(0.12);
    expect(maxPedYawStep).toBeLessThan(0.08); // < 4.6 deg per 60Hz frame

    traffic.dispose();
    crowd.dispose();
  });

  it('navigates around blocking walls & recovers from head-on pin via AutopilotDriver', () => {
    const scene = new THREE.Scene();
    const cw = new CollisionWorld(10);
    // Solid barrier directly between car (0, -14) and goal (0, +16)
    cw.addBoxCenter('blocker', 0, 0, 10, 4, 'wall');
    const car = new VehicleActor(scene, () => 0, new THREE.Vector3(0, 0, -14), -5);
    const pilot = new AutopilotDriver({ allowBoost: false });
    const sunDir = new THREE.Vector3(0.4, 0.7, 0.5).normalize();
    const sunCol = new THREE.Color(0xffffff);

    let minDistToGoal = Infinity;
    for (let i = 0; i < 420; i++) {
      const ctrl = pilot.update({
        dt: 1 / 60,
        x: car.position.x,
        z: car.position.z,
        yaw: car.yaw,
        speed: car.speed,
        targetX: 0,
        targetZ: 16,
        collision: cw,
      });
      car.update(1 / 60, ctrl, sunDir, sunCol, 0, [], cw);
      const d = Math.hypot(car.position.x - 0, car.position.z - 16);
      if (d < minDistToGoal) minDistToGoal = d;
    }
    // Car must have curved around the 10m-wide barrier and reached near (0, 16)!
    expect(minDistToGoal).toBeLessThan(6.5);

    // Dead-end 3-sided U-trap: car starts nose-first at (0, 0) facing +Z wall at z=2.5,
    // side walls at x=-3 and x=+3, open ONLY behind (-Z). Must trigger reverse recovery and escape!
    const trap = new CollisionWorld(8);
    trap.addBox('front', -4, 2.2, 4, 4, 'wall');
    trap.addBox('left', 2.6, -5, 4.5, 4, 'wall');
    trap.addBox('right', -4.5, -5, -2.6, 4, 'wall');
    const trappedCar = new VehicleActor(scene, () => 0, new THREE.Vector3(0, 0, 0), -5);
    const trapPilot = new AutopilotDriver({ allowBoost: false });
    let sawRecover = false;
    for (let i = 0; i < 180; i++) {
      const ctrl = trapPilot.update({
        dt: 1 / 60,
        x: trappedCar.position.x,
        z: trappedCar.position.z,
        yaw: trappedCar.yaw,
        speed: trappedCar.speed,
        collision: trap,
      });
      if (trapPilot.recovering) sawRecover = true;
      trappedCar.update(1 / 60, ctrl, sunDir, sunCol, 0, [], trap);
    }
    expect(sawRecover).toBe(true);
    expect(trappedCar.position.z).toBeLessThan(-2.5);
    trappedCar.dispose();
    car.dispose();
  });

  it('routes agents smoothly around solid barriers using FlowFieldGrid', () => {
    const ff = new FlowFieldGrid({ minX: -24, minZ: -24, maxX: 24, maxZ: 24, cellSize: 2.0 });
    ff.addBoxObstacle(-10, -2, 10, 2, 0.5);
    ff.computeField(0, 16);

    expect(ff.isBlocked(0, 0)).toBe(true);
    let x = 0;
    let z = -14;
    for (let i = 0; i < 90; i++) {
      const d = ff.sample(x, z);
      expect(Math.hypot(d.x, d.z)).toBeGreaterThan(0.5);
      x += d.x * 0.6;
      z += d.z * 0.6;
      expect(ff.isBlocked(x, z)).toBe(false);
    }
    expect(Math.hypot(x - 0, z - 16)).toBeLessThan(3.5);
  });
});
