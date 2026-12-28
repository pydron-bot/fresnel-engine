import { harbourTerrain } from '../../src/experimental/town';
import { readTown, townFile, type TownFile } from '../../src/experimental/townFile';
import { sampleWorld } from './worldSamples';

export type TownSite = 'coast' | 'valley' | 'flat';
export function townSource(site: TownSite) {
  if (site === 'coast') return harbourTerrain();
  const { tiles } = sampleWorld();
  if (site === 'flat')
    for (const t of tiles) {
      t.terrain.heights.fill(-0.12);
      t.terrain.paint.fill(0x87a968);
      t.nodes = [];
    }
  return tiles;
}

// Only the base terrain is generated. Roads, land edits and pins always
// come from the sketch. Keep a literal fallback for any custom source.
export function packTown(file: TownFile, site: TownSite, hour: number) {
  const { source, document } = readTown(JSON.stringify(file));
  const original = JSON.stringify(source) === JSON.stringify(townSource(site));
  return JSON.stringify({ hour, site, document, source: original ? undefined : source }).replaceAll(
    '<',
    '\\u003c',
  );
}
export function unpackTown(text: string) {
  const { hour, site, document, source } = JSON.parse(text);
  if (!(hour >= 13 && hour <= 20) || !['coast', 'valley', 'flat'].includes(site))
    throw Error('Check the town site and hour.');
  return { hour, file: readTown(JSON.stringify(townFile(source ?? townSource(site), document))) };
}
