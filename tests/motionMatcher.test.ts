import { describe, expect, it } from 'vitest';
import { Animator, AnimLibrary, MotionDatabase, MotionMatcher, buildDesiredTrajectory, type AnimGraph, type TrajectoryPoint } from '../src/animation';
import { buildHumanoidClips, humanoidDims } from '../src/assets/humanoid/index';
import { humanoidSkeleton } from '../src/kits/characters/animatedPerson';

describe('motionMatcher', () => {
  it('selects idle, walk, and run from future trajectory and tracks cost for 1 and 50 people', () => {
    const dims = humanoidDims();
    const skeleton = humanoidSkeleton(dims);
    const clips = buildHumanoidClips(dims, []);
    const lib = new AnimLibrary(skeleton, clips, {
      Idle: { speed: 0 },
      Walk: { speed: 1.6 },
      Run: { speed: 5.5 },
    });

    const db = new MotionDatabase(lib, {
      motions: ['Idle', 'Walk', 'Run'],
      sampleRateHz: 30,
    });
    expect(db.frameCount).toBeGreaterThan(200);
    expect(db.byteLength).toBeGreaterThan(10_000);

    const matcher = new MotionMatcher(db, { initialMotion: 'Idle', searchIntervalSec: 0.05 });
    const traj: TrajectoryPoint[] = [];

    // 1. Standing still stays in Idle without chattering.
    buildDesiredTrajectory(0, 0, 0, traj);
    for (let i = 0; i < 30; i++) matcher.update(1 / 60, traj);
    expect(matcher.getStats().activeMotion).toBe('Idle');
    expect(matcher.getStats().switchCount).toBe(0);

    // 2. Walking velocity selects Walk.
    buildDesiredTrajectory(0, 1.6, 0, traj);
    for (let i = 0; i < 40; i++) matcher.update(1 / 60, traj);
    expect(matcher.getStats().activeMotion).toBe('Walk');

    // 3. Running velocity selects Run.
    buildDesiredTrajectory(0, 5.5, 0, traj);
    for (let i = 0; i < 40; i++) matcher.update(1 / 60, traj);
    expect(matcher.getStats().activeMotion).toBe('Run');

    // 4. Stopping returns smoothly to Idle without NaN values.
    buildDesiredTrajectory(0, 0, 0, traj);
    for (let i = 0; i < 60; i++) matcher.update(1 / 60, traj);
    expect(matcher.getStats().activeMotion).toBe('Idle');
    for (let i = 0; i < matcher.pose.length; i++) {
      expect(Number.isFinite(matcher.pose[i])).toBe(true);
    }

    // Benchmark 1 person and 50 people over 300 frames (5 s @ 60 Hz):
    // MotionMatcher (10 Hz search & every-frame 60 Hz search) vs AnimGraph Animator.
    const graph: AnimGraph = {
      params: { speed: 0 },
      layers: [{
        name: 'body',
        start: 'idle',
        states: {
          idle: { motion: 'Idle' },
          walk: { motion: 'Walk' },
          run: { motion: 'Run' },
        },
        transitions: [
          { from: 'idle', to: 'walk', when: { speed: { above: 0.5 } } },
          { from: 'walk', to: 'run', when: { speed: { above: 3.5 } } },
          { from: 'run', to: 'walk', when: { speed: { below: 3.0 } } },
          { from: 'walk', to: 'idle', when: { speed: { below: 0.3 } } },
          { from: 'run', to: 'idle', when: { speed: { below: 0.3 } } },
        ],
      }],
    };
    const benchMM = (count: number, searchIntervalSec: number) => {
      const agents = Array.from({ length: count }, (_, idx) => new MotionMatcher(db, {
        initialMotion: idx % 3 === 0 ? 'Idle' : idx % 3 === 1 ? 'Walk' : 'Run',
        searchIntervalSec,
      }));
      const trajBuf: TrajectoryPoint[] = [];
      const t0 = performance.now();
      for (let f = 0; f < 300; f++) {
        const speed = f < 100 ? 0 : f < 200 ? 1.6 : 5.5;
        buildDesiredTrajectory(0, speed, Math.sin(f * 0.05) * 0.2, trajBuf);
        for (let a = 0; a < count; a++) agents[a].update(1 / 60, trajBuf);
      }
      return (performance.now() - t0) / 300;
    };
    const benchAnim = (count: number) => {
      const agents = Array.from({ length: count }, () => new Animator(lib, graph));
      const t0 = performance.now();
      for (let f = 0; f < 300; f++) {
        const speed = f < 100 ? 0 : f < 200 ? 1.6 : 5.5;
        for (let a = 0; a < count; a++) {
          agents[a].set('speed', speed);
          agents[a].update(1 / 60);
        }
      }
      return (performance.now() - t0) / 300;
    };

    const mm1 = benchMM(1, 0.1);
    const mm50 = benchMM(50, 0.1);
    const mm1Full = benchMM(1, 0);
    const mm50Full = benchMM(50, 0);
    const ag1 = benchAnim(1);
    const ag50 = benchAnim(50);
    console.log(
      `[j264] frames=${db.frameCount} dim=${db.featureDim} dbKB=${(db.byteLength / 1024).toFixed(1)} buildMs=${db.buildMs.toFixed(1)} ` +
      `| MM10Hz(1)=${mm1.toFixed(4)}ms MM10Hz(50)=${mm50.toFixed(4)}ms ` +
      `| MM60Hz(1)=${mm1Full.toFixed(4)}ms MM60Hz(50)=${mm50Full.toFixed(4)}ms ` +
      `| AnimGraph(1)=${ag1.toFixed(4)}ms AnimGraph(50)=${ag50.toFixed(4)}ms`,
    );
    expect(mm50).toBeLessThan(20);
  });

  it('respects clip turn direction when querying left vs right turning arcs', () => {
    const dims = humanoidDims();
    const skeleton = humanoidSkeleton(dims);
    const clips = buildHumanoidClips(dims, []);
    const walk = clips.find((c) => c.name === 'Walk')!;
    const turnLeft = walk.clone();
    turnLeft.name = 'TurnLeft';
    const turnRight = walk.clone();
    turnRight.name = 'TurnRight';
    const lib = new AnimLibrary(skeleton, [walk, turnLeft, turnRight], {
      Walk: { speed: 1.6 },
      TurnLeft: { speed: 1.6 },
      TurnRight: { speed: 1.6 },
    });

    const db = new MotionDatabase(lib, { motions: ['Walk', 'TurnLeft', 'TurnRight'], sampleRateHz: 30 });
    const matcher = new MotionMatcher(db, { initialMotion: 'Walk', searchIntervalSec: 0.05 });
    const traj: TrajectoryPoint[] = [];

    buildDesiredTrajectory(0, 1.6, -1.8, traj);
    for (let i = 0; i < 30; i++) matcher.update(1 / 60, traj);
    expect(matcher.getStats().activeMotion).toBe('TurnLeft');

    buildDesiredTrajectory(0, 1.6, 1.8, traj);
    for (let i = 0; i < 30; i++) matcher.update(1 / 60, traj);
    expect(matcher.getStats().activeMotion).toBe('TurnRight');
  });
});
