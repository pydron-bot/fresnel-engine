// Make a private, local rig for Studio. Only run on a trusted Mơ source checkout.
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { DoubleSide, MeshStandardMaterial } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const [, , root, target] = process.argv;
if (!root || !target?.endsWith('.glb'))
  throw Error('Usage: node scripts/studio-ella-preview.mjs /path/to/mo-game /tmp/ella.glb');
const bundle = await build({
  entryPoints: [resolve(root, 'src/people/child/model.ts')],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  target: 'node22',
});
const { createChild } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
).catch((e) => {
  throw Error(e.message);
});
const child = createChild('hoodie', true, 'rest', true);
// Keep the original bind matrices, shared bones, face paint and tailoring. Omit
// the TSL-only shell, procedural chest print, simulation and camera correctives.
child.group.clear().add(child.rig.root, child.body, child.portrait);
child.group.name = 'Ella';
for (const part of [child.body, child.portrait])
  part.material = new MeshStandardMaterial({ side: DoubleSide, vertexColors: true, roughness: 0.84 });
for (const bone of child.skeleton.bones) bone.quaternion.identity();
child.group.updateMatrixWorld(true);
// GLTFExporter uses FileReader even for an untextured binary buffer.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const result = await new GLTFExporter().parseAsync(child.group, { binary: true });
await writeFile(target, new Uint8Array(result), { flag: 'wx' });
console.log(target, result.byteLength, 'bytes', child.skeleton.bones.length, 'joints');
