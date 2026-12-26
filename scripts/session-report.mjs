/**
 * Read a session saved with "Save session" in the debug panel:
 *   node scripts/session-report.mjs session.json [--fps=30|60] [--minutes=15]
 * Prints what it ran on and how it held up, and exits with 1 when the target was missed: the 95th-percentile frame
 * must fit the frame rate, in the session as a whole and still in its last five minutes.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const say = (v, unit = '') => (typeof v === 'number' ? `${v}${unit}` : `unavailable (${v?.unavailable ?? 'not recorded'})`);
const mean = (list, key) => list.reduce((sum, s) => sum + s[key] * s.seconds, 0) / Math.max(1e-9, list.reduce((sum, s) => sum + s.seconds, 0));

/** @returns {{ lines: string[], misses: string[] }} */
export function review(r, { fps = 30, minutes = 0 } = {}) {
  if (r?.format !== 'fresnel-session-v1') throw Error('Not a session this version can read');
  const budget = Math.round(10000 / fps) / 10;
  const misses = [];
  const { device: d, total: t, segments } = r;
  const lines = [
    `${r.app} ${r.version} · ${r.started} · ${r.page}`,
    `${d.backend} on ${d.gpu} · screen ${d.screen} at ${d.pixelRatio}× · ${say(d.cores, ' cores')} · memory ${say(d.memoryGB, ' GB')}`,
    d.userAgent,
    `first frame ${say(r.load.firstFrame, ' ms')} · ready ${say(r.load.ready, ' ms')} · first touch or key ${say(r.load.firstInput, ' ms')}`,
    `played ${(t.seconds / 60).toFixed(1)} min (${t.frames} frames, paused ${t.paused} s) · median ${t.p50} ms · p95 ${t.p95} ms · p99 ${t.p99} ms`,
    `long frames: ${t.over50} over 50 ms · ${t.over250} over 250 ms · ${t.over1000} over 1 s`,
  ];
  if (r.view) {
    const v = r.view;
    lines.push(`page ${v.width}×${v.height}${v.fromHomeScreen ? ', from the Home Screen' : ''} · margins ${v.margins.join(' ')} · scrolled ${v.scrolled.join(',')} · seen from ${v.seenFrom.join(',')} at ${v.scale.toFixed(2)}×`);
    if (v.homeScreen) lines.push(v.homeScreen);
  }
  if (r.lighting) {
    const l = r.lighting;
    lines.push(`lighting: environment ${l.good} good, ${l.refused} refused · table for shiny surfaces ${l.table}${l.tableResent ? `, sent again ${l.tableResent}×` : ''} · ${l.unread} checks without an answer${l.hidden.length ? ` · in the background at ${l.hidden.join(', ')} s` : ''}`);
  }
  if (r.load.steps?.length) {
    lines.push('', 'loading:');
    for (const s of r.load.steps) if (s.ms >= 100) lines.push(`  ${(s.ms / 1000).toFixed(1).padStart(6)} s  ${s.parallel ? '| ' : ''}${s.step.trim()}`);
    const notes = Object.entries(r.load.notes ?? {});
    if (notes.length) lines.push(`  ${notes.map(([k, v]) => `${k} ${v}`).join(' · ')}`);
    lines.push('');
  }
  if (t.frames === 0) return { lines, misses: ['no play recorded'] };
  if (t.p95 > budget) misses.push(`p95 ${t.p95} ms is over the ${budget} ms of ${fps} fps`);
  if (t.seconds < minutes * 60) misses.push(`played ${(t.seconds / 60).toFixed(1)} of ${minutes} min`);

  const end = segments.at(-1).at + segments.at(-1).seconds;
  const first = segments.filter((s) => s.at < segments[0].at + 120);
  const last = segments.filter((s) => s.at + s.seconds > end - 300);
  if (end - segments[0].at > 420) {
    const from = mean(first, 'p95');
    const to = mean(last, 'p95');
    lines.push(`p95 in the first 2 min ${from.toFixed(1)} ms, in the last 5 min ${to.toFixed(1)} ms (${to >= from ? '+' : ''}${((to / from - 1) * 100).toFixed(0)}%)`);
    if (to > budget && t.p95 <= budget) misses.push(`p95 in the last 5 min is ${to.toFixed(1)} ms: it doesn't hold ${fps} fps`);
  }
  const { gpu, textureMB, heapMB } = segments.at(-1);
  lines.push(`at the end: GPU ${say(gpu, ' ms')} · textures ${say(textureMB, ' MB')} · script memory ${say(heapMB, ' MB')}`);
  lines.push('', '  min   p50   p95    max   cpu   gpu  draws  tris k  tex  geo  quality  pixels');
  for (const s of segments) {
    const n = (v, w, f = 1) => (typeof v === 'number' ? v.toFixed(f) : '–').padStart(w);
    lines.push(`${n(s.at / 60, 5)} ${n(s.p50, 5)} ${n(s.p95, 5)} ${n(s.max, 6, 0)} ${n(s.cpuP95, 5)} ${n(s.gpu, 5)} ${n(s.draws, 6, 0)} ${n(s.triangles / 1000, 7, 0)} ${n(s.textures, 4, 0)} ${n(s.geometries, 4, 0)}  ${s.tier.padEnd(7)}  ${s.buffer}`);
  }
  const causes = Object.entries(r.causes).sort((a, b) => b[1].totalMs - a[1].totalMs);
  if (causes.length) lines.push('', 'long frames by cause:', ...causes.map(([c, v]) => `  ${c}: ${v.count}, ${Math.round(v.totalMs)} ms in all, ${Math.round(v.maxMs)} ms at worst`));
  if (r.spots?.length) lines.push('', 'slow places (squares of 64 m, the most time in slow frames first):', ...r.spots.map((s) => `  ${s.map} ${s.x},${s.z}: ${s.slow} of ${s.frames} frames over 40 ms · worst ${Math.round(s.max)} ms · up to ${s.draws} draws · ${Object.entries(s.causes).map(([c, n]) => `${c} ${n}×`).join(', ') || 'none over 50 ms'}`));
  if (r.slowest.length) lines.push('', 'slowest:', ...r.slowest.slice(0, 8).map((s) => '  ' + s));
  if (r.events.length) lines.push('', 'events:', ...r.events.map((e) => `  ${e.at.toFixed(1)} s ${e.kind}: ${e.detail}`));
  if (r.cutShort) {
    const away = r.cutShort.events.at(-1);
    lines.push('', `The session before this one stopped after ${(r.cutShort.total.seconds / 60).toFixed(1)} min without being closed${away?.kind === 'page' && away.detail === 'hidden' ? ', while in the background' : ': a crash or a dropped tab'}.`);
  }
  return { lines, misses };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  const arg = (name, or) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? or);
  if (!file) {
    console.error('usage: node scripts/session-report.mjs session.json [--fps=30] [--minutes=15]');
    process.exit(2);
  }
  const { lines, misses } = review(JSON.parse(readFileSync(file, 'utf8')), { fps: arg('fps', 30), minutes: arg('minutes', 0) });
  console.log(lines.join('\n'));
  console.log(misses.length ? `\nMISSED: ${misses.join('; ')}` : '\nwithin target');
  process.exit(misses.length ? 1 : 0);
}
