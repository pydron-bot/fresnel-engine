// npx vite-node scripts/lathe/moves.mjs IN.glb OUT.glb [REFERENCE.glb]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openGlb } from './binary.mjs';
import { bank } from './move-bank.mjs';
import { appendMotion, rig } from './move-file.mjs';
import { transfer } from './carry.mjs';

const [input, output, reference] = process.argv.slice(2);
const source = 'examples/public/assets/curbside/player.glb';
const paths = [input, output, reference, source].filter(Boolean);
if (!input || !output || new Set(paths.map(p => resolve(p))).size !== paths.length)
  throw Error('Use separate paths for IN.glb OUT.glb [REFERENCE.glb]');

function recording(bones, translations) {
  const tracks = [...bones.map(bone => ({ bone, path: 'rotation', values: [] })),
    ...translations.map(bone => ({ bone, path: 'translation', values: [] }))];
  return {
    frame() {
      for (const { bone, path, values } of tracks) {
        const value = path === 'rotation' ? bone.quaternion : bone.position;
        value.toArray(values, values.length);
      }
    },
    save(file, name, times) { appendMotion(file, name, times, tracks); },
  };
}

const original = openGlb(source), result = openGlb(input);
const proof = reference && openGlb(source);
if (proof) proof.doc.animations = [];
const library = {};
for (const { name, duration, body, at } of bank(original)) {
  const model = rig(result), bake = transfer(body, model);
  const fingers = /^(Punch|Uppercut|Aim|Shoot|Sit|Steer|Film|Board|Exit)/.test(name) ? bake.fingers : [];
  const out = recording([...bake.bones, ...fingers], [model.bone('pelvis')]);
  const before = proof && recording([body.bone('root'), ...bake.original],
    [body.bone('root'), body.bone('hips')]);
  const n = Math.ceil(duration * 60);
  if (!(n > 0 && Number.isFinite(n))) throw Error('Missing duration for ' + name);
  const times = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    at(times[i] = u * duration);
    bake.pose(name, u);
    out.frame();
    before?.frame();
  }
  out.save(result, name, times);
  before?.save(proof, name, times);
  library[name] = { ratio: bake.ratio, duration };
}
writeFileSync(output, result.finish());
if (proof) writeFileSync(reference, proof.finish());
console.log(Object.keys(library).length, 'moves. Leg ratio', library.Walk.ratio.toFixed(5));
