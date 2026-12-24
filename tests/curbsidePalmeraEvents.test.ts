/** Palmera's own events, each played where it happens: to its end, cut short, and with somebody taking part. */
import { afterEach, describe, expect, it } from 'vitest';
import { PALMERA_EVENTS } from '../examples/curbside-city/resort/events';
import { COURT, STAGE } from '../examples/curbside-city/resort/layout';
import { expectNoTrace, town, type Town } from './helpers/curbsideTown';

afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));

/** Where the player is for each, and the hour. */
const AT: Record<string, { x: number; z: number; hour: number; foot?: boolean; to?: { x: number; z: number } }> = {
  'yacht-adrift': { x: 224, z: 150, hour: 14, foot: true, to: { x: 260, z: 118 } },
  'supercar-meet': { x: -178, z: -20, hour: 21 },
  'beach-concert': { x: -196, z: 160, hour: 22, foot: true, to: { x: STAGE.x - 13, z: STAGE.z } },
  'casino-robbery': { x: -88, z: 64, hour: 23, to: { x: COURT.x + 8, z: 24 } },
  'wrong-keys': { x: -88, z: -120, hour: 15 },
};

function begin(id: string): Town {
  const spot = AT[id];
  for (let seed = 1; seed < 9; seed++) {
    const t = town('palmera', seed, { extra: PALMERA_EVENTS });
    t.deps.hour = spot.hour;
    t.deps.night = spot.hour > 20 ? 1 : 0;
    t.deps.playerInCar = !spot.foot;
    t.events.director.held = true;
    t.now.held = true;
    t.move(spot.x, spot.z);
    t.crowd.seedAround(spot.x, spot.z);
    for (let k = 0; k < 6; k++) {
      t.run(1);
      if (t.events.director.specs.get(id)!.weight(t.events.world) > 0 && t.events.start(id)) return t;
    }
  }
  throw Error(`${id} never found anywhere to happen`);
}

describe('Palmera’s own events', () => {
  it('are its own, each played here', () => {
    expect(PALMERA_EVENTS.map((e) => e.id).sort()).toEqual(Object.keys(AT).sort());
    // And nowhere near where they belong, none of the four tied to a place comes up.
    const t = town('palmera', 3, { extra: PALMERA_EVENTS });
    t.deps.hour = 22;
    t.move(-46, 486);
    t.run(1);
    for (const id of ['yacht-adrift', 'beach-concert', 'casino-robbery', 'supercar-meet']) expect(t.events.director.specs.get(id)!.weight(t.events.world), id).toBe(0);
  });

  it.each(PALMERA_EVENTS.map((e) => e.id))('%s happens, ends by itself and leaves nothing behind', (id) => {
    const t = begin(id);
    const over = t.run(330, undefined, () => {
      for (const p of t.crowd.pedestrians) if (!Number.isFinite(p.x + p.z + p.yaw)) throw Error('somebody is nowhere');
      for (const a of t.traffic.agents) if (!Number.isFinite(a.x + a.z + a.yaw + a.speed)) throw Error('a car is nowhere');
      return t.events.director.live.length === 0;
    });
    expect(over, 'still going').toBe(true);
    expectNoTrace(t);
    expect(t.state.gossip.length + t.log.length).toBeGreaterThan(0);
  }, 60000);

  it.each(PALMERA_EVENTS.map((e) => e.id))('%s goes back to nothing when it is cut short', (id) => {
    const t = begin(id);
    t.run(12, (w) => { if (AT[id].to) w.towards(AT[id].to!, 10, 1); });
    t.events.stop();
    expectNoTrace(t);
  }, 30000);

  it('the yacht: whoever stands abreast of it on the quay catches it, and is paid', () => {
    const t = begin('yacht-adrift');
    t.run(110, (w) => { const boat = w.events.props.things.find((p) => p.kind === 'yacht'); if (boat) w.towards({ x: 261, z: boat.z }, 5, 0.5); }, () => t.state.cash > 0);
    expect(t.log.join('\n')).toContain('You caught a yacht');
  }, 60000);

  it('the band knows who is in the front row, and a shot ends the concert', () => {
    const t = begin('beach-concert');
    t.run(60, (w) => w.towards({ x: STAGE.x - 13, z: STAGE.z }, 4), () => t.state.cash > 0);
    expect(t.log.join('\n')).toContain('You were in the front row');
    t.events.noise('shot', STAGE.x - 13, STAGE.z, true);
    expect(t.run(20, undefined, () => t.events.director.live.length === 0)).toBe(true);
    expect(t.state.gossip.join()).toContain('Shots at the beach concert');
  }, 60000);

  it('the casino: left alone, they get away with it and the police go after them', () => {
    const t = begin('casino-robbery');
    t.run(60, undefined, () => t.state.gossip.some((g) => g.includes('front door')));
    expect(t.state.gossip.join()).toContain('Walked out the front door');
    expect(t.log.join('\n')).toContain('Robbery at the casino');
    t.run(2);
    expect(t.traffic.agents.some((a) => a.archetype === 'police' && a.call)).toBe(true);
  }, 60000);
});
