import { envelope } from '../../src/experimental/buildings/city';
import { design, parcel } from '../../src/experimental/buildings/parcel';
import type { TownHouse } from '../../src/experimental/town';

// A compact mill and its receiving shed. The campus generator also places
// freestanding tanks and annexes outside its central hall. Here every part
// must stay in a single reserved street lot.
export function dockBuilding(h: TownHouse) {
  const shed = h.kind === 'warehouse';
  const recipe = design({ kind: 'factory', seed: h.seed, palette: h.palette, width: 30, depth: 20 });
  return parcel(recipe, (m, p) => {
    const w = h.width - 0.8,
      d = h.depth - 4,
      roof = shed ? 7 : 10,
      front = d / 2 - 1.6;
    const bays = shed ? 3 : 5;
    envelope(m, p, { x: 0, z: -1.6, w, d, h: roof, bays, finish: shed ? 'shed' : 'works' });
    const steel = 0x465766;
    m.block(steel, 0, roof, -1.6, w + 0.3, 0.24, d + 0.3);
    if (m.level === 2) {
      if (!shed) for (let j = 0; j < 2; j++) m.block(0xb15b48, -w / 2 + 3 + j * 4, roof + 10, -5, 1.86, 20, 1.86);
      for (let i = 1; i < bays; i++) {
        const x = ((i + 0.5) * w) / bays - w / 2;
        m.panel(0x304556, x - 2, 1, x + 2, 5, front + 0.06);
      }
      return;
    }
    for (let i = 0; i < bays; i++) {
      const x = ((i + 0.5) * w) / bays - w / 2;
      if (!shed) {
        m.block(0x577580, x, roof + 0.74, -1.6, w / bays - 0.22, 1.3, d - 0.45);
        m.block(0x9fbdbe, x, roof + 0.89, front - 0.19, w / bays - 0.62, 0.7, 0.2);
      }
      if (i === 0) continue;
      m.block(0x859397, x, 0.47, front + 1.55, 4.45, 0.94, 3.1);
      m.block(steel, x, 4.98, front + 1.35, 4.55, 0.23, 2.68);
      m.block(0x304556, x, 2.91, front + 0.04, 3.96, 3.8, 0.08);
      if (m.level < 2)
        for (let j = 0; j < 8; j++) m.block(0x617581, x, 1.26 + j * 0.45, front + 0.1, 3.9, 0.38, 0.06);
      for (const s of [-1, 1]) m.block(0xf3b23c, x + s * 2.05, 1.05, front + 3.12, 0.14, 2.1, 0.14);
    }
    if (!shed)
      for (let j = 0; j < 2; j++) {
        const x = -w / 2 + 3 + j * 4;
        for (let i = 0; i < 6; i++) m.block(i % 2 ? 0xf3d2b2 : 0xb75939, x, roof + 1.5 + i * 3, -5, 1.86, 3, 1.86);
        m.block(steel, x, roof + 19.5, -5, 2.1, 0.6, 2.1);
      }
  });
}
