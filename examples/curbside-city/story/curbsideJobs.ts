/**
 * `examples/curbside-city/story/curbsideJobs.ts` — 1:1 data & scheduling for all 25 Curbside
 * City story jobs (12 Main "Keep It Loud" + 13 "Night Shift") from original `city.json`.
 */
import {
  nextStoryJobInArc,
  storyArcRings,
  type StoryArc,
  type StoryJobDef,
} from '../../../src/index';

export const CURBSIDE_SUNRISE = 6;
export const CURBSIDE_SUNSET = 20;

export const CURBSIDE_CITY_JOBS: readonly StoryJobDef[] = [
  // Main arc — KEEP IT LOUD (12 jobs)
  { id: 's1-wrongstop', title: 'WRONG STOP', arc: 'main', reward: 300, direct: true, opening: true, stepCount: 2 },
  { id: 's2-noise', title: 'MAKE SOME NOISE', arc: 'main', reward: 1000, opensSideModes: true, stepCount: 1 },
  { id: 's3-quiet', title: 'QUIET PLEASE', arc: 'main', reward: 1500, stepCount: 4 },
  { id: 's4-problems', title: 'NINETY-NINE PROBLEMS', arc: 'main', reward: 2000, stepCount: 2 },
  { id: 's5-ribbon', title: 'RIBBON CUTTING', arc: 'main', reward: 2500, stepCount: 1 },
  { id: 's6-quietest', title: 'QUIETEST CITY', arc: 'main', reward: 5000, stepCount: 1 },
  { id: 's7-nokerb', title: 'NO KERB, NO CURBSIDE', arc: 'main', reward: 3000, stepCount: 1 },
  { id: 's8-doner', title: 'DONER', arc: 'main', reward: 3000, stepCount: 2 },
  { id: 's9-openmic', title: 'OPEN MIC', arc: 'main', reward: 3500, stepCount: 2 },
  { id: 's10-permission', title: 'PLANNING PERMISSION', arc: 'main', reward: 3500, stepCount: 3 },
  { id: 's11-alarmcall', title: 'ALARM CALL', arc: 'main', reward: 4000, stepCount: 2 },
  { id: 's12-loudest', title: 'LOUDEST CITY', arc: 'main', reward: 7500, stepCount: 2 },

  // Night Shift arc (13 jobs)
  { id: 'm1-audition', title: 'WRONG NUMBER', arc: 'night', reward: 500, stepCount: 2 },
  { id: 'm2-tuna', title: 'TUNA RUN', arc: 'night', reward: 700, stepCount: 3 },
  { id: 'm3-saints', title: "SAINTS' PAINT", arc: 'night', reward: 1200, stepCount: 3 },
  { id: 'm4-parcels', title: 'SPECIAL DELIVERY', arc: 'night', reward: 900, stepCount: 2 },
  { id: 'm5-vans', title: 'SPARE PARTS', arc: 'night', reward: 1500, stepCount: 2 },
  { id: 'm6-midnight', title: 'MIDNIGHT EXPRESS', arc: 'night', reward: 2000, stepCount: 4 },
  { id: 'm7-collector', title: 'COLLECTION DAY', arc: 'night', reward: 2000, stepCount: 3 },
  { id: 'm8-lastcall', title: 'LAST CALL', arc: 'night', reward: 5000, stepCount: 4 },
  { id: 'm9-fineprint', title: 'FINE PRINT', arc: 'night', reward: 1500, stepCount: 3 },
  { id: 'm10-fallen', title: 'FALLEN SAINT', arc: 'night', reward: 1500, stepCount: 3 },
  { id: 'm11-towaway', title: 'TOW-AWAY ZONE', arc: 'night', reward: 2000, stepCount: 2 },
  { id: 'm12-papertrail', title: 'PAPER TRAIL', arc: 'night', reward: 2500, stepCount: 2 },
  { id: 'm13-noparking', title: 'NO PARKING', arc: 'night', reward: 5000, stepCount: 4 },
  // Blackout event-mission (City, night)
  { id: 'b1-lightsout', title: 'LIGHTS OUT', arc: 'night', reward: 6000, stepCount: 3 },
];

export const CURBSIDE_OPENING_JOB_ID = 's1-wrongstop';
export const CURBSIDE_SIDE_MODES_JOB_ID = 's2-noise';
export const CURBSIDE_SIDE_MODES_UNLOCK = 'sideModes';

export function curbsideArcRings(arc: StoryArc, hour: number): boolean {
  return storyArcRings(arc, hour, CURBSIDE_SUNRISE, CURBSIDE_SUNSET);
}

export function curbsideNextJob(
  arc: StoryArc,
  passed: readonly string[],
  replays: number,
  skipDirect = false,
): { job: StoryJobDef; replay: boolean } | null {
  return nextStoryJobInArc(CURBSIDE_CITY_JOBS, arc, passed, replays, skipDirect);
}
