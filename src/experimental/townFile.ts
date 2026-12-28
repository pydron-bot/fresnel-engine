import { validateLandscape } from './landscape';
import { checkTownRoads, planTown, type TownDocument } from './town';
import type { StudioTile } from './worldTiles';

/** A road sketch and the ungraded grid beneath it. Only the source is authoritative. */
export interface TownFile {
  format: 'fresnel-town';
  version: 1;
  source: StudioTile[];
  document: TownDocument;
}
export function townFile(source: StudioTile[], document: TownDocument): TownFile {
  return { format: 'fresnel-town', version: 1, source, document };
}
export function readTown(text: string): TownFile {
  if (text.length > 8 * 1024 * 1024) throw Error('Town file is larger than 8 MiB');
  const file: TownFile = JSON.parse(text);
  if (
    file?.format !== 'fresnel-town' ||
    file.version !== 1 ||
    !Array.isArray(file.source) ||
    file.source.length !== 9
  )
    throw Error('Expected a version 1 town on nine tiles');
  const seen = new Set<string>();
  for (const tile of file.source) {
    if (![tile.x, tile.z].every((x) => Number.isInteger(x) && Math.abs(x) <= 1) || !Array.isArray(tile.nodes))
      throw Error('Invalid town tile');
    seen.add(tile.x + ',' + tile.z);
    validateLandscape(tile.terrain);
  }
  const roads = file.document?.roads;
  if (
    seen.size !== 9 ||
    !Array.isArray(roads) ||
    roads.some((r) => !Array.isArray(r?.points) || r.points.length > 128 || String(r.id).length > 80)
  )
    throw Error('Check the town grid and roads');
  checkTownRoads(roads);
  return file;
}

/** Quantize calculated coordinates to a micrometre at the interchange boundary.
 * Kept out of the sketch, so repeated builds never round the input again. */
export function townBytes(file: TownFile) {
  const { tiles, layout, houses, props } = planTown(file.source, file.document);
  const data = {
    format: 'fresnel-town-play',
    version: 1,
    settings: file.document.town,
    tiles,
    layout,
    houses,
    props,
  };
  return new TextEncoder().encode(
    JSON.stringify(data, (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)),
  );
}
