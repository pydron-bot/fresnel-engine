import { afterEach, describe, expect, it } from 'vitest';
import { CATALOGUE } from '../examples/curbside-city/events/catalogue';
import { PLACES } from '../examples/curbside-city/places/index';
import { SETTING, expectNoTrace, staged, steal } from './helpers/curbsideTown';

// Let the test runner hear from us between tests: a minute without a word and it gives this file up.
afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));

/** The country's, and each place's own. */
const EVENTS = [...CATALOGUE, ...Object.values(PLACES).flatMap((p) => p.life.events ?? [])];

describe('the catalogue', () => {
  it('has at least twenty-four different events, every one of them for somewhere', () => {
    expect(CATALOGUE.length).toBeGreaterThanOrEqual(24);
    expect(new Set(EVENTS.map((e) => e.id)).size).toBe(EVENTS.length);
    for (const id of Object.keys(SETTING)) expect(EVENTS.some((e) => e.id === id), id).toBe(true);
  });

  describe.each(EVENTS.map((e) => e.id))('%s', (id) => {
    it('happens, ends by itself and leaves nothing behind', () => {
      const t = staged(id);
      let most = 0;
      const over = t.run(330, undefined, () => {
        most = Math.max(most, t.events.props.things.length + t.events.props.waters.length);
        for (const a of t.traffic.agents) if (!Number.isFinite(a.x + a.z + a.yaw + a.speed)) throw Error(`a car is nowhere: ${a.archetype}`);
        for (const p of t.crowd.pedestrians) if (!Number.isFinite(p.x + p.z + p.yaw)) throw Error('somebody is nowhere');
        return t.events.director.live.length === 0;
      });
      if (process.env.EVENT_LOG) console.log(id, t.deps.simTime.toFixed(0), 's,', most, 'things\n ', t.log.join('\n  '));
      expect(over, 'still going').toBe(true);
      expectNoTrace(t);
      // Nobody is looking: what lay about is soon gone too.
      t.run(60, undefined, () => t.events.props.things.length === t.events.everyday.counts.boards + t.events.everyday.counts.pigeons && t.events.world.tidied);
      expect(t.events.props.waters).toHaveLength(0);
    }, 60000);

    it('goes back to nothing when it is cut short with the player in the middle of it', () => {
      const t = staged(id);
      t.run(14, (w) => { const m = w.events.mark ?? w.events.director.live[0]?.run as unknown as { x: number; z: number } | undefined; if (m) w.towards(m, 13, 3); });
      t.events.stop();
      expectNoTrace(t);
      expect(t.events.props.things).toHaveLength(0);
    }, 30000);

    it('lets go of its cars when the player drives them off, and ends without them', () => {
      const t = staged(id);
      t.run(3);
      // Every few seconds they come for whatever it holds by then.
      for (let k = 0; k < 6; k++) {
        const held = t.traffic.agents.filter((a) => a.sceneLocked);
        for (const a of held) steal(t, a);
        t.run(0.2);
        expect(held.filter((a) => a.sceneLocked)).toEqual([]);
        const put = held.map((a) => ({ a, x: a.x, z: a.z }));
        t.run(5);
        if (put.length) expect(put.some(({ a, x, z }) => Math.hypot(a.x - x, a.z - z) > 1), 'left standing where the town put it').toBe(true);
      }
      expect(t.run(330, undefined, () => t.events.director.live.length === 0), 'still going').toBe(true);
      expectNoTrace(t);
    }, 60000);
  });
});
