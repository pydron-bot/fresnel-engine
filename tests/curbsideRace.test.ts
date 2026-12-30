import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapContentRace } from '../src/world/cityMap';
import { MissionEngine, SideJobsEngine, type MapContent } from '../examples/curbside-city/missions';
import { StreetRace } from '../examples/curbside-city/streetRace';

const { content } = JSON.parse(readFileSync('examples/public/assets/curbside/maps/lowkey.json', 'utf8')) as {
  content: MapContent & { races: MapContentRace[] };
};
const elsewhere = { x: 5, z: 6 };

function town() {
  const jobs = new MissionEngine(content);
  const side = new SideJobsEngine();
  const race = new StreetRace(content.races, jobs);
  const visit = (at: { x: number; z: number }, dt = 1 / 60, stars = 0) => jobs.update(dt, at.x, at.z, true, 'sports', stars);
  return { jobs, side, race, visit };
}
const coolers = content.jobs!.find((j) => j.id === 'lk1-coolers')!;

describe('Curbside: a street race with a job open', () => {
  it('runs from the line through every gate in order', () => {
    const { race } = town();
    const def = content.races[1];
    const { from, to } = race.start(1, 10, elsewhere)!;
    expect([from.x, from.z]).toEqual(def.points[0]);
    expect([to.x, to.z]).toEqual(def.points[1]);
    const passed = [];
    for (let i = 1; i < def.points.length; i++) {
      passed.push([race.next!.x, race.next!.z]);
      expect(race.pass()).toBe(i === def.points.length - 1);
    }
    expect(passed).toEqual(def.points.slice(1));
    expect(race.seconds(25)).toBe(15);
  });

  it('keeps the job as it was, whatever is driven through, wrecked or waited for', () => {
    const { jobs, side, race, visit } = town();
    jobs.startJob(coolers);
    visit({ x: -242.1, z: 66.8 });
    visit(elsewhere, 3);
    const open = jobs.getSnapshot()!;
    expect(open).toMatchObject({ progress: 1, targetPos: { x: -330.8, z: 87.5 } });

    race.start(0, 0, open.targetPos!);
    expect(race.whereTo(side, elsewhere)).toEqual(race.next);
    // Right over the next cooler, for a minute.
    for (let i = 0; i < 60; i++) expect(visit(open.targetPos!, 1)).toEqual({ stepAdvanced: false });
    jobs.recordEvent({ type: 'wreck' });
    expect(jobs.getSnapshot()).toEqual(open);

    expect(race.whereTo(side, race.end())).toEqual(open.targetPos);
    expect(jobs.getSnapshot()).toEqual(open);
    expect(visit(open.targetPos!).objectiveAdvanced).toBe(true);
  });

  it('puts the marker back where it was for a step without a place', () => {
    const { jobs, side, race, visit } = town();
    jobs.startJob({ ...coolers, steps: [{ kind: 'loseHeat' }] });
    race.start(0, 0, elsewhere);
    // Into a second race straight away: the marker's own place is still the first one.
    race.start(1, 9, race.next!);
    expect(visit(elsewhere, 5).completed).toBeUndefined();
    expect(race.whereTo(side, race.end())).toEqual(elsewhere);
  });

  it('sends the marker on to the fare or the call, else leaves it to the deliveries', () => {
    const { side, race } = town();
    race.start(0, 0, elsewhere);
    side.startTaxiFare(30, 40, 100);
    expect(race.whereTo(side, race.end())).toEqual({ x: 30, z: 40 });
    side.endTaxi();
    side.serviceRole = 'fire';
    side.serviceTarget = { x: 7, z: 8 };
    expect(race.whereTo(side, elsewhere)).toEqual({ x: 7, z: 8 });
    side.endService();
    expect(race.whereTo(side, elsewhere)).toBeNull();
  });
});

/** The closure of the game: nothing but the marker's own two functions may move it, so no job can take it from a race. */
it('moves the marker only through showMarker, a gate of the night run and the next delivery', () => {
  const game = readFileSync('examples/curbside-city/game.ts', 'utf8');
  expect(game.match(/objectivePos\.set\(/g)).toHaveLength(3);
  expect(game).toContain('if (target && !streetRace.active) showMarker(target);');
});
