import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  RoadGraph,
  TrafficSystem,
  CrowdSystem,
  steerSeek,
  steerArrive,
  steerFlee,
  steerPursuit,
  steerSeparation,
} from '../src/index';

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
});
