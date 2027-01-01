import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openGlb } from './binary.mjs';
import { middle } from './middle.mjs';
import { render } from './studio.mjs';

const [, , input, output] = process.argv;
if (!input || !output || resolve(input) === resolve(output)) throw Error('Use stages.mjs IN.glb OUT.glb with separate files');
const file = openGlb(input);
const { doc, append, accessor } = file;
if (doc.extensionsUsed?.includes('MSFT_lod')) throw Error('Choose a source without stages.');
const { fine, medium } = await middle(file);
const { png, center, span } = await render(readFileSync(input), 'bake');
const image = doc.images.push({ bufferView: append(Buffer.from(png, 'base64')), mimeType: 'image/png' }) - 1;
const index = doc.textures.push({ source: image, sampler: (doc.samplers ??= []).push({
  wrapS: 33071, wrapT: 33071, minFilter: 9729, magFilter: 9729,
}) - 1 }) - 1;
const material = doc.materials.push({
  name: 'Card', alphaMode: 'MASK', alphaCutoff: .36, doubleSided: true,
  pbrMetallicRoughness: { baseColorTexture: { index }, metallicFactor: 0, roughnessFactor: 1 },
  extensions: { KHR_materials_unlit: {} },
}) - 1;
if (!doc.extensionsUsed.includes('KHR_materials_unlit')) doc.extensionsUsed.push('KHR_materials_unlit');
const r = span / 2;
const mesh = doc.meshes.push({ name: 'Card', primitives: [{
  attributes: {
    POSITION: accessor(new Float32Array([-r,-r,0, r,-r,0, r,r,0, -r,r,0]), 'VEC3',
      { min: [-r,-r,0], max: [r,r,0] }),
    TEXCOORD_0: accessor(new Float32Array([0,1/3, 1/8,1/3, 1/8,0, 0,0]), 'VEC2'),
  },
  indices: accessor(new Uint16Array([0,1,2, 0,2,3]), 'SCALAR'), material,
}] }) - 1;
// A single card replaces the whole figure, never one card per bolt or body part.
const node = doc.nodes.push({ name: 'Stage 3', mesh, translation: center }) - 1;
(doc.extras ??= {}).latheCard = { node, columns: 8, rows: ['stand', 'left', 'right'] };
const result = file.finish();
writeFileSync(output, result);
console.log(input, fine, '→', medium, '→ 2 triangles,', result.length, 'bytes');
