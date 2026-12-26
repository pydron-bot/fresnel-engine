import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string): string => readFileSync(resolve(process.cwd(), rel), 'utf8');

/** Count distinct filtered `texture(<expr>, ...)` / `<node>.sample(` bases in a TSL snippet (excludes sampler-less loads). */
function countFilteredTextureBases(source: string): string[] {
  const bases = new Set<string>();
  const reTex = /\btexture\(\s*([a-zA-Z0-9_.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = reTex.exec(source)) !== null) bases.add(m[1]);
  const reSample = /\b([a-zA-Z0-9_]+)\.sample\(/g;
  while ((m = reSample.exec(source)) !== null) bases.add(m[1]);
  return [...bases].sort();
}

function sliceBetween(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  expect(start).toBeGreaterThan(-1);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return source.slice(start, end === -1 ? source.length : end);
}

describe('terrain fragment sampler budget', () => {
  it('uses sampler-less textureLoad for the nearest-filtered VT indirection table', () => {
    const surface = read('src/webgpu/terrain/surface.ts');
    expect(surface).toMatch(/\btextureLoad\(\s*vt\.indirTex\b/);
    expect(surface).not.toMatch(/\btexture\(\s*vt\.indirTex\b/);
  });

  it('uses sampler-less bilinear loads and NearestFilter for top-down WAO and cloud sky irradiance probes', () => {
    const topdown = read('src/webgpu/post/topdown.ts');
    expect(topdown).toMatch(/\btextureLoad\(\s*waoTex\b/);
    expect(topdown).not.toMatch(/\btexture\(\s*waoTex\b/);
    // Three.js r186 WGSLNodeBuilder only omits the NodeSampler binding when isUnfilterable(tex) is true (NearestFilter).
    expect(topdown).toMatch(/waoRT\.texture\.minFilter\s*=\s*waoRT\.texture\.magFilter\s*=\s*THREE\.NearestFilter/);

    const clouds = read('src/webgpu/sky/clouds.ts');
    expect(clouds).toMatch(/\bnode\.load\(/);
    expect(clouds).not.toMatch(/\bprobeTexNode\.sample\(/);
    expect(clouds).not.toMatch(/\bprobeHistNode\.sample\(/);
    expect(clouds).toMatch(/minFilter:\s*THREE\.NearestFilter,\s*magFilter:\s*THREE\.NearestFilter/);
  });

  it('keeps Render Lab terrain fragment samplers at or below WebGPU limit (16)', () => {
    const surface = read('src/webgpu/terrain/surface.ts');
    const surfaceBody = sliceBetween(surface, 'export function attachTerrainSurface(', '\nexport function ');
    const surfaceBases = countFilteredTextureBases(surfaceBody);
    expect(surfaceBases.length).toBeLessThanOrEqual(4); // vt.atlasTex + terrainArray.{albedo,hra,normal} (+ decalTex added separately)

    const topdownBody = sliceBetween(read('src/webgpu/post/topdown.ts'), 'addTo(material)', 'fx(material).add');
    const waoBases = countFilteredTextureBases(topdownBody);
    expect(waoBases.length).toBe(0);

    const cloudsBody = sliceBetween(read('src/webgpu/sky/clouds.ts'), 'const skyAmbientAt =', 'const reflMat =');
    const cloudShadowBases = countFilteredTextureBases(cloudsBody);
    expect(cloudShadowBases.length).toBeLessThanOrEqual(2); // shadowTexNode + lightMapNode only (probeTexNode uses .load)

    // Full Render Lab terrain budget:
    //   surface (4) + decalTex (1) + wao (0) + cloud shadows (2) + water caustics (1)
    //   + Three.js PBR (DFG 1 + PMREM 1) + shadows (1 point cube + 4 CSM cascades) = 15 <= 16.
    const estimatedTotal = surfaceBases.length + 1 /* decalTex */ + waoBases.length + cloudShadowBases.length + 1 /* caustics */ + 2 /* DFG+PMREM */ + 5 /* shadows */;
    expect(estimatedTotal).toBeLessThanOrEqual(16);
  });
});
