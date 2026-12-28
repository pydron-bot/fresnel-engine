/**
 * Holds the reader and a body file against what MHR itself says (scripts/mhr/truth.py), point by point.
 *
 *   npx vite-node scripts/mhr/check.ts -- <truth folder> <file.body> [more files]
 */
import { readFileSync } from 'node:fs';
import { BodyModel } from '../../src/experimental/people/bodyModel';

const [folder, ...files] = process.argv.slice(2).filter((a) => a !== '--');
const bodies = JSON.parse(readFileSync(`${folder}/bodies.json`, 'utf8')) as { bodies: number; shape: number[][]; parameters: number[][] };
const floats = (name: string): Float32Array => new Float32Array(new Uint8Array(readFileSync(`${folder}/${name}.f32`)).buffer);
const truth = floats('without'), joints = floats('joints');

for (const file of files) {
  const m = new BodyModel(new Uint8Array(readFileSync(file)).buffer), n = m.points * 3;
  let bone = 0;
  {
    let worst = 0, sum = 0, body = -1;
    const each: number[] = [];
    for (let b = 0; b < bodies.bodies; b++) {
      const states = m.skeleton(m.jointNumbers(bodies.parameters[b])), rest = m.build(bodies.shape[b]);
      for (let j = 0; j < m.joints.length; j++) bone = Math.max(bone, Math.hypot(...[0, 1, 2].map((r) => states[j * 8 + r] - joints[(b * m.joints.length + j) * 8 + r])));
      const v = m.skin(states, rest);
      for (let p = 0; p < n; p += 3) {
        const d = Math.hypot(v[p] - truth[b * n + p], v[p + 1] - truth[b * n + p + 1], v[p + 2] - truth[b * n + p + 2]);
        each.push(d);
        sum += d * d;
        if (d > worst) { worst = d; body = b; }
      }
    }
    each.sort((x, y) => x - y);
    console.log(`  largest ${(worst * 10).toFixed(4)} mm (body ${body}), 99 of 100 under ${(each[Math.floor(each.length * 0.99)] * 10).toFixed(4)}, rms ${(Math.sqrt(sum / each.length) * 10).toFixed(4)}`);
  }
  console.log(`${file}: ${bodies.bodies} bodies and poses, ${m.points} points`);
  console.log(`  joints: largest ${(bone * 10).toFixed(4)} mm`);
}
