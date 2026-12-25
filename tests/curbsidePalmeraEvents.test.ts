/** Palmera's own events, with somebody taking part. (`curbsideEvents.test.ts` plays each to its end and cut short, as every place's.) */
import { afterEach, describe, expect, it } from 'vitest';
import { PALMERA_EVENTS } from '../examples/curbside-city/resort/events';
import { STAGE } from '../examples/curbside-city/resort/layout';
import { SETTING, staged, town } from './helpers/curbsideTown';

afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));

describe('Palmera’s own events', () => {
  it('are its own, each played here', () => {
    expect(PALMERA_EVENTS.map((e) => e.id).sort()).toEqual(Object.keys(SETTING).filter((k) => SETTING[k].map === 'palmera').sort());
    // And nowhere near where they belong, none of the four tied to a place comes up.
    const t = town('palmera', 3);
    t.deps.hour = 22;
    t.move(-46, 486);
    t.run(1);
    for (const id of ['yacht-adrift', 'beach-concert', 'casino-robbery', 'supercar-meet']) expect(t.events.director.specs.get(id)!.weight(t.events.world), id).toBe(0);
  });

  it('the yacht: whoever stands abreast of it on the quay catches it, and is paid', () => {
    const t = staged('yacht-adrift');
    t.run(110, (w) => { const boat = w.events.props.things.find((p) => p.kind === 'yacht'); if (boat) w.towards({ x: 261, z: boat.z }, 5, 0.5); }, () => t.state.cash > 0);
    expect(t.log.join('\n')).toContain('You caught a yacht');
  }, 60000);

  it('the band knows who is in the front row, and a shot ends the concert', () => {
    const t = staged('beach-concert');
    t.run(60, (w) => w.towards({ x: STAGE.x - 13, z: STAGE.z }, 4), () => t.state.cash > 0);
    expect(t.log.join('\n')).toContain('You were in the front row');
    t.events.noise('shot', STAGE.x - 13, STAGE.z, true);
    expect(t.run(20, undefined, () => t.events.director.live.length === 0)).toBe(true);
    expect(t.state.gossip.join()).toContain('Shots at the beach concert');
  }, 60000);

  it('the casino: left alone, they get away with it and the police go after them', () => {
    const t = staged('casino-robbery');
    t.run(60, undefined, () => t.state.gossip.some((g) => g.includes('front door')));
    expect(t.state.gossip.join()).toContain('Walked out the front door');
    expect(t.log.join('\n')).toContain('Robbery at the casino');
    t.run(2);
    expect(t.traffic.agents.some((a) => a.archetype === 'police' && a.call)).toBe(true);
  }, 60000);
});
