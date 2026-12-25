// Curbside's recorded sounds: generate the takes (ElevenLabs), master them, and pack them into four files.
//
//   node scripts/audio/curbside-sounds.mjs generate [sfx|voices|ambient]   # only what isn't in the take folder yet
//   node scripts/audio/curbside-sounds.mjs pack [sfx|voices|ambient|resort] # takes -> examples/public/assets/curbside/*.pack (`resort` needs no takes)
//
// Name a pack to leave the others (and the credits their takes cost) alone.
//
// Takes go to $CURBSIDE_TAKES (default ./.takes, not committed). ELEVENLABS_API_KEY is sent when set; a cloud session
// whose proxy adds the key needs none. Needs ffmpeg. Pack format: src/audio/soundPack.ts.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AMBIENT, RESORT, SOUNDS, VOICES, voiceLines } from './curbside-sound-list.mjs';
import * as tunes from './curbside-tunes.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const takes = process.env.CURBSIDE_TAKES ?? join(root, '.takes');
const out = join(root, 'examples/public/assets/curbside');
const RATE = 44100;
mkdirSync(takes, { recursive: true });

const only = process.argv[3];
if (only && !['sfx', 'voices', 'ambient', 'resort'].includes(only)) throw Error('sfx | voices | ambient | resort');
const wanted = (name) => !only || only === name;

const jobs = [];
for (const [name, s] of Object.entries({ ...(wanted('sfx') ? SOUNDS : {}), ...(wanted('ambient') ? AMBIENT : {}) })) {
  if (s.siren) continue;
  for (let i = 0; i < (s.takes ?? 1); i++) {
    const text = Array.isArray(s.text) ? s.text[i % s.text.length] : s.text;
    jobs.push({
      file: `${name}_${i}.mp3`,
      url: 'sound-generation',
      body: { text, duration_seconds: s.seconds, loop: !!s.loop, prompt_influence: s.influence ?? 0.5, model_id: 'eleven_text_to_sound_v2' },
    });
  }
}
for (const v of wanted('voices') ? voiceLines() : []) {
  jobs.push({
    file: `${v.name}.mp3`,
    url: 'text-to-speech/' + VOICES[v.voice].id,
    body: { text: v.text, model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.4, similarity_boost: 0.75, style: v.style ?? 0.35 } },
  });
}

async function generate() {
  const todo = jobs.filter((j) => !existsSync(join(takes, j.file)));
  let spent = 0;
  let failed = 0;
  console.log(`${todo.length} of ${jobs.length} takes to make`);
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let j; (j = todo.shift()); ) {
        for (let attempt = 0; ; attempt++) {
          const key = process.env.ELEVENLABS_API_KEY;
          const r = await fetch(`https://api.elevenlabs.io/v1/${j.url}?output_format=mp3_44100_128`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(key ? { 'xi-api-key': key } : {}) },
            body: JSON.stringify(j.body),
          });
          if (r.ok) {
            spent += Number(r.headers.get('character-cost') ?? 0);
            writeFileSync(join(takes, j.file), Buffer.from(await r.arrayBuffer()));
            break;
          }
          if ((r.status === 429 || r.status >= 500) && attempt < 4) {
            await new Promise((ok) => setTimeout(ok, 2000 * 2 ** attempt));
            continue;
          }
          failed++;
          console.log(j.file, r.status, (await r.text()).slice(0, 200));
          break;
        }
      }
    }),
  );
  console.log(`credits spent: ${spent}, failed: ${failed}`);
  if (failed) process.exitCode = 1;
}

const ffmpeg = (args, input) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { input, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw Error(String(r.stderr));
  return r.stdout;
};
const decode = (file, filter) => {
  const b = ffmpeg(['-i', file, ...(filter ? ['-af', filter] : []), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-']);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const encode = (pcm, kbps, rate) =>
  ffmpeg(['-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-ar', String(rate), '-b:a', kbps + 'k', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '0', '-f', 'mp3', '-'], Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));

const peakOf = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** Loudest 0.2 s, RMS. */
function loudness(x) {
  const w = Math.min(x.length, Math.round(RATE * 0.2));
  let best = 0;
  for (let i = 0; i + w <= x.length; i += w >> 1) {
    let s = 0;
    for (let k = i; k < i + w; k++) s += x[k] * x[k];
    best = Math.max(best, Math.sqrt(s / w));
  }
  return best;
}
/** To a loudness (dBFS, loudest 0.2 s), its peaks rounded off under -1 dB. */
function level(x, db) {
  const g = 10 ** (db / 20) / Math.max(1e-6, loudness(x));
  return x.map((v) => {
    const y = v * g;
    const a = Math.abs(y);
    return a < 0.7 ? y : Math.sign(y) * (0.7 + 0.19 * Math.tanh((a - 0.7) / 0.19));
  });
}
function oneShot(x, s) {
  const p = peakOf(x);
  let a = 0;
  // An impact starts on its hit (`snap`), whatever rustles before it.
  while (a < x.length && Math.abs(x[a]) < p * (s.snap ? 0.3 : 0.04)) a++;
  a = Math.max(0, a - Math.round(RATE * 0.004));
  let b = x.length;
  while (b > a && Math.abs(x[b - 1]) < p * 0.008) b--;
  if (s.max) b = Math.min(b, a + Math.round(RATE * s.max));
  const y = x.slice(a, b);
  const fade = Math.min(y.length >> 1, Math.round(RATE * (s.fade ?? 0.05)));
  for (let i = 0; i < fade; i++) y[y.length - 1 - i] *= i / fade;
  return level(y, s.level ?? -14);
}
/** Seamless: its end laid over its start, then a little of the loop again at both ends for the codec to smear. */
const LOOP_PAD = 0.12;
function looped(x, s) {
  if (s.use) x = x.slice(Math.round(s.use[0] * RATE), Math.round(s.use[1] * RATE));
  const cut = Math.round(RATE * 0.15);
  const fade = Math.round(RATE * 0.35);
  const body = x.slice(cut, x.length - cut);
  const n = body.length - fade;
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = i < fade ? body[i] * Math.sin((i / fade) * Math.PI / 2) + body[n + i] * Math.cos((i / fade) * Math.PI / 2) : body[i];
  return padded(level(y, s.level ?? -20));
}
function padded(z) {
  const n = z.length;
  const pad = Math.round(RATE * LOOP_PAD);
  const pcm = new Float32Array(n + pad * 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = z[(((i - pad) % n) + n) % n];
  return { pcm, loop: n / RATE };
}

/** A siren unit's tone over a whole number of cycles, through its horn, with the street's first echoes. Seamless. */
function siren(s) {
  const n = Math.round(RATE * s.seconds * (s.cycles ?? 1));
  const cycle = s.seconds * RATE;
  const f = new Float64Array(n);
  let turns = 0;
  for (let i = 0; i < n; i++) {
    const u = (i % cycle) / cycle;
    let k;
    if (s.siren === 'hilo') k = u < 0.5 ? Math.min(1, u * 60) : 1 - Math.min(1, (u - 0.5) * 60);
    else if (s.siren === 'growl') k = u < 0.4 ? 1 - Math.exp(-u * 7.5) : (1 - Math.exp(-3)) * Math.exp(-(u - 0.4) * 5.5);
    else k = 0.5 - 0.5 * Math.cos(2 * Math.PI * (u < 0.35 ? (u / 0.35) * 0.5 : 0.5 + ((u - 0.35) / 0.65) * 0.5));
    f[i] = s.low * (s.high / s.low) ** k;
    turns += f[i] / RATE;
  }
  // A whole number of waves, so the end meets the start.
  const fit = Math.round(turns) / turns;
  const dry = new Float64Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    ph += (f[i] * fit) / RATE;
    let y = 0;
    for (let h = 1; h * f[i] < 9000 && h < 14; h++) {
      const hz = h * f[i];
      const horn = 1 / (1 + (420 / hz) ** 4) / (1 + (hz / 3400) ** 2);
      y += (Math.sin(2 * Math.PI * h * ph) / h) * horn * (s.siren === 'growl' && h % 2 === 0 ? 1.3 : 1);
    }
    dry[i] = Math.tanh(1.8 * y);
  }
  const out = new Float32Array(n);
  const echoes = [[0, 1], [0.031, 0.32], [0.057, 0.24], [0.093, 0.18], [0.141, 0.12], [0.212, 0.08]];
  for (const [t, g] of echoes) {
    const d = Math.round(t * RATE);
    for (let i = 0; i < n; i++) out[i] += dry[(((i - d) % n) + n) % n] * g;
  }
  return padded(level(out, s.level));
}

function pack() {
  const write = (file, entries) => {
    const index = {};
    let at = 0;
    for (const e of entries) {
      (index[e.name] ??= []).push(e.loop ? [at, e.data.length, +e.loop.toFixed(5)] : [at, e.data.length]);
      at += e.data.length;
    }
    const head = Buffer.from(JSON.stringify(index));
    const size = Buffer.alloc(8);
    size.write('FSP1', 0, 'latin1');
    size.writeUInt32LE(head.length, 4);
    writeFileSync(join(out, file), Buffer.concat([size, head, ...entries.map((e) => e.data)]));
    console.log(file, entries.length, 'sounds', ((8 + head.length + at) / 1024).toFixed(0), 'KB');
  };
  if (wanted('sfx')) write('sfx.pack', soundsOf(SOUNDS));
  if (wanted('ambient')) write('ambient.pack', soundsOf(AMBIENT));
  if (wanted('resort')) write('resort.pack', soundsOf(RESORT));
  if (!wanted('voices')) return;
  write(
    'voices.pack',
    voiceLines().map((v) => ({
      name: v.name,
      data: encode(oneShot(decode(join(takes, v.name + '.mp3'), VOICES[v.voice].filter), { level: -16, fade: 0.03 }), 32, 24000),
    })),
  );
}

function soundsOf(list) {
  const sfx = [];
  for (const [name, s] of Object.entries(list)) {
    if (s.siren || s.tune) {
      const l = s.tune ? padded(level(tunes[s.tune](), s.level)) : siren(s);
      sfx.push({ name, data: encode(l.pcm, s.kbps ?? 48, 32000), loop: l.loop });
      continue;
    }
    for (let i = 0; i < (s.takes ?? 1); i++) {
      if (s.drop?.includes(i)) continue;
      const x = decode(join(takes, `${name}_${i}.mp3`), s.filter);
      if (s.loop) {
        const l = looped(x, s);
        sfx.push({ name, data: encode(l.pcm, s.kbps ?? 48, 32000), loop: l.loop });
      } else sfx.push({ name, data: encode(oneShot(x, s), s.kbps ?? 64, 44100) });
    }
  }
  return sfx;
}

if (process.argv[2] === 'generate') await generate();
else if (process.argv[2] === 'pack') pack();
else throw Error('generate | pack');
