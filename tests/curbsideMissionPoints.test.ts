import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MissionEngine, type MapContent } from '../examples/curbside-city/missions';

function mission(map: string, id: string) {
  const { content } = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${map}.json`, 'utf8')) as {
    content: MapContent;
  };
  const game = new MissionEngine(content);
  const job = game.allJobs.find((j) => j.id === id)!;
  const visit = (x: number, z: number) => game.update(1 / 60, x, z, true, 'sports', 0);
  game.startJob(job);
  return { game, job, visit };
}

describe('Curbside multi-point objectives', () => {
  it('routes to the real coolers, credits unique pickups in any order and then routes home', () => {
    const { game, visit } = mission('lowkey', 'lk1-coolers');
    expect(game.getSnapshot()).toMatchObject({
      goalText: "FIND RICO'S 3 COOLERS · 0/3",
      targetPos: { x: -330.8, z: 87.5 },
      goal: 3,
    });
    expect(visit(-242.1, 66.8)).toEqual({ stepAdvanced: false, objectiveAdvanced: true });
    visit(-242.1, 66.8);
    expect(game.getSnapshot()).toMatchObject({ progress: 1, targetPos: { x: -330.8, z: 87.5 } });
    visit(-330.8, 87.5);
    expect(game.getSnapshot()).toMatchObject({ progress: 2, targetPos: { x: -100.3, z: 58.9 } });
    expect(visit(-100.3, 58.9).stepAdvanced).toBe(true);
    expect(game.getSnapshot()).toMatchObject({
      goalText: 'BACK TO THE SAFEHOUSE',
      progress: 0,
      stepIdx: 1,
      targetPos: { x: -40, z: 30 },
    });
    expect(visit(-40, 30).completed?.reward).toBe(500);
  });

  it('never counts an adjacent alarm while parked and clears pickup state on restart', () => {
    const { game, job, visit } = mission('city', 's11-alarmcall');
    const step = job.steps.find((s) => s.kind === 'collect')!;
    const testJob = { ...job, steps: [step] };
    game.startJob(testJob);
    for (let i = 0; i < 30; i++) visit(118.5, 84);
    expect(game.getSnapshot()).toMatchObject({ progress: 1, goal: 5 });
    game.cancel();
    expect(game.startJob(testJob).progress).toBe(0);
    for (const z of [76, 84, 92, 100]) visit(118.5, z);
    expect(visit(118.5, 108).completed?.job.id).toBe(job.id);
  });

  it('requires race checkpoints in order', () => {
    const { game, job, visit } = mission('city', 'm6-midnight');
    const step = job.steps.find((s) => s.kind === 'race')!;
    game.startJob({ ...job, steps: [step] });
    visit(192, -192);
    expect(game.getSnapshot()).toMatchObject({ progress: 0, goal: 6 });
    visit(192, -320);
    expect(game.getSnapshot()).toMatchObject({ progress: 1, targetPos: { x: 192, z: -192 } });
    if (!Array.isArray(step.points)) throw new Error('Expected a route');
    for (const [x, z] of step.points.slice(1)) visit(x, z);
    expect(game.passedIds.has(job.id)).toBe(true);
  });
});
