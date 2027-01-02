import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptiveScore, allAtOnce, MUSIC_LAYERS, musicDrumSteps, songSeconds, type MusicDef, type SoundDesk } from '../src/index';
import { TunnelSound } from '../examples/curbside-city/soundDesks';
import { checkPiece, likeness, writtenNotes } from '../scripts/audio/score-check';
import { onAir } from '../examples/curbside-city/music/carRadio';
import { allMusic } from '../examples/curbside-city/music/catalogue';
import { STINGS, sting, stingDrums } from '../examples/curbside-city/music/cues';
import { LEVELS, stampOf } from '../examples/curbside-city/music/levels';
import { PLACES, placeFor, placeList } from '../examples/curbside-city/places';
import { PLACE_THEMES, SCORE_MOODS } from '../examples/curbside-city/music/places';
import { radioSignal } from '../examples/curbside-city/music/signal';
import { ALL_STATIONS, CURBSIDE_STATIONS, CurbsideAudioController, moodOf, tensionOf, type MusicScene } from '../examples/curbside-city/radioAudio';
import { FakeAudio } from './helpers/fakeAudio';

const music = allMusic();
const songs = ALL_STATIONS.flatMap((s) => s.tracks.map((t) => t.music));
const themes = Object.values(PLACE_THEMES);

describe('the music as written', () => {
  it('has a song for each title on the dial, minutes long, with a form of its own', () => {
    expect(songs).toHaveLength(36);
    expect(new Set(songs.map((m) => m.id)).size).toBe(36);
    for (const m of songs) {
      expect(songSeconds(m), m.id).toBeGreaterThan(58);
      expect(new Set(m.form!.split(/\s+/)).size, m.id).toBeGreaterThanOrEqual(3);
      expect(m.score!.some((p) => p.bars.some((b) => b.line)), m.id).toBe(true);
    }
  });

  it('keeps its tunes in key and its parts out of each other\'s way', () => {
    for (const m of Object.values(music)) {
      const c = checkPiece(m);
      expect(c.inKey, m.id + ' in key').toBeGreaterThan(0.88);
      expect(c.rub, m.id + ' against its chords').toBeLessThan(0.14);
      expect(c.clash, m.id + ' between parts').toBeLessThan(0.14);
    }
  });

  it('gives no two songs the same tune, and no song another\'s sound', () => {
    for (let i = 0; i < songs.length; i++) {
      for (let k = i + 1; k < songs.length; k++) {
        const l = likeness(songs[i], songs[k]);
        expect(l.tune, `${songs[i].id} / ${songs[k].id}`).toBeLessThan(0.25);
        expect(l.all, `${songs[i].id} / ${songs[k].id}`).toBeLessThan(0.35);
      }
    }
  });

  it('writes each place\'s four themes on one grid, so that one can take over from another at any bar', () => {
    for (const moods of themes) {
      const [first, ...rest] = SCORE_MOODS.map((m) => moods[m]);
      for (const m of rest) {
        expect([m.key, m.pulseRate, m.barSteps, songSeconds(m)]).toEqual([first.key, first.pulseRate, first.barSteps, songSeconds(first)]);
        expect(m.overlays).toEqual(first.overlays);
      }
      // Room to breathe: the tune is there for well under half of it.
      for (const mood of SCORE_MOODS) {
        const steps = writtenNotes(moods[mood]).filter((n) => n.part === 'lead').reduce((s, n) => s + n.steps, 0);
        expect(steps / ((songSeconds(moods[mood]) * moods[mood].pulseRate! * 4) / 60), moods[mood].id).toBeLessThan(0.45);
      }
    }
    expect(new Set(themes.map((t) => `${t.day.key} ${t.day.pulseRate}`)).size).toBe(themes.length);
  });

  it('makes every sting in any key at any pace', () => {
    for (const name of STINGS) {
      for (const [key, bpm] of [['D minor', 126], ['G major', 112], ['Bb phrygian', 170], ['A dorian', 80], ['A mixolydian', 92]] as const) {
        const m = sting(name, key, bpm);
        const c = checkPiece(m);
        expect(c.inKey, `${name} in ${key}`).toBeGreaterThan(0.75);
        expect(bpm / m.pulseRate!).toBeOneOf([1, 2]);
        expect(sting(name, key, bpm)).toBe(m);
      }
    }
  });

  it('is levelled: every piece has a trim measured on what it is now', () => {
    for (const m of Object.values(music)) {
      expect(LEVELS[m.id!], m.id).toBeDefined();
      expect(LEVELS[m.id!]!.stamp, `${m.id} has changed: run scripts/curbside-music.mjs --write-levels`).toBe(stampOf(m));
    }
  });
});

describe('the radio as broadcast', () => {
  it('goes round its songs whether anyone listens or not', () => {
    const st = ALL_STATIONS[0];
    let t = 1000 - onAir(st, 1000).into;
    const heard: number[] = [];
    for (let i = 0; i < 5; i++) {
      const now = onAir(st, t + 0.001);
      heard.push(now.index);
      expect(now.into).toBeLessThan(0.01);
      t += now.left + 0.001;
    }
    expect(new Set(heard.slice(0, 4)).size).toBe(4);
    expect(heard[4]).toBe(heard[0]);
  });

  it('has a local station for each place that has one', () => {
    const homes = ALL_STATIONS.map((s) => s.home).filter(Boolean);
    expect([...homes].sort()).toEqual(['city', 'lowkey', 'northpass', 'northridge', 'palmera', 'sterling']);
    expect(ALL_STATIONS.slice(0, 7)).toEqual(CURBSIDE_STATIONS);
  });

  it('loses its signal between two portals, and only there', () => {
    const at = radioSignal({ props: [{ kind: 'tunnel_portal', x: 0, z: 0 }, { kind: 'tunnel_portal', x: 200, z: 0 }, { kind: 'bench', x: 5, z: 5 }] });
    expect(at(-20, 0)).toBe(1);
    expect(at(20, 1)).toBeLessThan(0.7);
    expect(at(100, 2)).toBe(0);
    expect(at(100, 40)).toBe(1);
    const alone = radioSignal({ props: [{ kind: 'tunnel_portal', x: 0, z: 0 }] });
    expect(alone(2, 0)).toBeLessThan(0.5);
    expect(alone(60, 0)).toBe(1);
    expect(radioSignal({})(3, 4)).toBe(1);
  });
});

describe('what the music follows', () => {
  it('grows tenser with the stars, a race, a job\'s progress and an event', () => {
    const calm = { race: false, job: null };
    const by = [0, 1, 2, 3, 4, 5].map((s) => tensionOf(s, 999, calm));
    expect([...by].sort((a, b) => a - b)).toEqual(by);
    expect(by[0]).toBe(0);
    expect(tensionOf(2, 10, calm)).toBeGreaterThan(by[2]);
    expect(tensionOf(0, 999, { race: true, job: null })).toBeGreaterThan(0.6);
    expect(tensionOf(0, 999, { race: false, job: 1 })).toBeGreaterThan(tensionOf(0, 999, { race: false, job: 0 }));
    expect(tensionOf(0, 999, calm, 0.3)).toBeCloseTo(0.3);
    // What is going on in the street: more than nothing, less than a race.
    expect(tensionOf(0, 999, { ...calm, event: 1 })).toBeGreaterThan(tensionOf(0, 999, { ...calm, event: 0.4 }));
    expect(tensionOf(0, 999, { ...calm, event: 1 })).toBeLessThan(tensionOf(0, 999, { race: true, job: null }));
    expect(tensionOf(5, 5, { race: true, job: 1 }, 0.3)).toBe(1);
  });

  it('gives every map a theme, and one of a player\'s own the City\'s', () => {
    for (const p of placeList) expect(PLACE_THEMES, p.id).toHaveProperty(p.air.score);
    expect(PLACES.sterling.air.score).toBe('sterling');
    expect(placeFor('my-own-map').air.score).toBe('city');
  });

  it('knows day, dusk, night and rain, and does not flicker between them', () => {
    expect(moodOf(13, 0, 0)).toBe('day');
    expect(moodOf(18.5, 0.3, 0)).toBe('dusk');
    expect(moodOf(23, 1, 0)).toBe('night');
    expect(moodOf(13, 0, 0.6)).toBe('rain');
    expect(moodOf(13, 0, 0.2, 'rain')).toBe('rain');
    expect(moodOf(13, 0, 0.2, 'day')).toBe('day');
    expect(moodOf(22, 0.78, 0, 'night')).toBe('night');
    expect(moodOf(20.6, 0.78, 0, 'dusk')).toBe('dusk');
  });
});

describe('CurbsideAudioController', () => {
  const made: CurbsideAudioController[] = [];
  afterEach(() => { made.splice(0).forEach((c) => c.dispose()); vi.useRealTimers(); });
  const scene = (o: Partial<MusicScene> = {}): MusicScene => ({ map: 'city', theme: 'city', hour: 13, night: 0, rain: 0, car: null, parked: null, race: false, job: null, afterHours: false, ...o });
  const setup = () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T12:00:20Z'));
    const ctx = new FakeAudio();
    const radio = new CurbsideAudioController();
    made.push(radio);
    radio.setVolumes(0.42, 0.65);
    radio.setPlayback(ctx.context);
    /** `seconds` of play with this going on. */
    const play = (seconds: number, s: MusicScene, stars = 0): void => {
      for (let t = 0; t < seconds; t += 0.06) {
        ctx.currentTime += 0.06;
        radio.update(0.06, stars, 999, false, s);
        vi.advanceTimersByTime(60);
      }
    };
    return { ctx, radio, play };
  };
  const driving = { car: { open: false, speed: 10, signal: 1 } };

  it('plays the place\'s theme on foot and the radio in the car', () => {
    const { radio, play } = setup();
    play(3, scene());
    expect(radio.playing).toMatchObject({ score: 'city-day', radio: null });
    play(5, scene(driving));
    expect(radio.playing.radio).not.toBeNull();
    expect(radio.playing.score).toBeNull();
    expect(CURBSIDE_STATIONS[0].tracks.map((t) => t.title)).toContain(radio.getNowPlaying()!.title);
    expect(music[radio.playing.radio!].name).toBe(radio.getNowPlaying()!.title);
  });

  it('does not start the score under a radio that is on from the first', () => {
    const { radio, play } = setup();
    for (let i = 0; i < 30; i++) {
      play(0.06, scene(driving));
      expect(radio.playing.score).toBeNull();
    }
    expect(radio.playing.radio).not.toBeNull();
  });

  it('leaves the radio on in the car for a while after getting out, then the score takes over', () => {
    const { radio, play } = setup();
    // One object written over, as the game does it.
    const live = scene(driving);
    play(4, live);
    Object.assign(live, scene({ parked: { distance: 6, pan: 0 } }));
    play(4, live);
    expect(radio.playing.radio).not.toBeNull();
    play(4, scene({ parked: { distance: 40, pan: 0 } }));
    expect(radio.playing.radio).toBeNull();
    expect(radio.playing.score).toBe('city-day');
    // Coming back to the parked car does not switch its radio on.
    play(3, scene({ parked: { distance: 5, pan: 0 } }));
    expect(radio.playing.radio).toBeNull();
  });

  it('drives to the score with the radio off, and changes theme with the place and the hour', () => {
    const { radio, play } = setup();
    for (let i = 0; i < ALL_STATIONS.length; i++) radio.cycleStation();
    expect(radio.getStationLabel()).toBe('RADIO OFF');
    expect(radio.getNowPlaying()).toBeNull();
    play(4, scene(driving));
    expect(radio.playing).toMatchObject({ score: 'city-day', radio: null });
    play(12, scene({ ...driving, night: 1, hour: 23 }));
    expect(radio.playing.score).toBe('city-night');
    play(6, scene({ ...driving, map: 'palmera', theme: 'palmera', night: 1, hour: 23 }));
    expect(radio.playing.score).toBe('palmera-night');
    play(6, scene({ ...driving, night: 1, hour: 23, afterHours: true }));
    expect(radio.playing.score).toBe('after-hours');
    play(4, scene(driving), 4);
    expect(radio.playing.stage).toBeGreaterThanOrEqual(3);
  });

  it('lets go of the chase when the run is over, without a word about the stars', () => {
    const { ctx, radio, play } = setup();
    play(6, scene(), 4);
    expect(radio.playing.stage).toBeGreaterThanOrEqual(3);
    radio.playSting('wasted');
    // The card is up and the game says nothing: the chase is over all the same.
    ctx.currentTime += 0.06;
    vi.advanceTimersByTime(60);
    expect(radio.playing.stage).toBe(0);
    const kinds = vi.spyOn(radio, 'playSting');
    play(3, scene(), 4);
    play(2, scene(), 0);
    expect(kinds).not.toHaveBeenCalled();
    play(12, scene(), 0);
    expect(radio.playing.stage).toBe(0);
    play(1, scene(), 3);
    expect(kinds).toHaveBeenCalledWith('heat');
  });

  it('starts on the version for the hour it arrives at', () => {
    const { radio, play } = setup();
    play(1, scene({ night: 1, hour: 23 }));
    expect(radio.playing.score).toBe('city-night');
    // On the next bar in the new place: no stop by day there on the way.
    play(4, scene({ map: 'northpass', theme: 'northpass', rain: 0.8 }));
    expect(radio.playing.score).toBe('northpass-rain');
  });

  it('goes from one place to the next with its song playing over the change, and a phrase on arriving', () => {
    const { ctx, radio, play } = setup();
    play(5, scene(driving));
    const song = radio.playing.radio;
    radio.brace(3);
    // Written far enough ahead that nothing is missing should the first frames over there be late.
    const at = [...new Set(ctx.started.map((s) => s.at))].filter((t) => t >= ctx.currentTime).sort((a, b) => a - b);
    expect(at.at(-1)! - ctx.currentTime).toBeGreaterThan(2);
    expect(Math.max(...at.slice(1).map((t, i) => t - at[i]))).toBeLessThan(1.2);
    radio.playSting('crossing');
    expect(radio.stings).toEqual({ crossing: 1 });
    play(1, scene({ ...driving, map: 'lowkey', theme: 'lowkey' }));
    expect(radio.playing.radio).toBe(song);
  });

  it('names the song that is on, not the one readied to follow it', () => {
    const { radio, play } = setup();
    play(3, scene(driving));
    const first = radio.getNowPlaying()!.title;
    for (let t = 0; t < 400 && music[radio.playing.radio!].name === first; t += 1) {
      expect(radio.getNowPlaying()!.title).toBe(first);
      play(1, scene(driving));
    }
    expect(radio.getNowPlaying()!.title).not.toBe(first);
    expect(music[radio.playing.radio!].name).toBe(radio.getNowPlaying()!.title);
  });

  it('keeps the dial where the player left it from one visit to the next', () => {
    const { radio } = setup();
    expect(radio.dial).toBeNull();
    radio.cycleStation();
    expect(radio.dial).toBe(ALL_STATIONS[1].id);
    const next = new CurbsideAudioController();
    next.restoreDial(radio.dial!);
    next.localStation('palmera');
    expect(next.getStationLabel()).toBe(ALL_STATIONS[1].name);
    next.restoreDial('off');
    expect([next.getStationLabel(), next.dial]).toEqual(['RADIO OFF', 'off']);
    const fresh = new CurbsideAudioController();
    fresh.restoreDial('a station long gone');
    fresh.restoreDial(undefined);
    fresh.localStation('palmera');
    expect([fresh.getStationLabel(), fresh.dial]).toEqual(['CALOR 101.7', null]);
  });

  it('the radio is dead air while the city has no power, also when the job began before there was sound', () => {
    vi.useFakeTimers();
    const hiss = (c: CurbsideAudioController): number => (c as unknown as { staticGain: { gain: { at(t: number): number } }; ctx: { currentTime: number } }).staticGain.gain.at((c as unknown as { ctx: { currentTime: number } }).ctx.currentTime);
    const early = new CurbsideAudioController();
    made.push(early);
    early.setBlackout(true);
    early.setPlayback(new FakeAudio().context);
    expect(hiss(early)).toBeGreaterThan(0);
    const { ctx, radio, play } = setup();
    play(4, scene(driving));
    expect(radio.playing.radio).not.toBeNull();
    expect(hiss(radio)).toBe(0);
    // Begun while paused: heard once play goes on.
    radio.setPlayback(null);
    radio.setBlackout(true);
    radio.setPlayback(ctx.context);
    play(4, scene(driving));
    expect([radio.playing.radio, hiss(radio) > 0]).toEqual([null, true]);
    radio.setBlackout(false);
    play(4, scene(driving));
    expect(radio.playing.radio).not.toBeNull();
    expect(hiss(radio)).toBeLessThan(0.001);
  });

  it('breaks the station up in a tunnel and puts the music next door behind the pause sheet, and mends both', () => {
    const { ctx, radio, play } = setup();
    const desk = (): SoundDesk => (radio as unknown as { desk: SoundDesk }).desk;
    const rack = (strip: string): string[] => (desk().state.strips![strip].rack ?? []).map((e) => e.id);
    play(4, scene(driving));
    const volume = desk().state.strips!.radio.volume;
    expect([desk().at, rack('radio')]).toEqual(['', []]);
    play(2, scene({ car: { open: false, speed: 10, signal: 0.2 } }));
    expect([desk().at, rack('radio')]).toEqual(['tunnel', ['case', 'worn', 'one']]);
    expect(desk().state.strips!.radio.volume).toBe(volume);
    // Waiting in the mouth: neither in nor out.
    play(1, scene({ car: { open: false, speed: 0, signal: 0.8 } }));
    expect(desk().at).toBe('tunnel');
    play(2, scene(driving));
    expect([desk().at, rack('radio')]).toEqual(['', []]);
    radio.setPlayback(null);
    radio.setVolumes(0.2, 0.65);
    ctx.currentTime += 0.6;
    vi.advanceTimersByTime(600);
    expect([desk().at, rack('radio'), rack('score')]).toEqual(['paused', ['wall'], ['wall']]);
    radio.setPlayback(ctx.context);
    play(1, scene(driving));
    expect([desk().at, rack('radio')]).toEqual(['', []]);
    // The slider moved behind the sheet, and stays where it was put.
    expect(desk().state.strips!.radio.volume).toBeCloseTo(volume! * (0.2 / 0.42), 5);
  });

  it('gives the street the walls of a tunnel, and nothing before the first one', () => {
    const ctx = new FakeAudio(), street = ctx.createGain(), tunnel = new TunnelSound(), nodes = ctx.nodes.length;
    const go = (seconds: number, depth: number): void => { for (let t = 0; t < seconds; t += 0.05) tunnel.step(0.05, depth, ctx.context, street as unknown as AudioNode, true); };
    street.to.add(ctx.destination);
    go(1, 0);
    expect(ctx.nodes).toHaveLength(nodes);
    go(1.5, 0.9);
    expect([tunnel.at, street.to.size, street.to.has(ctx.destination)]).toEqual(['tunnel', 2, true]);
    go(2, 0);
    expect(tunnel.at).toBe('');
    tunnel.dispose();
    expect([...street.to]).toEqual([ctx.destination]);
  });

  it('goes on after a pause where it stopped', () => {
    const { ctx, radio, play } = setup();
    play(6, scene());
    const before = ctx.started.length;
    radio.setPlayback(null);
    for (let i = 0; i < 200; i++) { ctx.currentTime += 0.06; vi.advanceTimersByTime(60); }
    expect(ctx.started.length).toBe(before);
    radio.setPlayback(ctx.context);
    play(2, scene());
    expect(radio.playing.score).toBe('city-day');
    expect(ctx.started.length).toBeGreaterThan(before);
  });

  it('has music on the title, and behind the pause sheet only for those who ask', () => {
    const { ctx, radio, play } = setup();
    radio.setMenu('title', ctx.context);
    play(3, scene(driving));
    expect(radio.playing).toMatchObject({ menu: 'title', score: null, radio: null });
    const quiet = ctx.started.length;
    radio.playSting('cash');
    expect(ctx.started.length).toBe(quiet);
    radio.setMenu(null, ctx.context);
    play(3, scene());
    expect(radio.playing).toMatchObject({ menu: null, score: 'city-day' });
    radio.setPlayback(null);
    radio.setMenu('pause', ctx.context);
    play(1, scene());
    expect(radio.playing.menu).toBeNull();
    radio.setMix({ score: 0.8, radio: 0.8, paused: true });
    radio.setMenu('pause', ctx.context);
    for (let i = 0; i < 40; i++) { ctx.currentTime += 0.06; vi.advanceTimersByTime(60); }
    expect(radio.playing.menu).toBe('menu');
  });

  it('tunes to the local station until the player turns the dial', () => {
    const { radio } = setup();
    radio.localStation('palmera');
    expect(radio.getStationLabel()).toBe('CALOR 101.7');
    radio.cycleStation();
    radio.localStation('northpass');
    expect(radio.getStationLabel()).toBe('HIGH PASS 90.3');
    radio.cycleStation();
    radio.localStation('city');
    expect(radio.getStationLabel()).toBe('RADIO OFF');
  });

  it('plays its stings while the music does and nothing at all on mute', () => {
    const { ctx, radio, play } = setup();
    play(3, scene());
    for (const s of STINGS) {
      const n = ctx.started.length;
      radio.playSting(s);
      expect(ctx.started.length, s).toBeGreaterThan(n);
      play(0.2, scene());
    }
    radio.setPlayback(null);
    const n = ctx.started.length;
    radio.playSting('pass');
    radio.playScannerPip();
    expect(ctx.started.length).toBe(n);
  });
});

describe('the scores', () => {
  it('name only layers the engine has', () => {
    for (const m of Object.values(music) as MusicDef[]) for (const s of m.score!) for (const l of (s.layers ?? '').split(/[\s,]+/).filter(Boolean)) expect(MUSIC_LAYERS).toContain(l);
  });
});

describe('fanfares', () => {
  it('have their drums before the first one plays', () => {
    const c = new FakeAudio(), made = vi.spyOn(c.context, 'createBuffer');
    allAtOnce(musicDrumSteps(c.context, stingDrums()));
    const drums = made.mock.calls.length;
    expect(drums).toBeGreaterThan(2);
    const written = new Set(STINGS.flatMap((n) => Object.values(sting(n, 'D minor', 120).beats ?? {}).flat().map((t) => t.sound)));
    expect([...written].every((d) => stingDrums().has(d))).toBe(true);
    // (Once for a context, however often they are asked for.)
    allAtOnce(musicDrumSteps(c.context, stingDrums()));
    expect(made).toHaveBeenCalledTimes(drums);
    const score = new AdaptiveScore(c.context, c.destination as unknown as AudioNode);
    // Their bass and chords are made by the first of a kind, in the key it is in, and kept for the next.
    const all = (): number => { for (const name of STINGS) score.sting((key, bpm) => sting(name, key, bpm)); return made.mock.calls.length; };
    const once = all();
    expect(once).toBeGreaterThan(drums);
    expect(all()).toBe(once);
    score.dispose();
  });
});
