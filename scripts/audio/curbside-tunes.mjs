// Tunes made here, note by note, for the places that have a fair or a band: seamless loops of 44.1 kHz samples.
// Both are this project's own compositions; `curbside-sounds.mjs pack resort` puts them in `resort.pack`.
const RATE = 44100;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** `beats` of `bpm`, and a way to lay sound in at a beat, its tail running over the end into the start. */
function tape(beats, bpm) {
  const n = Math.round((beats * 60 * RATE) / bpm), out = new Float32Array(n), per = n / beats;
  return {
    out, per,
    lay(beat, seconds, at) {
      const start = Math.round(beat * per), len = Math.round(seconds * RATE);
      for (let i = 0; i < len; i++) out[(start + i) % n] += at(i / RATE);
    },
  };
}
const rand = (seed) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 31 - 1);

/** The carousel's organ: a waltz on stopped and open pipes, with a drum and a small cymbal. 16 bars of three. */
export function organ() {
  const t = tape(48, 144), beat = 60 / 144;
  const pipe = (beat0, length, midi, gain, stops) => {
    const f = hz(midi), long = length * beat * 0.9;
    t.lay(beat0, long + 0.07, (s) => {
      // Wind on, wind off, and the bellows' tremble.
      const speak = Math.min(1, s / 0.018) * (s > long ? Math.max(0, 1 - (s - long) / 0.07) : 1), shake = 1 + 0.12 * Math.sin(2 * Math.PI * 6.3 * (s + beat0 * beat));
      let y = 0;
      for (const [k, g] of stops) y += g * Math.sin(2 * Math.PI * f * k * s);
      return y * gain * speak * shake;
    });
  };
  const flute = [[1, 1], [2, 0.42], [3, 0.2], [4, 0.16], [6, 0.05]], reed = [[1, 0.7], [2, 0.5], [3, 0.5], [4, 0.3], [5, 0.26], [7, 0.12]], low = [[1, 1], [2, 0.25], [3, 0.3]];
  // F, F, C7, C7, C7, C7, F, F | F, A7, Dm, Dm, Bb, F, C7, F.
  const F = [41, 57, 60], C7 = [36, 58, 64], A7 = [45, 55, 61], Dm = [38, 57, 62], Bb = [46, 58, 62];
  const bars = [F, F, C7, C7, C7, C7, F, F, F, A7, Dm, Dm, Bb, F, C7, F];
  bars.forEach(([bass, a, b], i) => {
    pipe(i * 3, 0.9, i % 2 ? bass + (bass > 40 ? -5 : 7) : bass, 0.5, low);
    for (const k of [1, 2]) { pipe(i * 3 + k, 0.45, a, 0.2, flute); pipe(i * 3 + k, 0.45, b, 0.2, flute); }
  });
  /** Bars of [note, beats]; 0 rests. */
  const tune = [
    [[72, 1], [77, 1], [81, 1]], [[84, 2], [81, 1]], [[82, 1], [79, 1], [76, 1]], [[79, 3]],
    [[70, 1], [76, 1], [79, 1]], [[82, 2], [79, 1]], [[81, 0.5], [82, 0.5], [81, 1], [77, 1]], [[72, 2], [0, 1]],
    [[72, 1], [77, 1], [81, 1]], [[85, 2], [81, 1]], [[86, 1], [84, 0.5], [82, 0.5], [81, 1]], [[77, 2], [74, 1]],
    [[74, 1], [77, 1], [82, 1]], [[81, 1], [84, 1], [77, 1]], [[79, 1], [76, 1], [72, 1]], [[77, 2], [0, 1]],
  ];
  tune.forEach((bar, i) => {
    let at = i * 3;
    for (const [note, length] of bar) { if (note) { pipe(at, length, note, 0.42, reed); pipe(at, length, note + 12, 0.16, flute); } at += length; }
  });
  // Little bells over the second half's held notes.
  for (const [at, note] of [[4.5, 89], [10.5, 88], [16.5, 91], [22.5, 89], [28.5, 93], [34.5, 89], [40.5, 88], [46, 89], [46.5, 93]]) t.lay(at, 0.8, (s) => 0.16 * Math.exp(-s * 6) * (Math.sin(2 * Math.PI * hz(note) * s) + 0.5 * Math.sin(2 * Math.PI * hz(note) * 2.76 * s)));
  const noise = rand(7);
  for (let i = 0; i < 48; i++) {
    if (i % 3 === 0) t.lay(i, 0.22, (s) => 0.5 * Math.exp(-s * 18) * Math.sin(2 * Math.PI * (58 + 60 * Math.exp(-s * 40)) * s));
    else { let last = 0; t.lay(i, 0.09, (s) => { const n = noise(), high = n - last; last = n; return 0.09 * Math.exp(-s * 55) * high; }); }
  }
  return t.out;
}

/** The band on the beach, from the sand: bass, drums, a plucked figure and warm chords. 8 bars of four. */
export function band() {
  const t = tape(32, 112), noise = rand(21);
  const chords = [[45, 57, 60, 64, 67], [45, 57, 60, 64, 67], [41, 57, 60, 65, 69], [41, 57, 60, 65, 69], [48, 55, 60, 64, 71], [48, 55, 60, 64, 71], [43, 55, 59, 62, 69], [43, 55, 59, 62, 67]];
  chords.forEach(([root, ...notes], bar) => {
    const at = bar * 4;
    for (const [k, up, g] of [[0, 0, 1], [0.75, 0, 0.7], [1.5, 12, 0.8], [2.5, 0, 0.9], [3, 7, 0.7], [3.5, 12, 0.6]]) {
      const f = hz(root + up - 12);
      t.lay(at + k, 0.34, (s) => 0.55 * g * Math.min(1, s / 0.006) * Math.exp(-s * 7) * (Math.sin(2 * Math.PI * f * s) + 0.5 * Math.sin(4 * Math.PI * f * s) + 0.22 * Math.sin(6 * Math.PI * f * s)));
    }
    for (const note of notes) for (const detune of [0.997, 1.003]) {
      const f = hz(note) * detune;
      t.lay(at, 2.3, (s) => { const swell = Math.min(1, s / 0.12) * Math.min(1, Math.max(0, 2.3 - s) / 0.25); return 0.05 * swell * (Math.sin(2 * Math.PI * f * s) + Math.sin(4 * Math.PI * f * s) / 2 + Math.sin(6 * Math.PI * f * s) / 3); });
    }
    [0, 0.5, 1, 1.75, 2.25, 2.75, 3.25].forEach((k, i) => {
      const f = hz(notes[(i * 2 + bar) % notes.length] + 12);
      t.lay(at + k, 0.5, (s) => 0.17 * Math.exp(-s * 9) * (Math.sin(2 * Math.PI * f * s) + 0.35 * Math.sin(6 * Math.PI * f * s) * Math.exp(-s * 20)));
    });
  });
  for (let i = 0; i < 32; i++) {
    t.lay(i, 0.3, (s) => 0.85 * Math.exp(-s * 13) * Math.sin(2 * Math.PI * (48 * s + 2.4 * (1 - Math.exp(-s * 32)))));
    if (i % 2) t.lay(i, 0.2, (s) => 0.3 * noise() * (Math.exp(-s * 22) + (s < 0.024 ? 0.5 : 0)));
    let last = 0;
    t.lay(i + 0.5, 0.08, (s) => { const n = noise(), high = n - last; last = n; return 0.13 * Math.exp(-s * 48) * high; });
  }
  return t.out;
}
