import type { Rest } from '../../src/index';
import type { MapPropDef } from '../../src/world/mapTypes';
import type { PropInstancer } from '../../src/world/propInstancer';
import { placeFor } from './places/index';

/** Plant the central avenue between existing lamps. Keep original prop indices stable
 * by appending to the map after the street furniture and power poles have been placed.
 * Sixteen blocks × two kerbs × two gaps is a hard cap of 64 extra instances.
 */
export function boulevardPlants(props: readonly MapPropDef[]): MapPropDef[] {
  const additions: MapPropDef[] = [];
  const centre = props.filter((p) => Math.abs(p.x) < 13);
  const lamp = (x: number, z: number) =>
    centre.some((p) => p.kind === 'streetlamp' && Math.abs(p.x - x) < 0.2 && Math.abs(p.z - z) < 0.2);
  for (let row = -8; row < 8; row++) {
    for (const side of [-1, 1]) {
      for (const offset of [16, 32]) {
        const x = side * 8.6,
          start = row * 64 + offset;
        // Leave breaks along parks, crossings, unlit lots and the city boundary.
        if (!lamp(x, start) || !lamp(x, start + 16)) continue;
        const palm = offset === (side > 0 ? 32 : 16);
        for (const gap of [8, 6, 10, 4, 12]) {
          const z = start + gap;
          if (centre.some((p) => Math.abs(p.x - x) < 2.7 && Math.abs(p.z - z) < (p.kind === 'planter' ? 6 : 2.55)))
            continue;
          additions.push({
            kind: palm ? 'palm' : 'planter',
            x,
            z,
            heading: (-side * Math.PI) / 2,
            scale: palm ? 0.85 : 1,
          });
          break;
        }
      }
    }
  }
  return additions;
}

/** PropInstancer resolves equal root names in URL order, preserving the original
 * prop transforms, animation slots, culling and physics. Retry the stock pack
 * alone on a missing optional asset, so ramps and knockables still load. */
export async function upgradeCanopy(
  props: Pick<PropInstancer, 'upgradeFromGlb'>,
  base: string,
  version: string,
  map: string,
  enabled: boolean,
  rest?: Rest,
  sequential = false,
): Promise<number> {
  const asset = (name: string) => base + name + '.glb?v=' + encodeURIComponent(version);
  const load = (urls: string[]) => (rest || sequential ? props.upgradeFromGlb(urls, rest, sequential ? { sequential: true } : undefined) : props.upgradeFromGlb(urls));
  const stock = placeFor(map).forestProps ? [asset('props'), asset('forest')] : [asset('props')];
  if (enabled) {
    try {
      return await load([asset('canopy'), ...stock]);
    } catch (e) {
      console.warn('[Curbside] Canopy unavailable. Retrying stock scenery.', e);
    }
  }
  return load(stock);
}
