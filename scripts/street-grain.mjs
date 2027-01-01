// Draw in normalized cell space while packing. No extra sampler or runtime geometry.
const sat = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, f) => a + (b - a) * f;
function grain(x, y) {
  let h = Math.imul(x, 19990303) ^ Math.imul(y, 427451);
  h = Math.imul(h ^ (h >>> 15), 0x7feb352d);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(u, v) {
  const i = Math.floor(u),
    j = Math.floor(v),
    x = u - i,
    y = v - j;
  return mix(mix(grain(i, j), grain(i + 1, j), x), mix(grain(i, j + 1), grain(i + 1, j + 1), x), y);
}

export function weatherStreet(tile, cell, gutter, id) {
  if (![4, 7, 11].includes(id)) return;
  const side = cell - 2 * gutter;
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const p = 4 * ((j + gutter) * cell + i + gutter);
      const u = (i + 0.5) / side,
        v = (j + 0.5) / side;
      const grit = grain(i, j);
      const fleck = noise(u * 55, v * 36);
      const clump = noise(u * 13, v * 11);
      const x = u - 0.5,
        y = v - 0.5;
      if (id === 7) {
        // The crew cuts long straight runs. Chips follow the saw, with a
        // raised, nearly black band of bitumen sealing the joint on both sides.
        const edge = Math.min((0.448 - Math.abs(x + 0.028 * y)) * 1.6, 0.426 - Math.abs(y - 0.02 * x));
        const d = edge + 0.055 * (clump - 0.5) + 0.024 * (fleck - 0.5) + 0.012 * (grit - 0.5);
        const line = 0.013 + 0.017 * noise(u * 17, v * 19);
        const centre = sat((d - line) * 95);
        const stone = 50 + 19 * grit + 10 * fleck + 6 * clump + tile[p + 1] * 0.056;
        const value = mix(14 + 14 * grit, stone, centre);
        tile[p] = value;
        tile[p + 1] = value + 1;
        tile[p + 2] = value + 4;
        tile[p + 3] = 255 * sat(120 * d + 0.5) * mix(0.98, 0.66 + 0.16 * grit, centre);
      } else if (id === 4) {
        // Growth climbs the damp return of the door jamb. Roots darken where
        // the sill meets the steel. Broken islands expose the paint above it.
        const height = 0.926 - v;
        const reach = 0.06 + 0.61 * Math.exp(-5.5 * u) + 0.19 * clump;
        const mass = sat((reach - height + 0.22 * (fleck - 0.56) + 0.18 * (grit - 0.6)) * 9);
        const root = sat(height * 6);
        const green = 24 * root + 16 * clump + 13 * grit;
        tile[p] = 30 + green * 0.88;
        tile[p + 1] = 31 + green;
        tile[p + 2] = 18 + green * 0.53;
        tile[p + 3] = 248 * mass * sat((height + 0.03 * (fleck - 0.5)) * 48) * sat(u * 25) * sat((0.99 - u) * 4);
      } else {
        // A matching pair. Narrow rib gaps, worn shoulders and unequal
        // run-out make it possible to overlap two lengths on a long approach.
        const offset = y - 0.039 * Math.sin(u * 3.4) + 0.017;
        const r = Math.abs(offset) - 0.248;
        const edge = sat((0.033 - Math.abs(r) + 0.008 * (fleck - 0.5)) * 190);
        const rib = 0.48 + 0.52 * sat((Math.abs(Math.sin(r * 146)) - 0.13) * 6);
        const contact = sat((0.5 - Math.abs(x)) * 6) * (0.3 + 0.48 * clump + 0.22 * grit);
        tile[p] = 31;
        tile[p + 1] = 30;
        tile[p + 2] = 29;
        tile[p + 3] = 255 * edge * rib * contact;
      }
    }
}
