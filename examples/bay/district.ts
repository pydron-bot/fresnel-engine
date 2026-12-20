import { box, type SceneDocument, type SceneNode } from '../../src/experimental/scene';

// The editor's flat ground lies half a metre below its origin. Bay uses sea level + 0.65 m.
export const lift = 0.5;
export function district(): SceneDocument {
  const nodes: SceneNode[] = [];
  const white = '#fff0cf',
    dark = '#213b45',
    timber = '#ae6940',
    brass = '#ffc469',
    blue = '#288e94',
    red = '#e84e33';
  let group: SceneNode | undefined,
    serial = 0;
  function start(id: string, x: number, z: number) {
    group = box(id);
    group.group = true;
    group.position = [x, -lift, z];
    nodes.push(group);
    serial = 0;
  }
  function part(
    name: string,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    solid = false,
  ) {
    const n = box(group!.id + '-' + serial++);
    n.name = name;
    n.parent = group!.id;
    n.position = [x, y, z];
    n.scale = [w, h, d];
    n.surface.color = color;
    if (solid) n.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
    nodes.push(n);
    return n;
  }
  start('Quayside', 0, 0);
  part('Sea wall', '#56636a', 0, -0.85, 31.5, 180, 1.58, 81);
  part('Paving', '#d2baa0', 0, -0.035, 31.5, 180, 0.07, 81);
  for (const z of [0, 24]) {
    part('Boulevard', '#435263', 0, 0.009, z, 66, 0.018, 6);
    for (let i = -24; i <= 24; i += 4) part('Lane', white, i, 0.024, z, 1.9, 0.012, 0.09);
    part('Kerb', white, 0, 0.06, z - 3.1, 54, 0.12, 0.22);
    if (z === 0) {
      // Drop the kerb at the market parking strip so tyres sit on the road.
      part('Kerb', white, -14.5, 0.06, 3.1, 25, 0.12, 0.22);
      part('Kerb', white, 15.5, 0.06, 3.1, 23, 0.12, 0.22);
      part('Parking', '#454e57', 1, 0.009, 4.21, 6, 0.018, 2.42);
      for (const x of [-1.88, 3.88]) part('Bay line', white, x, 0.022, 4.25, 0.078, 0.008, 2.25);
    } else part('Kerb', white, 0, 0.06, z + 3.1, 54, 0.12, 0.22);
    for (let i = -4; i <= 4; i++) part('Crossing', white, z === 0 ? -4 : 0, 0.026, z + 0.64 * i, 2, 0.01, 0.32);
  }
  for (const x of [-30, 30]) {
    part('Avenue', '#435263', x, 0.009, 12, 6, 0.018, 18);
    for (let i = 5; i <= 19; i += 3) part('Lane', white, x, 0.024, i, 0.09, 0.012, 1.4);
  }
  for (const x of [-57, 57]) part('Gardens', '#86a15c', x, 0.01, 34, 46, 0.02, 72);
  part('The hills', '#658550', 0, 0.015, 51, 69, 0.03, 42);
  for (const x of [-20, 0, 20]) {
    start('Jetty ' + x, x, -9);
    part('Pier', timber, 0, -0.18, -5, 4, 0.33, 10.2);
    for (let i = 0; i < 24; i++)
      part('Deck board', i % 2 ? '#d28e57' : '#c88450', 0, 0.01, -0.2 - i * 0.415, 3.95, 0.04, 0.398);
    for (const s of [-1, 1])
      for (let j = 0; j < 4; j++) {
        part('Pile', dark, s * 1.88, -0.1, -0.4 - j * 3, 0.21, 1.62, 0.21, true);
        part('Cap', white, s * 1.88, 0.74, -0.4 - j * 3, 0.25, 0.1, 0.25);
      }
  }
  for (const x of [-80, -70, -60, -50, -40, -30, -25, -15, -10, -5, 5, 10, 15, 25, 30, 40, 50, 60, 70, 80]) {
    start('Promenade ' + x, x, -8.45);
    part('Bollard', dark, 0, 0.32, 0, 0.23, 0.64, 0.23, true);
    part('Top', brass, 0, 0.65, 0, 0.28, 0.09, 0.28);
    if (x % 10 === 0) {
      part('Post', dark, 0, 1.95, 0, 0.105, 3.9, 0.105);
      part('Lamp', brass, 0, 4, 0, 0.31, 0.58, 0.31);
      part('Shade', dark, 0, 4.35, 0, 0.55, 0.13, 0.55);
    }
  }
  // Open fish market, arcade and a second row of hotels. Model front faces toward the sea.
  for (const [i, x] of [-22, -13, -5, 5, 13, 22].entries()) {
    const c = ['#f3936b', '#79bdb0', '#f8ce71', '#faf0d5', '#cf6952', '#64a0b4'][i];
    const h = [10, 6, 4, 4, 7, 12][i];
    start('Harbour Row ' + (i + 1), x, 10.1);
    part('Rear wall', c, 0, h / 2, 3, 7, h, 0.3, true);
    for (const s of [-1, 1]) {
      part('Side', c, s * 3.42, h / 2, 0, 0.2, h, 6, true);
      part('Counter', timber, s * 2.6, 0.52, -1, 1.3, 1.04, 2.9, true);
      part('Counter top', white, s * 2.6, 1.07, -1, 1.48, 0.08, 3.1);
      part('Pillar', white, s * 3.27, 1.65, -3, 0.28, 3.3, 0.28, true);
      part('Shelf', dark, s * 1.7, 1.34, 2.63, 3.1, 0.16, 0.43);
      for (let j = 0; j < 5; j++)
        part('Ceramics', [blue, red, white][j % 3], s * (0.5 + j * 0.55), 1.62, 2.65, 0.24, 0.4, 0.24);
    }
    part('Lintel', c, 0, 3, -3, 6.9, 0.72, 0.28);
    part('Upper storey', c, 0, (h + 3.3) / 2, 0, 7, h - 3.3, 6.25);
    for (let y = 4.65; y < h - 0.55; y += 2.7) {
      for (const xx of [-2.2, 0, 2.2]) {
        part('Window', dark, xx, y, -3.15, 1.3, 1.62, 0.09);
        part('Pane', '#68a4ab', xx, y + 0.24, -3.21, 1.05, 0.92, 0.05);
        part('Sill', white, xx, y - 0.84, -3.23, 1.52, 0.15, 0.38);
      }
      part('Cornice', white, 0, y - 1.07, -3.07, 7.16, 0.15, 0.64);
    }
    for (let k = 0; k < 13; k++) {
      const awning = part(
        'Awning',
        k % 2 ? white : [red, blue][i % 2],
        (k - 6) * 0.54,
        2.76,
        -3.72,
        0.54,
        0.18,
        1.58,
      );
      awning.rotation = [-0.16, 0, 0, Math.sqrt(1 - 0.16 ** 2)];
    }
    part('Roof', white, 0, h + 0.15, 0, 7.52, 0.3, 6.83);
    part('Roof deck', timber, 0, h + 0.35, 0, 6.8, 0.1, 6);
    start('Hotel ' + (i + 1), x, 17);
    const high = [18, 13, 9, 12, 16, 22][i];
    part('Tower', c, 0, high / 2, 0, 7, high, 6, true);
    for (let y = 2; y < high; y += 2.8) {
      part('Glazing', dark, 0, y, 0, 7.04, 1.22, 6.04);
      part('Balcony', white, 0, y - 0.72, 0, 7.55, 0.22, 6.6);
    }
    part('Penthouse', white, 0.7, high + 0.7, 0, 4, 1.4, 4);
  }
  for (const x of [-23, -13, -7, 7, 13, 23]) {
    start('Seafront bench ' + x, x, -7.62);
    for (const side of [-1, 1]) {
      part('Leg', dark, 0.82 * side, 0.24, 0, 0.08, 0.48, 0.6);
      part('Back support', dark, 0.82 * side, 0.63, 0.25, 0.08, 0.78, 0.07);
    }
    part('Seat', timber, 0, 0.51, 0, 2.1, 0.1, 0.65, true);
    for (let i = 0; i < 3; i++) part('Slat', timber, 0, 0.69 + i * 0.135, 0.2, 2.1, 0.1, 0.065);
  }
  for (const x of [-26, -17.5, -9, 9, 17.5, 26]) {
    start('Cypress ' + x, x, 5.69);
    part('Planter', '#af5740', 0, 0.33, 0, 0.86, 0.66, 0.86, true);
    part('Rim', '#d7895f', 0, 0.64, 0, 0.96, 0.15, 0.96);
    part('Trunk', '#6b4833', 0, 1.35, 0, 0.25, 1.35, 0.25);
    for (let j = 0; j < 5; j++) {
      const w = [1.2, 1.56, 1.33, 1.04, 0.62][j];
      const n = part(
        'Foliage',
        ['#266148', '#307357', '#3f855c', '#539355', '#659e5d'][j],
        0,
        1.74 + j * 0.62,
        0,
        w,
        0.91,
        w,
      );
      n.rotation = [0, Math.sin(j * 0.3), 0, Math.cos(j * 0.3)];
    }
  }
  start('Beacon', -20, -17);
  for (let i = 0; i < 9; i++) {
    const w = 2.45 - i * 0.13;
    part('Tower band', Math.floor(i / 2) % 2 ? red : white, 0, 0.54 + i * 1.08, 0, w, 1.08, w, i === 0);
    if (i % 2 === 1) part('Porthole', dark, w / 2, 0.54 + i * 1.08, 0, 0.06, 0.55, 0.31);
  }
  part('Gallery', dark, 0, 9.86, 0, 2.83, 0.33, 2.83);
  part('Lantern', brass, 0, 10.71, 0, 1.44, 1.4, 1.44);
  part('Cap', red, 0, 11.55, 0, 2.35, 0.35, 2.35);
  part('Finial', dark, 0, 12.4, 0, 0.11, 1.5, 0.11);
  return { version: 1, spawn: [1, -5], nodes };
}

export function onLand(x: number, z: number) {
  return (
    Math.abs(x) <= 89.65 &&
    z <= 71.65 &&
    (z >= -8.68 || (z >= -18.68 && [-20, 0, 20].some((dx) => Math.abs(x - dx) < 1.67)))
  );
}
