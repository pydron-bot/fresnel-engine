/**
 * Build Curbside's people GLBs on the engine's humanoid rig (no Blender):
 *
 *   npm run build:people            # all 9 bodies → examples/public/assets/curbside/<body>.glb
 *   npm run build:people -- cop     # just some
 *
 * Deterministic: the same source gives byte-identical files. Specs: examples/curbside-city/peopleSpec.ts.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildHumanoid, humanoidGlb, triangleCount } from '../src/assets/humanoid/index';
import { CURBSIDE_PEOPLE } from '../examples/curbside-city/peopleSpec';

const outDir = resolve(__dirname, '../examples/public/assets/curbside');
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
for (const [name, spec] of Object.entries(CURBSIDE_PEOPLE)) {
  if (only.length && !only.includes(name)) continue;
  const asset = buildHumanoid(name, spec);
  const bytes = humanoidGlb(asset, spec);
  writeFileSync(resolve(outDir, `${name}.glb`), bytes);
  const tris = (lod: 0 | 1, variants: boolean) =>
    asset.parts.filter((p) => p.lod === lod && (variants || p.variant === undefined)).reduce((n, p) => n + triangleCount(p.geometry), 0);
  console.log(
    `${name}.glb  ${(bytes.byteLength / 1024).toFixed(0)} KB  near ${tris(0, true)} tris (${tris(0, false)} without variety parts)  far ${tris(1, true)} (${tris(1, false)})  ${asset.clips.length} clips`,
  );
}
