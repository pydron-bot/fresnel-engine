import { describe, expect, it } from 'vitest';
import { ProceduralMusicEngine, parseSteps } from '../src/index';
import { CURBSIDE_STATIONS, buildMusicDef } from '../examples/curbside-city/radioAudio';

/**
 * Minimal permissive Web Audio stand-in: every property is a callable, chainable proxy, so the
 * music engine can build its node graph in Node without a real AudioContext.
 */
function fakeAudioContext(): BaseAudioContext {
  const make = (): unknown =>
    new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === 'currentTime') return 0;
        if (prop === 'sampleRate') return 48000;
        if (prop === 'value') return 0;
        if (prop === 'length' || prop === 'numberOfChannels') return 1;
        if (prop === 'getChannelData') return () => new Float32Array(64);
        if (prop === Symbol.toPrimitive) return () => 0;
        return make();
      },
      set() {
        return true;
      },
      apply() {
        return make();
      },
    });
  return make() as BaseAudioContext;
}

describe('Curbside radio station music definitions', () => {
  it('builds a valid MusicDef for every station and track (normal + chase score)', () => {
    for (let s = 0; s < CURBSIDE_STATIONS.length; s++) {
      for (let t = 0; t < CURBSIDE_STATIONS[s].tracks.length; t++) {
        for (const chase of [false, true]) {
          const def = buildMusicDef(s, t, chase);
          expect(def.name.length).toBeGreaterThan(0);
          expect(def.chords?.length).toBeGreaterThan(0);
          expect(def.pulseRate).toBeGreaterThan(30);
          for (const track of def.drumTracks ?? []) {
            expect(parseSteps(track.steps).bad).toEqual([]);
          }
        }
      }
    }
  });

  it('constructs the procedural music engine from a station definition without throwing', () => {
    const def = buildMusicDef(0, 0);
    const ctx = fakeAudioContext();
    const dest = (ctx as unknown as { destination: AudioNode }).destination;
    const engine = new ProceduralMusicEngine(ctx, dest, () => def, 1, 0.6, false);
    expect(() => engine.tick()).not.toThrow();
    engine.stop(0);
  });
});
