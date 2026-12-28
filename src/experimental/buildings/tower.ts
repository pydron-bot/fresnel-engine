import { countFor, paneWidth } from './metric';
import { frame, sample, type Elevation } from './layout';
import { box, parcel, xyz, design, type Design } from './parcel';
import { type Brush } from './fronts';

export function buildTower(input: Partial<Design> = {}) {
  return parcel(design({ ...input, kind: input.kind === 'stone' ? 'stone' : 'tower' }), (m, p) => {
    const r = p.recipe,
      H = r.storey * r.floors;
    const door = Math.min(4.6, r.base * r.storey - 0.15);
    const stone = r.kind === 'stone',
      cornice = stone ? 0xd7b993 : 0x9cbbc5,
      rail = 0x273742;
    const cuts = [
      0,
      r.base,
      ...Array.from({ length: r.setbacks }, (_, i) => Math.floor(r.floors * (1 - 0.15 * (r.setbacks - i)))),
      r.floors,
    ];
    const span = (k: number) => (k === 0 ? 0 : 1.4 + (k - 1) * 1.5);
    if (!m.level) p.floors.push(box([-r.width / 2, -0.16, -r.depth / 2], [r.width / 2, 0, r.depth / 2]));
    for (let k = 0; k < cuts.length - 1; k++) {
      const y = cuts[k] * r.storey,
        t = cuts[k + 1] * r.storey,
        w = r.width - 2 * span(k),
        d = r.depth - 2 * span(k);
      for (const side of [0, 1, 2, 3] as Elevation[]) {
        const at = frame(w, d, side);
        m.at = at;
        const a = (side % 2 ? d : w) / 2;
        const bays = r.spacing ? countFor(r, a * 2) : r.bays;
        if (!m.level && (!k || r.spacing))
          p.facades.push({ width: a * 2, height: H, bays, party: false, front: !side });
        if (!k && !m.level) {
          if (side) p.walls.push(box(at(-a, 0, -0.22), at(a, t, 0)));
          else
            for (const [l, b, u] of [
              [-a, 0, -2],
              [2, 0, a],
              [-2, door, 2],
            ])
              p.walls.push(box(at(l, b, -0.22), at(u, t, 0)));
        }
        const wall = (l: number, b: number, u: number) =>
          m.panel(
            (stone ? [0xffffff, 0xdec4ae, 0xc6b6a6, 0xc9b5a6] : [0xffffff, 0xabc7df, 0xa3b4c2, 0x83a0bc])[side],
            l,
            b,
            u,
            t,
            0,
            r.spacing ? 4 * k + side : side,
            [(l + a) / (2 * a), b / H, (u + a) / (2 * a), t / H],
          );
        if (!k && !side && m.level < 2) {
          wall(-a, 0, -2);
          wall(2, 0, a);
          wall(-2, door, 2);
          m.block(0x33495e, 0, door / 2, -4.5, 11, door, 0.2);
          m.block(0xffce77, 0, door * 0.75, -4.37, 9, 0.22, 0.13);
          m.block(0xa47e53, 0, 0.56, -3, 3, 1.1, 0.65);
        } else wall(-a, y, a);
        m.panel(cornice, -a, t - 0.25, a, t, 0.035);
        for (const sign of [-1, 1]) m.panel(cornice, sign * a - 0.13, y, sign * a + 0.13, t, 0.04);
        if (stone && m.level < 2) {
          m.block(0xe3c8a5, 0, t - 0.24, 0.23, 2 * a + 0.67, 0.44, 0.73);
          if (!m.level)
            for (let j = 0; j < bays; j++) {
              const u = a * ((2 * j + 1) / bays - 1);
              m.block(0xaa804f, u, t - 0.81, 0.14, 0.49, 0.68, 0.4);
            }
        }
        if (m.level < 2) {
          for (let j = 1; j < bays; j++) {
            const x = a * ((2 * j) / bays - 1);
            if (!k && !side && Math.abs(x) < 2.1) continue;
            if (!k || !m.level)
              m.block(
                stone ? 0xd1b18c : !k ? 0x859898 : cornice,
                x,
                (y + t) / 2,
                0.05,
                stone ? 0.39 : k ? 0.084 : 0.32,
                t - y,
                stone ? 0.42 : k ? 0.12 : 0.72,
              );
            else m.panel(cornice, x - 0.054, y, x + 0.054, t, 0.04);
          }
          if (!m.level)
            for (let j = cuts[k] + 1; j < cuts[k + 1]; j++)
              m.panel(rail, -a, r.storey * j - 0.12, a, r.storey * j, 0.07);
        }
      }
      m.at = xyz;
      m.face(0x627587, [
        [-w / 2, t, -d / 2],
        [w / 2, t, -d / 2],
        [w / 2, t, d / 2],
        [-w / 2, t, d / 2],
      ]);
    }
    const z = r.depth / 2;
    m.block(0x394a5b, 0, door + 0.23, z + 2, 13, 0.36, 4.4);
    if (m.level < 2) m.block(0xbfcfd2, 0, -0.09, 0, r.width, 0.18, r.depth);
    if (m.level < 2)
      for (const sign of [-1, 1]) {
        m.block(0xc8a56f, sign * 5.6, door / 2, z + 3.6, 0.29, door + 0.1, 0.29);
        m.block(0xffde8e, sign * 2.1, door / 2, z + 0.12, 0.15, door + 0.1, 0.22);
      }
    const half = r.width / 2 - span(cuts.length - 2) - 0.45;
    m.block(stone ? 0xc39d72 : rail, 0, H + 1.6, 0, half * 1.4, 3.2, 6);
    if (stone && m.level < 2) {
      m.block(0x506f67, 0, H + 3.25, 0, half * 1.52, 0.46, 6.8);
      for (const x of [-half, half])
        for (const z of [-3, 3]) {
          m.block(0xe3c8a5, x, H + 1.8, z, 0.91, 3.6, 0.91);
          m.block(0x637469, x, H + 3.86, z, 0.57, 0.52, 0.57);
        }
    }
    for (let j = 0; j < r.machines; j++) {
      const x = (j - (r.machines - 1) / 2) * 2.3;
      if (r.spacing && m.level === 2) m.panel(0x718899, x - 1, H + 3.2, x + 1, H + 4.8, 1.5);
      else m.block(0x718899, x, H + 4, 0, 2, 1.6, 3);
      if (m.level < 2) for (let i = 0; i < 6; i++) m.block(rail, x, H + 3.38 + i * 0.22, 1.52, 1.86, 0.083, 0.08);
    }
    for (const sign of [-1, 1]) {
      const x = sign * half;
      m.block(rail, x, H + 1, 0, 0.14, 2, 0.14);
      m.block(0xff3526, x, H + 2, 0, 0.52, 0.55, 0.52);
    }
  });
}
export function towerGlass(c: Brush, r: Design, w: number, h: number, hour: number) {
  const night = hour >= 18 || hour < 7,
    s = r.storey,
    count = r.spacing ? countFor(r, w) : r.bays,
    step = w / count,
    dx = r.spacing ? (r.kind === 'stone' ? paneWidth(r, false) / 0.54 : paneWidth(r, false) + 0.24) : step;
  if (r.kind === 'stone') {
    c.fillStyle = night ? '#514a4a' : '#d3b99a';
    c.fillRect(0, 0, w, h);
    for (let j = 0; j < count; j++)
      for (let i = 0; i < r.floors; i++) {
        const x = (j + 0.5) * step,
          y = (i + 1) * s,
          top = y - s * r.glass,
          lit = night && sample(r.seed + j, i * 71) < (hour < 7 ? 0.12 : Math.max(0.1, 0.83 - (hour - 18) * 0.11));
        c.fillStyle = '#271d1e56';
        c.fillRect(x - 0.32 * dx, top - 0.22, 0.64 * dx, y - top + 0.11);
        c.fillStyle = lit ? '#ffd78e' : night ? '#151b2d' : '#324356';
        c.fillRect(x - 0.27 * dx, top, 0.54 * dx, y - top - 0.17);
        c.fillStyle = night ? '#927159' : '#f9e1bc';
        c.fillRect(x - 0.34 * dx, y - 0.17, 0.68 * dx, 0.16);
        c.fillStyle = '#9a825e';
        c.fillRect(x - 0.05, top, 0.1, y - top);
        c.fillRect(x - 0.27 * dx, top + 0.56, 0.54 * dx, 0.08);
      }
    return;
  }
  const gradient = c.createLinearGradient(0, 0, w * 0.52, h);
  gradient.addColorStop(0, night ? '#48506d' : '#a4d9ea');
  gradient.addColorStop(0.59, night ? '#222c4e' : '#539cc0');
  gradient.addColorStop(1, night ? '#0d1730' : '#15364d');
  c.fillStyle = gradient;
  c.fillRect(0, 0, w, h);
  if (r.spacing) {
    c.fillStyle = night ? '#131e2a' : '#385262';
    c.fillRect(0, 0, w, h);
  }
  for (let j = 0; j < count; j++) {
    const x = j * step + (step - dx) * 0.5;
    if (r.spacing) {
      c.fillStyle = gradient;
      c.fillRect(x, 0, dx, h);
    }
    const cutoff = 0.61 + sample(r.seed, j + 842) * 0.29;
    c.fillStyle = '#0f1d3d45';
    c.fillRect(x, h * cutoff, dx, h * (1 - cutoff));
    c.fillStyle = sample(r.seed, j) > 0.5 ? '#fff4de20' : '#0c37482b';
    c.fillRect(x, 0, dx, h);
    for (let i = 0; i < r.floors; i++) {
      const y = i * s;
      const lit =
        night &&
        sample(r.seed, i * 41 + j + 878) <
          (i >= r.floors - r.base
            ? 0.95
            : hour >= 18 && hour < 24
              ? 0.63 - (hour - 18) * 0.092
              : 0.06 + hour * 0.02);
      c.fillStyle = i >= r.floors - r.base ? '#243947' : '#142a43cc';
      c.fillRect(x, y, dx, s * (1 - r.glass));
      if (lit) {
        c.fillStyle = sample(i * r.seed, j) > 0.25 ? '#f8c07a' : '#fff1cf';
        c.fillRect(x + 0.12, y + s * (1 - r.glass), dx - 0.24, s * r.glass * 0.86);
        c.fillStyle = '#52383580';
        c.fillRect(x + 0.12, y + s * 0.8, dx - 0.24, 0.18 * s);
      } else if (!night) {
        const blind = sample(r.seed + i * 13, j + 801);
        const top = y + (1 - r.glass) * s;
        c.fillStyle = blind > 0.46 ? '#eee2bc59' : '#152b463b';
        c.fillRect(x + 0.11, top, dx - 0.22, blind * s * r.glass * 0.57);
        c.fillStyle = '#18345777';
        c.fillRect(x + 0.04, y + s - 0.15, dx - 0.08, 0.15);
        c.fillStyle = '#f4ecce45';
        c.fillRect(x + 0.07, y + (1 - r.glass) * s, dx - 0.14, 0.11);
      }
    }
    c.fillStyle = '#c6dfecad';
    c.fillRect(x, 0, 0.088, h);
  }
}
