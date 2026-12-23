/** The page side of `scripts/curbside-music.mjs`: renders Curbside's music offline and measures it. */
import { AdaptiveScore, Mixer, ProceduralMusicEngine, scoreBars, songSeconds, type MusicDef, type MusicEngineOptions } from '../../src/index';
import { measureLoudness, measureSpectrum, guessKeys, pulseClarity } from '../../src/audio/loudness';
import { allMusic } from '../../examples/curbside-city/music/catalogue';
import { sting } from '../../examples/curbside-city/music/cues';
import { levelled } from '../../examples/curbside-city/music/levels';
import { PLACE_THEMES, type ScorePlace } from '../../examples/curbside-city/music/places';

/** Enough for every band measured, and a third quicker than 48 kHz. */
const RATE = 32000;

/** Render `def` from its first bar: the engine's own scheduler, stepped through an offline context. */
async function render(def: MusicDef, seconds: number, opts: MusicEngineOptions, only?: string, bar = 0) {
  const ctx = new OfflineAudioContext(2, Math.ceil(RATE * seconds), RATE);
  const layers = only ? Object.fromEntries(LAYERS.map((l) => [l, l === only ? 1 : 0])) : opts.layers;
  const engine = new ProceduralMusicEngine(ctx, ctx.destination, () => def, 1, 0.02, false, { maxVoices: 999, ...opts, frozen: true, wait: true, layers });
  while (!engine.prepare(1000));
  engine.begin(0.05, bar);
  let script = 0, busiest = 0;
  for (let t = 0.4; t < seconds; t += 0.4) {
    void ctx.suspend(t).then(() => {
      const from = performance.now();
      engine.tick();
      script += performance.now() - from;
      busiest = Math.max(busiest, engine.voicesAt());
      void ctx.resume();
    });
  }
  const from = performance.now();
  const buffer = await ctx.startRendering();
  const took = performance.now() - from - script;
  return { left: buffer.getChannelData(0), right: buffer.getChannelData(1), script, took, busiest, dropped: engine.played.dropped };
}
/** Does the piece have anything on this layer? */
function plays(m: MusicDef, layer: string): boolean {
  const bars = (m.score ?? []).flatMap((s) => s.bars);
  switch (layer) {
    case 'drums': return bars.some((b) => b.beat) || !!m.drumTracks?.length;
    case 'bassline': return bars.some((b) => b.line) || !!m.bassline;
    case 'melody': return bars.some((b) => b.melody);
    case 'comp': case 'counter': case 'bells': return bars.some((b) => b[layer]);
    case 'drive': case 'ostinato': return !!m.overlays?.[layer];
    default: return Number(m[layer as 'pad'] ?? 0) > 0;
  }
}
const LAYERS = ['pad', 'choir', 'bass', 'bells', 'pulse', 'drums', 'bassline', 'arp', 'melody', 'comp', 'counter', 'drive', 'ostinato'];

const round = (v: number, d = 1): number => Math.round(v * 10 ** d) / 10 ** d;

async function measure(id: string, o: { seconds?: number; opts?: MusicEngineOptions; only?: string; wav?: boolean; raw?: boolean; middle?: boolean } = {}) {
  const written = allMusic()[id];
  if (!written) throw new Error('no piece ' + id);
  const def = o.raw ? written : levelled(written);
  const whole = songSeconds(def);
  const seconds = Math.min(o.seconds ?? Infinity, whole + 1.5);
  if (o.only && !plays(def, o.only)) return null;
  // A layer is judged from a third of the way in, where the whole band is likely to play.
  const r = await render(def, seconds, o.opts ?? {}, o.only, o.only || o.middle ? Math.floor((scoreBars(def)?.length ?? 0) / 3) : 0);
  const loud = measureLoudness([r.left, r.right], RATE);
  const s = measureSpectrum([r.left, r.right], RATE);
  // A beat is a quarter, or a dotted one where the bar has twelve steps to it.
  const beat = 60 / (def.pulseRate ?? 70);
  const [plain, dotted] = [pulseClarity(s, beat), pulseClarity(s, beat * 1.5)];
  const pulse = def.barSteps === 12 && dotted.at > plain.at ? dotted : plain;
  const out = {
    id, seconds: round(seconds), whole: round(whole),
    lufs: round(loud.integrated, 2), short: round(loud.shortTerm), range: round(loud.range), peak: round(loud.peak), truePeak: round(loud.truePeak), silence: round(loud.silence),
    bands: s.bands.map((b) => round(b)), chroma: s.chroma.map((c) => round(c, 4)), keys: guessKeys(s.chroma).slice(0, 3), pulse: [round(pulse.at, 3), round(pulse.off, 3)],
    scriptMs: round(r.script / seconds, 2), renderMs: round(r.took / seconds, 2), busiest: r.busiest, dropped: r.dropped,
  };
  return o.wav ? { ...out, wav: wav(r.left, r.right) } : out;
}

/** 16-bit WAV as base64, for listening. */
function wav(l: Float32Array, r: Float32Array): string {
  const bytes = new Uint8Array(44 + l.length * 4), v = new DataView(bytes.buffer);
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, 36 + l.length * 4, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, l.length * 4, true);
  for (let i = 0; i < l.length; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true);
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, r[i])) * 32767, true);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

/**
 * The mix as the game makes it: a place's theme through the desk, up to a full chase, by night, a sting over it, then
 * another place, with a voice asking for room. Measured whole, and in half seconds to see that nothing drops out.
 */
async function scene(from: ScorePlace, to: ScorePlace) {
  const seconds = 44;
  const ctx = new OfflineAudioContext(2, RATE * seconds, RATE);
  const mixer = new Mixer(ctx, ctx.destination, { channels: { score: 1.35, stings: 1.35 } });
  const score = new AdaptiveScore(ctx, mixer.channel('score'), { stings: mixer.channel('stings'), budget: 1000 });
  const events: [number, () => void][] = [
    [0, () => score.play(levelled(PLACE_THEMES[from].day))],
    [8, () => score.setTension(1)],
    [16, () => score.play(levelled(PLACE_THEMES[from].night))],
    [20, () => score.setTension(0)],
    [22, () => void score.sting((key, bpm) => levelled(sting('pass', key, bpm), 'sting-pass'), 4)],
    [28, () => score.play(levelled(PLACE_THEMES[to].dusk), 1.6)],
    [36, () => mixer.duck('score', 0.5, 2, 0.7, 0.12)],
  ];
  const step = (): void => {
    while (events.length && events[0][0] <= ctx.currentTime + 0.01) events.shift()![1]();
    score.step();
  };
  step();
  for (let t = 0.1; t < seconds; t += 0.1) void ctx.suspend(t).then(() => { step(); void ctx.resume(); });
  const b = await ctx.startRendering();
  const channels = [b.getChannelData(0), b.getChannelData(1)];
  const loud = measureLoudness(channels, RATE);
  const at = (a: number, z: number): number => round(measureLoudness(channels.map((c) => c.subarray(a * RATE, z * RATE)), RATE).integrated);
  return { id: `${from} to ${to}`, lufs: round(loud.integrated), truePeak: round(loud.truePeak, 2), silence: round(loud.silence), calm: at(2, 8), chase: at(10, 16), ducked: at(36.5, 38), after: at(40, 43.5) };
}

Object.assign(window, { curbsideMusic: { ids: () => Object.keys(allMusic()), measure, scene, layers: LAYERS } });
