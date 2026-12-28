import { paneWidth } from '../../../src/experimental/buildings/metric';
import { sample } from '../../../src/experimental/buildings/layout';
import type { Parcel, Wall } from '../../../src/experimental/buildings/parcel';
import { streetFront, type Brush } from '../../../src/experimental/buildings/fronts';
import { millFront } from '../../../src/experimental/buildings/works';
import { cityFront } from '../../../src/experimental/buildings/city';
import { towerGlass } from '../../../src/experimental/buildings/tower';

// Like the district painters, all distances here are metres down from the roof.
// The Studio GLB carries daylight, including the glass, without a custom shader.
export function elevation(c: Brush, p: Parcel, wall: Wall, side: number) {
  const r = p.recipe,
    { width: w, height: h, bays } = wall,
    pitch = w / bays;
  const mill = r.kind === 'factory',
    shop = r.kind === 'shop',
    tower = r.kind === 'tower';
  const seed = r.seed + side * 137;
  const box = (color: string | CanvasGradient, x: number, y: number, a: number, b: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, a, b);
  };
  function shade(y: number, height: number, ...colors: string[]) {
    const g = c.createLinearGradient(0, y, 0, y + height);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  }
  if (tower) towerGlass(c, r, w, h, 13);
  else if (mill) millFront(c, p, wall, 13);
  else if (shop) streetFront(c, p, wall, 13);
  else cityFront(c, p, wall, 13);
  if (mill && wall.finish === 'works') {
    // Running bond with a few replaced bricks and damp joints.
    for (let i = 0; i < h / 0.21; i++) {
      const y = i * 0.21;
      box('#45333359', 0, y, w, 0.033);
      for (let j = 0; j < w / 0.55 + 1; j++) {
        const x = (j - 0.5 * (i % 2)) * 0.55;
        box('#302c273d', x, y, 0.033, 0.21);
        const salt = sample(seed + i, j);
        box(salt > 0.78 ? '#fed99929' : salt < 0.38 ? '#3b1f252f' : '#d3845216', x, y, 0.5, 0.18);
      }
    }
  }
  if (!wall.party)
    for (let floor = 0; floor < (mill ? 1 : r.floors); floor++) {
      const ground = !floor,
        display = shop && ground;
      const b = h - floor * r.storey;
      const y = mill
        ? 0.66
        : b - (shop ? (display ? 2.2 : 2.36) : tower ? r.glass * r.storey - 0.1 : r.storey - 0.52);
      const height = mill
        ? 1.72
        : shop
          ? display
            ? 1.84
            : 1.52
          : tower
            ? r.glass * r.storey - 0.27
            : r.storey - 1.36;
      const width = r.spacing
        ? paneWidth(r, ground, wall.finish === 'shed')
        : mill
          ? pitch - 0.92
          : shop
            ? display
              ? pitch - 0.24
              : pitch * 0.49
            : tower
              ? pitch - 0.34
              : pitch * 0.78;
      for (let j = 0; j < bays; j++) {
        const center = (j + 0.5) * pitch,
          x = center - width / 2;
        if (ground && wall.front && !mill && (tower ? Math.abs(center - w / 2) < 2 : j === Math.floor(bays / 2)))
          continue;
        const id = floor * 41 + j;
        const blind = sample(seed, id + 5),
          warm = sample(seed, id + 400) > 0.83;
        c.save();
        c.beginPath();
        c.rect(x, y, width, height);
        c.clip();
        if (tower) {
          // A single sky across the curtain wall. Each pane samples its part of
          // the reflected buildings below the horizon, with slight offsets at seams.
          const sky = shade(0, h, '#5182a0', '#8bb0c2', '#d5dfdc');
          box(sky, x, y, width, height);
          const block = Math.floor(j / 3);
          const roof = h - Math.min(h * 0.31, 7 + sample(seed, block + 700) * 17) + blind * 0.45;
          if (y + height > roof) {
            box(shade(roof, h - roof, '#536878', '#203643'), x, roof, width, h - roof);
            if (y >= roof)
              for (let i = 0; i < 2; i++)
                box('#11293960', x + width * (0.14 + 0.48 * i), y + 0.32, width * 0.32, height * 0.61);
          }
          box(warm ? '#e8b88030' : 'rgba(21,47,68,' + (0.06 + blind * 0.19) + ')', x, y, width, height);
          if (blind > 0.59) box('#d5d3bf43', x, y, width, height * (blind - 0.45));
          box('#d5e7e970', x, y, 0.068, height);
          box('#1a354890', x, y, width, 0.18);
          c.restore();
          continue;
        }
        const tint = warm ? '#b89368' : '#607e8a';
        box(
          shade(y, height, display ? '#302c2a' : tint, display ? '#604637' : '#395366', '#182938'),
          x,
          y,
          width,
          height,
        );
        if (display) {
          // A shop window has a lit interior, shelves, stock and a reflection on the outside.
          for (let k = 0; k < 3; k++) {
            const base = y + height - 0.16 - k * 0.43;
            if (k === 2 && sample(seed, id) > 0.5) continue;
            for (let l = 0; l < 15; l++) {
              const a = sample(seed + id * 57, k * 53 + l),
                size = 0.11 + 0.24 * a;
              box(
                ['#cb9256', '#c4b388', '#7c8772', '#905545', '#526475'][(r.palette + Math.floor(a * 5)) % 5],
                x + 0.06 + (width * l) / 15,
                base - size,
                width / 19,
                size,
              );
            }
            box('#201d21', x, base, width, 0.065);
            box('#cb9658', x, base, width, 0.021);
          }
          box('#ffcf77', x + width * 0.29, y + 0.19, width * 0.42, 0.055);
          if (sample(seed, j + 85) > 0.46 && width > 1.7) {
            const u = x + width * 0.19;
            box('#ad6c47', u - 0.22, y + 0.24, 0.48, 0.66);
            box('#f8c386', u - 0.12, y + 0.41, 0.26, 0.25);
            box('#573325', u - 0.17, y + 0.75, 0.37, 0.041);
          }
        } else if (!mill) {
          const extent = blind * 0.66 * height;
          box(warm ? '#d5b07e99' : '#bdc7bd73', x, y, width, extent);
          {
            for (let u = 0.08; u < extent; u += 0.1) box('#24314159', x, y + u, width, 0.022);
            const folds = 1 + Math.floor(5 * sample(seed + id, 12));
            for (let k = 0; k < folds; k++) box(k % 2 ? '#ddd1b649' : '#d5cfb32c', x + k * 0.09, y, 0.089, height);
          }
          box('#162e407e', center - width * 0.39, y + height * 0.83, width * 0.78, 0.3);
        }
        // The same broken skyline runs through neighbouring lights on each elevation.
        const skyline = y + height * (0.54 + 0.06 * Math.cos(center * 0.4));
        box(shade(y, height * 0.7, '#d1f0ff72', '#8fb7cb12'), x, y, width, skyline - y);
        for (let k = Math.floor(x / 0.46); k < (x + width) / 0.46; k++) {
          const v = skyline - 0.32 * sample(seed + 73, k);
          box('#182f4273', k * 0.46, v, 0.47, skyline - v + 0.23);
        }
        box(shade(y, 0.32, '#0f1924ab', '#111a2410'), x, y, width, 0.32);
        box('#10192064', x, y, 0.088, height);
        box('#bfe3ea8c', x + width - 0.048, y, 0.045, height);
        {
          const panes = mill ? Math.max(2, Math.round((width + 0.04) / 1.18)) : 2;
          for (let k = 1; k < panes; k++)
            box(mill ? '#273843' : '#b9c1bb', x + (width * k) / panes - 0.03, y, 0.06, height);
          box(mill ? '#273843' : '#c1c4b4', x, y + height * (shop ? 0.41 : 0.44), width, 0.06);
        }
        c.restore();
        {
          box(shade(y + height, 0.27, '#181c226a', '#251d1900'), x - 0.06, y + height + 0.04, width + 0.14, 0.27);
          for (const u of [x, x + width - 0.12]) {
            const run = 0.24 + sample(seed + 67, id) * 0.63;
            box(
              shade(y + height, run, 'rgba(44,30,14,' + (0.13 + 0.28 * r.wear) + ')', '#5a4a2b00'),
              u,
              y + height,
              0.105,
              run,
            );
          }
        }
      }
      if (wall.front && r.kind === 'apartments' && floor < r.floors - 1) {
        for (const u of [0.045, 0.665])
          box(shade(b - r.storey, 1.32, '#191b24b0', '#141e2500'), w * u, b - r.storey, w * 0.29, 1.32);
      }
    }
  if (mill && wall.front && wall.finish === 'works')
    for (let j = 1; j < bays; j++) {
      const x = pitch * (j + 0.5);
      box('#172735', x - 2.12, h - 4.99, 4.24, 3.9);
      for (let k = 0; k < 16; k++) {
        const y = h - 4.95 + k * 0.24;
        box(shade(y, 0.22, '#90a4a3', '#617681', '#47565b'), x - 2.06, y, 4.12, 0.23);
      }
      box(shade(h - 5.22, 2.3, '#161f29da', '#1220270d'), x - 2.36, h - 5.22, 4.72, 2.32);
      const sign = pitch >= 6.7 ? x - 2.99 : x;
      const top = pitch >= 6.7 ? h - 3.8 : h - 4.32;
      box('#ffd084', sign - 0.52, top, 1.04, 0.9);
      c.save();
      c.translate(sign, top + 0.71);
      c.scale(0.01, 0.01);
      c.font = 'bold 75px sans-serif';
      c.fillStyle = '#212931';
      c.textAlign = 'center';
      c.fillText(String(j), 0, 0);
      c.restore();
    }
  if (shop && wall.front)
    box(shade(h - r.storey + 0.77, 1.12, '#1a1217a8', '#29222500'), 0, h - r.storey + 0.77, w, 1.12);
  box(shade(0, 0.55, '#131f2e9e', '#32291f00'), 0, 0, w, 0.55);
  box(shade(h - 1.22, 1.22, '#44332500', '#33282521', '#232022a2'), 0, h - 1.22, w, 1.22);
  for (let i = 0; i < Math.ceil(w * 7); i++) {
    const run = sample(seed + 234, i) ** 3;
    box(
      'rgba(42,34,31,' + r.wear * 0.43 + ')',
      sample(seed + 91, i) * w,
      h - run * 1.2,
      0.02 + run * 0.14,
      run * 1.2,
    );
  }
}
