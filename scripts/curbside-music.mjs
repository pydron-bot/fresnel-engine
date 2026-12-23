/**
 * Render Curbside's music without a sound card and measure it: loudness, peaks, silence, balance over the spectrum,
 * key and beat, and what it costs to make. Exits with 1 when a piece is off its mark. It says whether the music is
 * sound, not whether it is good: that takes a person listening (`--wav` writes the files to listen to).
 *
 *   node scripts/curbside-music.mjs                    every piece, checked
 *     --only=nightdrive,city-   pieces whose id holds one of these
 *     --write-levels            measure each piece as written and save the trim that brings it to its loudness
 *     --layers                  each layer of a piece alone, for balancing (no checks)
 *     --lite                    as a phone plays it
 *     --wav=folder              write each piece as a WAV file
 *     --json=file               the numbers
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const LEVELS = join(root, 'examples/curbside-city/music/levels.json');
const PLACES = ['city', 'sterling', 'palmera', 'lowkey', 'northridge', 'northpass'];
const args = process.argv.slice(2);
const has = (name) => args.includes('--' + name);
const value = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** Loudness each kind of piece is brought to, LUFS: the radio in front, the score under the game, a sting over both. */
const isScore = (id) => PLACES.some((p) => id.startsWith(p + '-')) || id === 'after-hours';
const target = (id) => (id.startsWith('sting-') ? -17 : isScore(id) ? -21 : id === 'menu' ? -23 : -17);
const NOTES = 'C C# D D# E F F# G G# A A# B'.split(' ');

const bundle = async (stdin) => (await build({ ...stdin, absWorkingDir: root, bundle: true, write: false, format: 'iife', logLevel: 'error' })).outputFiles[0].text;
const script = await bundle({ entryPoints: ['scripts/audio/music-page.ts'] });
const stamps = {};
new Function('done', await bundle({
  stdin: { contents: `import { allMusic } from './examples/curbside-city/music/catalogue'; import { stampOf } from './examples/curbside-city/music/levels'; done(Object.values(allMusic()).map((m) => [m.id, stampOf(m), m.key]));`, resolveDir: root },
}))((all) => all.forEach(([id, stamp, key]) => (stamps[id] = { stamp, key })));

const browser = await chromium.launch({ headless: true });
let failed = false;
try {
  const pages = await Promise.all([0, 1].map(async () => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => { failed = true; console.log('page error', e.message); });
    await page.addScriptTag({ content: script });
    return page;
  }));
  const only = value('only')?.split(',');
  const ids = Object.keys(stamps).filter((id) => !only || only.some((o) => id.includes(o)));
  const lite = has('lite') ? { lite: true, maxVoices: 40 } : undefined;
  const layers = has('layers') ? await pages[0].evaluate(() => curbsideMusic.layers) : [];
  const jobs = ids.flatMap((id) => [undefined, ...layers].map((layer) => ({ id, layer })));
  const folder = value('wav');
  if (folder) mkdirSync(folder, { recursive: true });
  const results = [];
  await Promise.all(pages.map(async (page) => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { wav, ...r } = await page.evaluate(([id, o]) => curbsideMusic.measure(id, o), [job.id, { only: job.layer, opts: lite, wav: !!folder, raw: has('write-levels') }]);
      if (wav) writeFileSync(join(folder, `${job.id}${job.layer ? '.' + job.layer : ''}.wav`), Buffer.from(wav, 'base64'));
      results.push({ ...r, layer: job.layer });
    }
  }));
  const order = (r) => ids.indexOf(r.id) * 100 + layers.indexOf(r.layer);
  results.sort((a, b) => order(a) - order(b));

  if (has('layers')) {
    for (const id of ids) console.log(id.padEnd(22), results.filter((r) => r.id === id && r.lufs > -60).map((r) => `${r.layer ?? 'all'} ${r.lufs.toFixed(0)}`).join('  '));
  } else if (has('write-levels')) {
    const levels = JSON.parse(readFileSync(LEVELS, 'utf8'));
    for (const id of Object.keys(levels)) if (!stamps[id]) delete levels[id];
    for (const r of results) levels[r.id] = { trim: Math.round((target(r.id) - r.lufs) * 100) / 100, stamp: stamps[r.id].stamp };
    writeFileSync(LEVELS, '{\n' + Object.keys(levels).sort().map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(levels[id])}`).join(',\n') + '\n}\n');
    for (const r of results) console.log(r.id.padEnd(22), 'as written', r.lufs, 'trim', levels[r.id].trim);
  } else {
    for (const r of results) {
      const id = r.id, short = id.startsWith('sting-');
      const wrong = [];
      if (Math.abs(r.lufs - target(id)) > 1) wrong.push(`loudness ${r.lufs}, meant ${target(id)}`);
      if (r.truePeak > 0) wrong.push(`peaks at ${r.truePeak} dB`);
      if (!short && r.silence > 2.5) wrong.push(`${r.silence} s of silence`);
      // Nothing booms, nothing hisses, and there is something in the middle.
      if (r.bands[0] > -3) wrong.push('all sub-bass');
      if (r.bands[1] + r.bands[0] > -0.7 && !short) wrong.push('all bass');
      if (Math.max(r.bands[2], r.bands[3]) < -14) wrong.push('hollow middle');
      if (r.bands[4] > -7 || r.bands[5] > -9) wrong.push('harsh');
      // The key as written is among the likeliest three, or is a neighbour sharing all its notes but one.
      const [tonic, mode] = stamps[id].key.split(' ');
      const pc = (NOTES.indexOf(tonic.replace('b', '')) + (tonic.endsWith('b') ? 11 : 0)) % 12;
      const minor = !['major', 'mixolydian'].includes(mode);
      const near = (k) => { const a = (k.tonic + (k.mode === 'minor' ? 3 : 0)) % 12, b = (pc + (minor ? 3 : 0)) % 12; return [0, 5, 7].includes((a - b + 12) % 12); };
      if (!short && !r.keys.some(near)) wrong.push(`sounds in ${NOTES[r.keys[0].tonic]} ${r.keys[0].mode}, written in ${stamps[id].key}`);
      if (wrong.length) failed = true;
      console.log(
        id.padEnd(22), `${r.seconds} s`.padEnd(8), `${r.lufs} LUFS`.padEnd(12), `peak ${r.truePeak}`.padEnd(11), `range ${r.range}`.padEnd(11), `gap ${r.silence}`.padEnd(8),
        'bands ' + r.bands.map((b) => b.toFixed(0)).join(' ').padEnd(24), (NOTES[r.keys[0].tonic] + ' ' + r.keys[0].mode).padEnd(9), `beat ${r.pulse[0]}`.padEnd(11), `script ${r.scriptMs} ms/s, audio ${r.renderMs} ms/s, voices ${r.busiest}`,
        wrong.length ? '  WRONG: ' + wrong.join('; ') : '',
      );
    }
    if (!only && !lite) {
      const scenes = PLACES.map((from, i) => [from, PLACES[(i + 1) % PLACES.length]]);
      await Promise.all(pages.map(async (page) => {
        for (let pair = scenes.shift(); pair; pair = scenes.shift()) {
          const r = await page.evaluate(([a, b]) => curbsideMusic.scene(a, b), pair);
          const wrong = [];
          if (r.truePeak > 0) wrong.push('clips');
          if (r.silence > 1.5) wrong.push(`${r.silence} s of silence`);
          if (r.chase < r.calm + 1) wrong.push('a chase is no louder than a walk');
          if (r.ducked > r.after - 3) wrong.push('does not make room for a voice');
          if (wrong.length) failed = true;
          console.log(`mix, ${r.id}`.padEnd(30), `calm ${r.calm}, chase ${r.chase}, under a voice ${r.ducked}, after ${r.after}, peak ${r.truePeak}, gap ${r.silence}`, wrong.length ? '  WRONG: ' + wrong.join('; ') : '');
        }
      }));
    }
  }
  if (value('json')) writeFileSync(value('json'), JSON.stringify(results));
} finally {
  await browser.close();
}
console.log(failed ? 'Some pieces are off.' : has('layers') || has('write-levels') ? 'Done.' : 'All pieces check out. A person still has to listen.');
process.exit(failed ? 1 : 0);
