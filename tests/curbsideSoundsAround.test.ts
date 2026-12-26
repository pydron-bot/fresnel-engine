import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CitySounds, CurbsideAudioBus, type CityHeard } from '../examples/curbside-city/citySounds';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { SOUND_WALL_HEIGHT, SOUND_WALL_TAGS } from '../examples/curbside-city/police';
import { barsOpen, SoundsAround, type GroundLookups } from '../examples/curbside-city/soundsAround';
import { CollisionWorld, locate, WideSound, type PlayOptions } from '../src/index';
import { SURFACE, type CityMapFile } from '../src/kits/urban/index';
import { FakeAudio, type FakeNode, type FakeParam } from './helpers/fakeAudio';

const file = (id: string) => JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile;
const heard = (over: Partial<CityHeard> = {}): CityHeard => ({
  dt: 0.1, x: 0, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0, live: true, night: 0, rain: 0, gust: 0, place: 'city', footing: 'paved', trees: 0, crowd: null, bar: null, brook: new WideSound(), falls: new WideSound(), road: new WideSound(), hearth: null,
  shore: new WideSound(), engine: null, walking: 0, sirens: [], cars: [], alarms: [], fires: [], heli: null, ...over,
});
const around = (id: string, ground: Partial<GroundLookups> = {}) => {
  const map = file(id);
  const graph = graphFromMap(map);
  return { map, graph, at: new SoundsAround(id, map, graph, { surface: null, sand: null, forest: [], ...ground }) };
};
const player = () => {
  const loops: string[] = [], plays: string[] = [];
  const kit = { has: () => true, prepare: async () => {}, play: (n: string) => (plays.push(n), true), loop: (_: string, n: string) => (loops.push(n), true), wide: (_: string, n: string) => (loops.push(n), true), ear: {}, step() {} };
  return { loops, plays, sounds: new CitySounds({ isEnabled: true, kit } as unknown as CurbsideAudioBus, () => 0.5) };
};

describe('what there is to hear', () => {
  it('knows the ground underfoot', () => {
    const low = around('lowkey', { sand: (x) => (x > 5000 ? 5 : -5) });
    const e = low.graph.edges[0];
    const i = e.xs.length >> 1;
    expect(low.at.footing(e.xs[i], e.zs[i])).toBe('paved');
    expect(low.at.footing(6000, 0)).toBe('sand');
    const ridge = around('northridge', { surface: (x) => (x > 0 ? SURFACE.gravel : SURFACE.forest) });
    expect(ridge.at.footing(5000, 0)).toBe('loose');
    expect(ridge.at.footing(-5000, 0)).toBe('grass');
  });

  it('finds the bars at night, trees near by and company', () => {
    const { map, at } = around('lowkey');
    const bar = map.lots.find((l) => /TIKI/.test((l as { sign?: string }).sign ?? ''))!;
    const h = heard({ x: bar.x, z: bar.z });
    at.update(h, 1, [], 22);
    expect(h.bar).not.toBeNull();
    at.update(h, 1, [], 11);
    expect(h.bar).toBeNull();
    expect([barsOpen(1), barsOpen(4)]).toEqual([true, false]);
    const palm = map.props!.find((p) => p.kind === 'palm')!;
    h.x = palm.x;
    h.z = palm.z;
    const people = [0, 1, 2, 3].map((i) => ({ x: h.x + i, z: h.z, mode: i === 3 ? 'flee' : 'walk' }));
    for (let i = 0; i < 12; i++) at.update(h, 1, people, 11);
    expect(h.trees).toBeGreaterThan(0.4);
    expect(h.crowd?.n).toBe(3);
  });
});

describe('a place’s haunts', () => {
  it('Palmera’s organ turns on the pier until late, the band plays by night, and the café street talks', () => {
    const { at } = around('palmera'), sounds = (x: number, z: number, hour: number) => { const h = heard({ x, z }); at.update(h, 1, [], hour); return h.haunts!.map((q) => q.sound).sort(); };
    expect(sounds(-440, 60, 15)).toEqual(['murmur', 'organ']);
    expect(sounds(-440, 60, 0.5)).toContain('organ');
    expect(sounds(-440, 60, 5)).toEqual([]);
    expect(sounds(-250, 150, 22)).toEqual(['band', 'murmur']);
    expect(sounds(-250, 150, 15)).not.toContain('band');
    expect(sounds(800, -420, 22)).toEqual([]);
    // Wherever you stand among the tables they are round you, not off at the middle.
    const h = heard({ x: -120, z: 178 });
    at.update(h, 1, [], 12);
    const tables = h.haunts!.find((q) => q.sound === 'murmur')!;
    expect(Math.hypot(tables.x - h.x, tables.z - h.z)).toBeLessThan(0.5);
    const p = player();
    p.sounds.frame(h);
    expect(p.loops).toContain('murmur');
  });

  it('no house dulls the talk of a whole street of tables, as one does a band', async () => {
    const audio = Object.assign(new FakeAudio(), { decodeAudioData: async () => ({ duration: 2, numberOfChannels: 1 }) }), bus = new CurbsideAudioBus();
    bus.kit.options.walls = { blocked: () => true };
    vi.spyOn(bus, 'isEnabled', 'get').mockReturnValue(true);
    vi.spyOn(bus, 'context', 'get').mockReturnValue(audio.context);
    vi.spyOn(bus, 'output', 'get').mockReturnValue(audio.node('out') as unknown as GainNode);
    bus.kit.add(new Map(['murmur', 'band'].map((n) => [n, [{ data: new Uint8Array(4), loop: 1.6 }]])));
    const sounds = new CitySounds(bus, () => 0.5), h = heard({ haunts: [{ sound: 'murmur', x: 12, z: 0, gain: 1 }, { sound: 'band', x: 12, z: 0, gain: 1 }] });
    sounds.frame(h);
    await bus.kit.prepare(['murmur', 'band']);
    for (let i = 0; i < 20; i++) {
      audio.currentTime += 0.1;
      sounds.frame(h);
    }
    // The low-pass each plays into.
    const [talk, band] = audio.started.map(({ node }) => (([...node.to][0] as FakeNode).frequency as FakeParam).at(audio.currentTime));
    expect(audio.started).toHaveLength(2);
    expect(talk).toBeGreaterThan(8000);
    expect(band).toBeLessThan(950);
  });
});

describe('the places’ sounds', () => {
  it('gives each map its own air, and steps by the ground', () => {
    for (const [place, bed] of [['city', 'city_day'], ['island', 'island_day'], ['country', 'country_day']] as const) {
      const p = player();
      p.sounds.frame(heard({ place }));
      expect(p.loops.filter((n) => n.endsWith('_day'))).toEqual([bed]);
    }
    for (const [footing, step] of [['paved', 'step'], ['grass', 'step_grass'], ['loose', 'step_loose'], ['sand', 'step_sand']] as const) {
      const p = player();
      for (let i = 0; i < 20; i++) p.sounds.frame(heard({ footing, walking: 3 }));
      expect(new Set(p.plays.filter((n) => n.startsWith('step')))).toEqual(new Set([step]));
    }
  });

  it('a fast car going by rushes past once; one waiting beside you does not', () => {
    const p = player();
    for (let t = -4; t < 4; t += 0.1) p.sounds.frame(heard({ cars: [{ id: 1, x: 4, z: t * 14, speed: 14 }, { id: 2, x: 3, z: 0, speed: 0 }] as never }));
    expect(p.plays.filter((n) => n === 'passby')).toHaveLength(1);
  });
});

describe('where the city’s sounds are', () => {
  const put = () => {
    const at = new Map<string, PlayOptions>(), sides = new Map<string, WideSound>();
    const kit = { ear: {} as Record<string, unknown>, has: () => true, prepare: async () => {}, step() {}, play: () => true, wide: (_: string, n: string, w: WideSound) => (sides.set(n, w), true), loop: (_: string, n: string, o: PlayOptions = {}) => (at.set(n, { ...o }), true) };
    return { at, sides, kit, sounds: new CitySounds({ isEnabled: true, kit } as unknown as CurbsideAudioBus, () => 0.5) };
  };

  it('sirens, cars and the helicopter bring their speed along, and the ear has the player’s', () => {
    const { at, kit, sounds } = put();
    sounds.frame(heard({
      x: 3, z: 4, vx: 6, vz: -2, sirens: [{ id: 1, x: 20, z: 0, vx: -15, vz: 1, kind: 'police' }], heli: { x: 5, y: 24, z: 9, vx: 3, vz: 0 },
    }));
    expect(at.get('siren_police')).toMatchObject({ x: 20, z: 0, vx: -15, vz: 1 });
    expect(at.get('heli')).toMatchObject({ x: 5, y: 24, z: 9, vx: 3 });
    expect(kit.ear).toMatchObject({ x: 3, z: 4, vx: 6, vz: -2 });
  });

  it('the sea comes from its side, and the ear follows the view as slowly as the game says', () => {
    const { at, sides, kit, sounds } = put(), shore = new WideSound(), road = new WideSound();
    shore.level = road.level = 0.5;
    sounds.frame(heard({ ease: 0.2, behind: 0.5, shore, road }));
    expect(kit.ear).toMatchObject({ ease: 0.2, behind: 0.5 });
    expect(sides.get('sea')).toBe(shore);
    expect(sides.get('traffic')).toBe(road);
    expect(at.has('sea')).toBe(false);
  });

  it('what is on the right of the picture is heard on the right, whichever way the camera looks', () => {
    const { kit, sounds } = put(), out = { gain: 0, pan: 0, cutoff: 0 };
    for (let a = 0; a < 6.2; a += 0.5) {
      const dirX = Math.sin(a), dirZ = Math.cos(a);
      sounds.frame(heard({ dirX, dirZ }));
      // The right of a camera that looks along (dx, dz), up being y.
      const right = { x: -dirZ * 30, z: dirX * 30 }, ear = kit.ear as unknown as Parameters<typeof locate>[0];
      expect(locate(ear, right.x, NaN, right.z, 8, 90, out).pan).toBeGreaterThan(0.7);
      expect(locate(ear, -right.x, NaN, -right.z, 8, 90, out).pan).toBeLessThan(-0.7);
    }
  });

  it('houses muffle; rails, cars and lorries that drive by do not', () => {
    const world = new CollisionWorld(16), over = (tag: string, high: number) => {
      world.clear();
      world.addBoxCenter('a', 0, 10, 20, 2, tag, high);
      return world.blocks(0, 1.6, 0, 0, 1.6, 20, SOUND_WALL_TAGS, SOUND_WALL_HEIGHT);
    };
    expect(over('building', 8)).toBe(true);
    expect(over('building', 1)).toBe(false);
    for (const tag of ['trailer', 'vehicle', 'player']) expect(over(tag, 4), tag).toBe(false);
  });
});
