/**
 * Render Curbside's music without a sound card and measure it: loudness, peaks, silence, balance over the spectrum,
 * key and beat, and what it costs to make. Exits with 1 when a piece is off its mark. It says whether the music is
 * sound, not whether it is good: that takes a person listening (`--wav` writes the files to listen to).
 *
 *   node scripts/curbside-music.mjs                    every piece, checked
 *     --only=nightdrive,city-   pieces whose id holds one of these
 *     --write-levels            measure each piece as written and save the trim that brings it to its loudness
 *     --mix                     only the desk: a chase, a change to night, a sting and a crossing
 *     --layers                  each layer of a piece alone, for balancing (no checks)
 *     --lite                    as a phone plays it (loudness within 2 dB rather than 1)
 *     --wav=folder              write each piece as a WAV file
 *     --seconds=20              only the start of each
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
const SMALL = { stamp: -22, countdown: -22, clear: -22, event: -21, crossing: -22, cash: -26, nearmiss: -26 };
const target = (id) => (id.startsWith('sting-') ? (SMALL[id.slice(6)] ?? -17) : isScore(id) ? -21 : id === 'menu' ? -23 : -17);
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
  const ids = has('mix') ? [] : Object.keys(stamps).filter((id) => !only || only.some((o) => id.includes(o)));
  const lite = has('lite') ? { lite: true, maxVoices: 40 } : undefined;
  const layers = has('layers') ? await pages[0].evaluate(() => curbsideMusic.layers) : [];
  const jobs = ids.flatMap((id) => [undefined, ...layers].map((layer) => ({ id, layer })));
  const seconds = value('seconds') ? Number(value('seconds')) : undefined;
  const folder = value('wav');
  if (folder) mkdirSync(folder, { recursive: true });
  const results = [];
  const levels = JSON.parse(readFileSync(LEVELS, 'utf8'));
  for (const id of Object.keys(levels)) if (!stamps[id]) delete levels[id];
  /** Save a piece's trim. It is a plain gain, so what it does to the numbers needs no second render. */
  const level = (r) => {
    // Up to its loudness, or to where its highest peak would clip.
    const trim = Math.round(Math.min(target(r.id) - r.lufs, -0.1 - r.truePeak) * 100) / 100;
    levels[r.id] = { trim, stamp: stamps[r.id].stamp };
    writeFileSync(LEVELS, '{\n' + Object.keys(levels).sort().map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(levels[id])}`).join(',\n') + '\n}\n');
    for (const k of ['lufs', 'truePeak']) r[k] = Math.round((r[k] + trim) * 100) / 100;
  };
  const report = (r) => {
    const id = r.id, short = id.startsWith('sting-');
    const wrong = [];
    // Trims are measured on the full version, so the one with fewer oscillators and no chorus may sit a little off.
    if (Math.abs(r.lufs - target(id)) > (lite ? 2 : 1)) wrong.push(`loudness ${r.lufs}, meant ${target(id)}`);
    if (r.truePeak > 0) wrong.push(`peaks at ${r.truePeak} dB`);
    if (!short && r.silence > 2.5) wrong.push(`${r.silence} s of silence`);
    // Nothing booms, nothing hisses, and there is something in the middle.
    if (r.bands[0] > -3) wrong.push('all sub-bass');
    if (10 * Math.log10(10 ** (r.bands[0] / 10) + 10 ** (r.bands[1] / 10)) > -0.4 && !short) wrong.push('all bass');
    if (Math.max(r.bands[2], r.bands[3]) < -14) wrong.push('hollow middle');
    if (r.bands[4] > -7 || r.bands[5] > -9) wrong.push('harsh');
    // The key as written is among the likeliest three, or is a neighbour sharing all its notes but one. Where nothing
    // fits well (distortion, drums tuned to the root) there is no telling.
    const [tonic, mode] = stamps[id].key.split(' ');
    const pc = (NOTES.indexOf(tonic.replace('b', '')) + (tonic.endsWith('b') ? 11 : 0)) % 12;
    const minor = !['major', 'mixolydian'].includes(mode);
    const near = (k) => { const a = (k.tonic + (k.mode === 'minor' ? 3 : 0)) % 12, b = (pc + (minor ? 3 : 0)) % 12; return [0, 5, 7].includes((a - b + 12) % 12); };
    if (!short && r.keys[0].fit > 0.55 && !r.keys.some(near)) wrong.push(`sounds in ${NOTES[r.keys[0].tonic]} ${r.keys[0].mode}, written in ${stamps[id].key}`);
    if (wrong.length) failed = true;
    console.log(
      id.padEnd(22), `${r.seconds} s`.padEnd(8), `${r.lufs} LUFS`.padEnd(12), `peak ${r.truePeak}`.padEnd(11), `range ${r.range}`.padEnd(11), `gap ${r.silence}`.padEnd(8),
      'bands ' + r.bands.map((b) => b.toFixed(0)).join(' ').padEnd(24), `${NOTES[r.keys[0].tonic]} ${r.keys[0].mode} ${r.keys[0].fit.toFixed(2)}`.padEnd(14), `beat ${r.pulse[0]}`.padEnd(11), `script ${r.scriptMs} ms/s, audio ${r.renderMs} ms/s, voices ${r.busiest}`,
      wrong.length ? '  WRONG: ' + wrong.join('; ') : '',
    );
  };
  await Promise.all(pages.map(async (page) => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const got = await page.evaluate(([id, o]) => curbsideMusic.measure(id, o), [job.id, { only: job.layer, middle: layers.length > 0, seconds, opts: lite, wav: !!folder, raw: has('write-levels') }]);
      if (!got) continue;
      const { wav, ...r } = got;
      if (wav) writeFileSync(join(folder, `${job.id}${job.layer ? '.' + job.layer : ''}.wav`), Buffer.from(wav, 'base64'));
      results.push({ ...r, layer: job.layer });
      if (has('write-levels')) level(r);
      if (!layers.length) report(r);
      else if (!jobs.some((j) => j.id === job.id)) console.log(job.id.padEnd(22), results.filter((x) => x.id === job.id).map((x) => `${x.layer ?? 'all'} ${x.lufs.toFixed(0)} (${x.renderMs.toFixed(0)} ms)`).join('  '));
    }
  }));
  if (!layers.length && !only && !lite && !seconds && !has('write-levels')) {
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
  if (value('json')) writeFileSync(value('json'), JSON.stringify(results));
} finally {
  await browser.close();
}
console.log(failed ? 'Some pieces are off.' : has('layers') ? 'Done.' : 'All pieces check out. A person still has to listen.');
process.exit(failed ? 1 : 0);
