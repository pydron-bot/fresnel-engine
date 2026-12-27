// Every shader a level makes from the start to a rainy night, for comparing two checkouts.
import { args, say, start } from './h.mjs';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const { map = 'city', tier = 'phone', backend = 'webgpu', out } = args;
const s = await start();
const p = await s.open(`map=${map}&tier=${tier}&play=1&hour=22&rain=1&seed=5${backend === 'webgl' ? '&backend=webgl' : ''}`);
await p.frames(12);
const codes = await p.evaluate(() => window.GPUC.codes.concat(window.GLC ?? []));
const norm = (c) => c.replace(/_?\d+\b/g, (m) => m).replace(/\b(nodeVar|nodeVarying|nodeUniform|NodeBuffer_|node|bufferAttribute|instance|StorageBuffer_|UniformBuffer_)\d+/g, '$1#').replace(/fe_[a-z0-9]+/g, 'fe#');
const count = new Map(); for (const c of codes) { const h = createHash('sha1').update(norm(c)).digest('hex').slice(0, 12); count.set(h, { n: (count.get(h)?.n ?? 0) + 1, c }); }
const st = await p.evaluate(() => { const d = window.curbsideDemo, i = d.pipeline.renderer.info; return { tier: d.pipeline.tier, gpu: d.pipeline.backendName, draws: d.pipeline.stats.draws, tris: d.pipeline.stats.triangles, tex: i.memory.textures, geo: i.memory.geometries }; });
say(`${tier} ${backend} ${map}`, JSON.stringify({ ...st, ...(await p.count()), codes: codes.length, kinds: count.size }));
writeFileSync(out, JSON.stringify([...count].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([h, v]) => [h, v.n, v.c])));
await s.stop(); process.exit(s.problems.length ? 1 : 0);
