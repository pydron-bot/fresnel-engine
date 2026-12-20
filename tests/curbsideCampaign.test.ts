import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ActivityProgress,
  ChaosRunEngine,
  FrenzyEngine,
  MissionEngine,
  type MapContent,
  type MapJobDef,
} from '../examples/curbside-city/missions';

function session(content: MapContent) {
  const jobs = new MissionEngine(content),
    frenzy = new FrenzyEngine(),
    chaos = new ChaosRunEngine();
  const payments: number[] = [];
  const progress = new ActivityProgress(jobs, frenzy, chaos, (_, cash) => payments.push(cash));
  return { jobs, frenzy, chaos, progress, payments };
}

// Exercise authored objective order and scoring with synthetic visits and
// gameplay events. This does not establish that the roads are driveable.
function runJob(job: MapJobDef, { jobs, progress }: ReturnType<typeof session>) {
  jobs.startJob(job);
  for (const [index, step] of job.steps.entries()) {
    const snapshot = jobs.getSnapshot()!;
    expect(snapshot.stepIdx).toBe(index);
    const { x, z } = snapshot.targetPos ?? { x: 0, z: 0 };
    expect(Number.isFinite(x + z)).toBe(true);
    const visit = (px = x, pz = z, dt = 1 / 60) => jobs.update(dt, px, pz, true, step.archetype ?? 'sedan', 0);
    if (step.kind === 'mayhem') {
      const points = Number(step.points);
      expect(snapshot.goal).toBe(points);
      progress.score(points - 1, 1);
      expect(visit().stepAdvanced).toBe(false);
      progress.score(1, 2);
    }
    if (step.kind === 'destroy' || step.kind === 'knockOutAll' || step.kind === 'knockOut') {
      const targets = step.tags ?? [step.tag];
      expect(snapshot.goal).toBe(targets.length);
      for (let j = 0; j < targets.length; j++) {
        expect(visit().stepAdvanced).toBe(false);
        const kind = step.kind === 'destroy' ? 'wreck' : 'knockdown';
        progress.event(kind, 1, 'bystander');
        expect(jobs.getSnapshot()?.progress).toBe(j);
        progress.event(kind, 1, targets[j]);
        progress.event(kind, 1, targets[j]);
        expect(jobs.getSnapshot()?.progress).toBe(j + 1);
      }
    }
    if (Array.isArray(step.points)) {
      for (const [px, pz] of step.points.slice(0, -1)) expect(visit(px, pz).objectiveAdvanced).toBe(true);
    }
    const target = jobs.getSnapshot()!.targetPos;
    const result = visit(
      target?.x,
      target?.z,
      step.kind === 'survive' ? step.seconds : step.kind === 'loseHeat' ? 2 : 1 / 60,
    );
    expect(result.stepAdvanced).toBe(true);
    if (index === job.steps.length - 1) return result.completed;
  }
  throw Error('Empty job');
}
for (const [name, count, frenzies] of [
  ['city', 25, 8],
  ['lowkey', 3, 4],
  ['northridge', 3, 3],
] as const) {
  const { content } = JSON.parse(
    readFileSync('examples/public/assets/curbside/maps/' + name + '.json', 'utf8'),
  ) as { content: MapContent };
  describe(name, () => {
    it('loads the entire campaign', () => {
      expect(content.jobs).toHaveLength(count);
      expect(content.frenzies).toHaveLength(frenzies);
    });
    for (const job of content.jobs!)
      it(job.id + ' reaches its last step and pays half on replay', () => {
        const s = session(content);
        expect(runJob(job, s)).toMatchObject({ firstClear: true, reward: job.reward });
        expect(runJob(job, s)).toMatchObject({ firstClear: false, reward: Math.round(job.reward / 2) });
        expect([...s.jobs.passedIds]).toEqual([job.id]);
      });
    for (const f of content.frenzies!)
      it(f.id + ' only counts matching events and pays once per clear', () => {
        const { frenzy, progress, payments } = session(content);
        for (let i = 0; i < 2; i++) {
          frenzy.start(f);
          progress.event(f.goal === 'wreck' ? 'knockdown' : 'wreck');
          expect(frenzy.progress).toBe(0);
          if (f.goal === 'combo') {
            for (let j = 1; j < f.target; j++) progress.score(100, j);
            progress.score(100, 1);
            expect(frenzy.progress).toEqual(f.target - 1);
            progress.score(100, f.target);
          } else progress.event(f.goal, f.target);
          progress.event(f.goal, f.target);
          expect(frenzy.active).toBeNull();
        }
        expect(payments).toEqual([1000, 150]);
      });
  });
}
it('counts each Chaos award once, only during the run', () => {
  const { progress, chaos } = session({});
  progress.score(20, 1);
  chaos.start();
  progress.score(50, 1);
  progress.score(200, 2);
  expect(chaos.step(120).finished?.score).toBe(250);
  progress.score(900, 3);
  expect(chaos.score).toBe(250);
});
