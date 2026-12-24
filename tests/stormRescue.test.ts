/** Storm Rescue (external/storm-rescue), without a renderer: its story, its chart and a pilot who sails both endings. */
import { describe, expect, it } from 'vitest';
import { StormSea } from 'fresnel-engine/webgpu';
import { Handling, type Helm } from '../external/storm-rescue/src/handling';
import * as L from '../external/storm-rescue/src/layout';
import { PEOPLE } from '../external/storm-rescue/src/people';
import { Pilot } from '../external/storm-rescue/src/pilot';
import { LINES, type Ending } from '../external/storm-rescue/src/script';
import { Story, type Checkpoint, type Stage, type StoryEvent } from '../external/storm-rescue/src/story';
import { WIND_ANGLE } from '../external/storm-rescue/src/wind';

const STEP = 1 / 60;

/** The whole night at the wheel: the same story, sea, hull and rocks as the game, with nobody watching. */
function sail(route: Ending, from?: Checkpoint) {
  const events: StoryEvent[] = [];
  const stages: { stage: Stage; at: number }[] = [];
  const story = new Story((e) => {
    events.push(e);
    if (e.type === 'stage') stages.push({ stage: e.stage, at: story?.elapsed ?? 0 });
  });
  const sea = new StormSea({ windAngle: WIND_ANGLE, depthAt: L.depthAt, shelterAt: L.shelterAt, coastSize: L.MAP_SIZE, coastResolution: 160 });
  const boat = new Handling(sea);
  const pilot = new Pilot();
  let hits = 0, worst = 1, state = 0.16;
  const heard = { slam: () => {}, hit: () => void hits++ };
  boat.place(from ? L.DROP_OFF : L.START, 0.1);
  if (from) story.resume(from);
  else story.begin();
  let t = 0;
  for (; t < 1500 && story.stage !== 'end'; t += STEP) {
    state += (story.mood.sea - state) * (1 - Math.exp(-STEP * 0.055));
    sea.state = state;
    sea.time = t;
    const p = boat.hull.position;
    const at = { x: p.x, z: p.z, yaw: boat.hull.yaw, speed: boat.hull.speed };
    let helm: Helm = { throttle: 0, steer: 0, boost: false };
    if (story.stage === 'choice') {
      if (events[events.length - 1]?.type === 'choice') story.choose(route);
    } else helm = pilot.steer(STEP, at, story.target(p) ?? story.holds[0] ?? null, story.rogueIn !== null);
    boat.step(STEP, helm, state, heard, story.stage !== 'edda' && story.stage !== 'return' && story.stage !== 'adrift');
    story.update(STEP, at);
    // The beam goes round every eleven seconds.
    if (story.lampOn && Math.floor(t / 11) !== Math.floor((t - STEP) / 11)) story.reveal(() => true);
    worst = Math.min(worst, boat.hull.health);
  }
  sea.dispose();
  return { story, events, stages, hits, worst, seconds: t };
}

describe('Storm Rescue chart', () => {
  it('leaves room for the boat wherever she has to go', () => {
    const hit = { nx: 0, nz: 0, depth: 0 };
    const places = { START: L.START, DROP_OFF: L.DROP_OFF, IDA: L.IDA_START, TEETH: L.TEETH_LANDING, LIGHT: L.LIGHT_LANDING, TRAWLER: L.TRAWLER_SIDE };
    for (const [name, p] of Object.entries(places)) {
      expect(L.depthAt(p.x, p.z), `${name} depth`).toBeGreaterThan(1.6);
      expect(L.contactAt(p.x, p.z, 1.6, true, hit), `${name} clear`).toBe(false);
    }
  });

  it('keeps the houses, the station and the lighthouse on dry land', () => {
    for (const c of [...L.COTTAGES, L.LIGHTHOUSE]) expect(L.heightAt(c.x, c.z)).toBeGreaterThan(1.8);
    expect(L.shelterAt(0, 180)).toBeLessThan(0.2);
    expect(L.shelterAt(0, 420)).toBeGreaterThan(0.9);
  });
});

describe('Storm Rescue story', () => {
  it.each<[Ending, Stage[]]>([
    ['light', ['ida', 'teeth', 'home', 'choice', 'light', 'adrift', 'return', 'end']],
    ['lanterns', ['ida', 'teeth', 'home', 'choice', 'wreck', 'edda', 'return', 'end']],
  ])('can be sailed to the %s ending', (route, expected) => {
    const run = sail(route);
    expect(run.stages.map((s) => s.stage)).toEqual(expected);
    expect(run.events.at(-1)).toEqual({ type: 'end', ending: route });
    // Everyone is accounted for, whoever pulled them out.
    expect([...run.story.saved, ...run.story.otherShip].sort()).toEqual(PEOPLE.map((p) => p.id).sort());
    expect(run.worst).toBeGreaterThan(0);
  }, 60_000);

  it('takes up a checkpoint where it was left, and sends the other call from the same quay', () => {
    const first = sail('light');
    const choice = first.events.find((e) => e.type === 'checkpoint' && e.data.stage === 'choice');
    expect(choice).toBeDefined();
    const again = sail('lanterns', (choice as { data: Checkpoint }).data);
    expect(again.events.at(-1)).toEqual({ type: 'end', ending: 'lanterns' });
    expect(again.story.saved.length + again.story.otherShip.length).toBe(PEOPLE.length);
  }, 60_000);

  it('has the Nordlys bring in anyone who is left too long', () => {
    const story = new Story(() => {});
    story.resume({ stage: 'adrift', saved: ['ida', 'jonas', 'liv', 'nils', 'edda'], aboard: [], otherShip: [], elapsed: 200, route: 'light' });
    for (let t = 0; t < 230; t += STEP) story.update(STEP, { x: -300, z: 300, speed: 5, yaw: 0 });
    expect(story.otherShip.sort()).toEqual(['emeka', 'pia', 'tor']);
    expect(story.stage).toBe('return');
  });

  it('goes on to the next line when one is skipped, and says no more than it has', () => {
    const said: string[] = [];
    const story = new Story((e) => e.type === 'line' && said.push(e.line.text));
    story.begin();
    const at = { x: L.START.x, z: L.START.z, yaw: 0, speed: 0 };
    for (let i = 0; i < 40; i++) {
      story.update(STEP, at);
      story.skip();
    }
    expect(said.length).toBeGreaterThan(1);
    expect(new Set(said).size).toBe(said.length);
  });

  it('leaves nothing on its way when the player goes back to the title', () => {
    const story = new Story(() => {});
    story.begin();
    story.rogueIn = 3;
    story.rest();
    expect([story.stage, story.rogueIn, story.active, story.holds.length, story.aboard.length]).toEqual(['title', null, null, 0, 0]);
    const events: StoryEvent[] = [];
    const quiet = new Story((e) => events.push(e));
    quiet.rest();
    for (let i = 0; i < 600; i++) quiet.update(STEP, { x: 0, z: 0, yaw: 0, speed: 0 });
    expect(events).toEqual([]);
  });

  it('gives every speaker something to say in plain lines', () => {
    for (const lines of Object.values(LINES)) for (const l of lines) expect(l.text.length).toBeLessThan(150);
  });
});
