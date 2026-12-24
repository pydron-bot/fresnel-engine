// One line a run, from the probe's JSON.
import { readFileSync } from 'node:fs';
for (const f of process.argv.slice(2)) {
  let d; try { d = JSON.parse(readFileSync(f, 'utf8')); } catch { console.log('ROW', f, 'missing'); continue; }
  const st = Object.fromEntries(d.boot.steps.map((s) => [s.step.trim(), Math.round(s.ms)]));
  const B = d.builds.filter((x) => !x.compute), ms = (l) => Math.round(l.reduce((a, x) => a + x.ms, 0));
  const pre = B.filter((x) => x.mrt.includes('reflectivity')), codes = new Set(B.map((x) => x.rv + ',' + x.rf)).size, like = new Set(B.map((x) => x.nv + ',' + x.nf)).size;
  const link = ['backend._completeCompile', 'backend.createRenderPipeline'].map((k) => Math.round(d.buckets[k]?.self ?? 0)).join('+');
  const cpu = d.cpu ? ` cpu ${d.cpu}` : '';
  console.log('ROW', d.backend, d.map, d.tier, (d.lt || 'base').padEnd(52), 'main', st['prewarm: main-thread build'], 'compile wait', st['prewarm: compile wait'], 'first frames', st['prewarm: first frames'], 'gpu', st['prewarm: GPU finishing them'], '| builds', B.length, ms(B), 'ms; pre-pass', pre.length, ms(pre), 'ms; nodes', B.reduce((a, x) => a + x.made, 0), '; codes', codes, 'alike', like, '; pipelines', d.boot.notes.pipelines, 'reused', d.boot.notes['builds reused'], '; link ms', link, '; why', JSON.stringify(d.twinWhy), JSON.stringify(d.links) + cpu);
}
