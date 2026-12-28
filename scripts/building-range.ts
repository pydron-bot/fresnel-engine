// Walk every slider step with the other dimension at maximum. Keep this longer
// exercise separate from the quick dimension regressions.
import { authorLimits, design, kinds, footprints } from '../src/experimental/buildings/parcel';
import { buildStreetHouse } from '../src/experimental/buildings/street';
import { cottageRecipe } from '../src/experimental/buildings/layout';
import { buildCottage } from '../src/experimental/buildings/cottage';
import { buildingBudgets } from '../src/experimental/buildings/surface';
import { measured, metricLimits } from '../src/experimental/buildings/metric';
import { closeFaces, detailed } from '../examples/studio/buildings/details';

for (const kind of [...kinds, 'cottage'] as const) {
  const limits = metricLimits(kind);
  const shapes = kind === 'shop' || kind === 'keys' ? footprints : (['straight'] as const);
  const peaks = [0, 0, 0, 0];
  let count = 0,
    studio = 0;
  for (const axis of ['width', 'depth'] as const) {
    const [start, end, step] = limits[axis];
    for (let i = 0; i <= Math.round((end - start) / step); i++) {
      for (const bays of limits.bays.slice(0, 2))
        for (const footprint of shapes) {
          const size = {
            width: limits.width[1],
            depth: limits.depth[1],
            bays,
            [axis]: Number((start + i * step).toFixed(2)),
          };
          let triangles: number[], near: number;
          if (kind === 'cottage') {
            const cottage = buildCottage(
              measured({ ...cottageRecipe(), ...size, floors: 2, chimney: true, pattern: 'cross' }),
            );
            triangles = cottage.levels.map((l) => l.triangles);
            near = triangles[0];
          } else {
            const item = buildStreetHouse(
              measured({
                ...design({ kind }),
                ...size,
                footprint,
                floors: authorLimits(kind).floors[1],
                setbacks: 3,
                base: 4,
                docks: 12,
                machines: 8,
                yard: 8,
                chimneys: 2,
                tanks: 3,
                seed: count,
              }),
            );
            triangles = item.counts;
            near = detailed(kind)
              ? closeFaces(item).reduce((total, f) => total + f.p.length - 2, 0)
              : triangles[0];
          }
          if (
            !(near > 0 && near <= buildingBudgets[0]) ||
            triangles.some((n, j) => !(n > 0 && n <= buildingBudgets[j]))
          )
            throw Error(JSON.stringify({ kind, size, triangles, near }));
          triangles.forEach((n, j) => (peaks[j] = Math.max(peaks[j], n)));
          studio = Math.max(studio, near);
          count++;
        }
    }
  }
  console.log(kind, count, 'district / village', peaks, 'Studio', studio);
}
