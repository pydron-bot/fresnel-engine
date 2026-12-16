/**
 * `tests/storyJobs.test.ts` — Task 36 (UI port phase 4):
 *  - 1:1 cold-open bus stop selection & geometry (`pickOpeningStop`, `buildOpeningPlan`)
 *  - `ColdOpenMachine` sequencing (`s1-wrongstop` auto-start, 2★ heat, fallback at 10 s)
 *  - Payphone arc ringing (`curbsideArcRings`) & next-job progression (`curbsideNextJob`)
 *  - Dialogue speaker badges (`speakerBadgeFor`)
 */
import { describe, expect, it } from 'vitest';
import { ColdOpenMachine } from '../src/index';
import {
  CURBSIDE_OPENING_JOB_ID,
  OPENING_BUS_BACK,
  OPENING_CRASH_AHEAD,
  OPENING_GETAWAY_AHEAD,
  OPENING_STAND_AHEAD,
  buildOpeningPlan,
  curbsideArcRings,
  curbsideNextJob,
  isSouthSideStop,
  pickOpeningStop,
  type OpeningBusStop,
} from '../examples/curbside-city/story/index';
import { speakerBadgeFor } from '../examples/curbside-city/ui/dialogueCard';

describe('Task 36: Cold-open stop pick, plan geometry & state machine', () => {
  it('skips south-side shelters and short blocks, picking the nearest valid stop', () => {
    const south: OpeningBusStop = { waitX: 0, waitZ: 4, stopX: 0, stopZ: 0, heading: 0, stopHeading: Math.PI / 2, roomAhead: 40 };
    const short: OpeningBusStop = { waitX: 5, waitZ: -4, stopX: 5, stopZ: 0, heading: Math.PI, stopHeading: Math.PI / 2, roomAhead: 12 };
    const goodNear: OpeningBusStop = { waitX: 18, waitZ: -4, stopX: 18, stopZ: 0, heading: Math.PI, stopHeading: Math.PI / 2, roomAhead: 36 };
    const goodFar: OpeningBusStop = { waitX: 80, waitZ: -4, stopX: 80, stopZ: 0, heading: Math.PI, stopHeading: Math.PI / 2, roomAhead: 36 };

    expect(isSouthSideStop(south)).toBe(true);
    expect(isSouthSideStop(goodNear)).toBe(false);
    expect(pickOpeningStop([south, short, goodFar, goodNear], 0, 0)).toBe(goodNear);
  });

  it('computes 1:1 stand, bus pull-in, crash, and getaway start positions', () => {
    const stop: OpeningBusStop = {
      waitX: 10, waitZ: 20, stopX: 13.6, stopZ: 20, heading: Math.PI / 2, stopHeading: 0, roomAhead: 40, laneOffset: 3.6,
    };
    const plan = buildOpeningPlan(stop);
    expect(plan.stand.z - stop.waitZ).toBeCloseTo(OPENING_STAND_AHEAD, 6);
    expect(stop.stopZ - plan.busStart.z).toBeCloseTo(OPENING_BUS_BACK, 6);
    expect(plan.crash.z - stop.stopZ).toBeCloseTo(OPENING_CRASH_AHEAD, 6);
    expect(plan.getaway.z - stop.stopZ).toBeCloseTo(OPENING_GETAWAY_AHEAD, 6);
  });

  it('sequences waiting -> chasing -> crashed (s1-wrongstop) -> done (2★ + opening=true)', () => {
    const m = new ColdOpenMachine();
    m.start();
    expect(m.phase).toBe('waiting');
    expect(m.step(1.5).phase).toBe('waiting');
    expect(m.step(0.6).phase).toBe('chasing');

    const crash = m.step(1.0, true, false);
    expect(crash.phase).toBe('crashed');
    expect(crash.launchOpeningJob).toBe(true);
    expect(crash.spawnFallbackCrash).toBe(false);

    const entered = m.step(0.2, true, true);
    expect(entered.phase).toBe('done');
    expect(entered.grantHeatStars).toBe(2);
    expect(entered.markOpeningDone).toBe(true);
  });

  it('spawns fallback crashed getaway at 10 s if staged chase never crashes', () => {
    const m = new ColdOpenMachine();
    m.start();
    m.step(2.1); // chasing
    const fb = m.step(8.0, false, false);
    expect(fb.phase).toBe('crashed');
    expect(fb.spawnFallbackCrash).toBe(true);
    expect(fb.launchOpeningJob).toBe(true);
    expect(m.usedFallback).toBe(true);
  });
});

describe('Task 36: Payphone story jobs & dialogue card speaker badges', () => {
  it('rings main arc by day (>= 6h) and night arc at night (>= 20h or < 6h)', () => {
    expect(curbsideArcRings('main', 14)).toBe(true);
    expect(curbsideArcRings('main', 3)).toBe(false);
    expect(curbsideArcRings('night', 22)).toBe(true);
    expect(curbsideArcRings('night', 2)).toBe(true);
    expect(curbsideArcRings('night', 14)).toBe(false);
  });

  it('skips s1-wrongstop on payphones and advances to the next main story job', () => {
    const next = curbsideNextJob('main', [CURBSIDE_OPENING_JOB_ID], 0, true);
    expect(next).not.toBeNull();
    expect(next!.job.id).not.toBe(CURBSIDE_OPENING_JOB_ID);
  });

  it('maps original speaker names to their exact badge tokens', () => {
    expect(speakerBadgeFor('VEX')).toBe('vex');
    expect(speakerBadgeFor('BIG TUNA')).toBe('tuna');
    expect(speakerBadgeFor('OFFICER PIKE')).toBe('pike');
    expect(speakerBadgeFor('COMMISSIONER CLAMP')).toBe('clamp');
    expect(speakerBadgeFor('DOREEN')).toBe('doreen');
    expect(speakerBadgeFor('MAYOR LULL')).toBe('lull');
  });
});
