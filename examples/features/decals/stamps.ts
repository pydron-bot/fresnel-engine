import type { PlacedDecalSpec } from '../../../src/experimental/decals';

export function openingMarks() {
  const list: PlacedDecalSpec[] = [];
  function add(
    kind: string,
    position: PlacedDecalSpec['position'],
    w: number,
    h: number,
    normal: PlacedDecalSpec['normal'] = [0, 1, 0],
    angle = 0,
    wear = 0.08,
    depth = 0.21,
  ) {
    const n = list.length + 1;
    list.push({
      id: 'corner_' + n,
      kind,
      position,
      size: [w, h, depth],
      normal,
      angle,
      wear,
      opacity: 0.95,
      layer: n < 4 ? 0 : 2,
      seed: n * 17,
    });
  }
  const wall = [0, 0, 1] as const;
  const side = [1, 0, 0] as const;
  add('road_patch', [-2.6, 0, 0.45], 2.72, 1.34, undefined, 0.04, 0.26);
  add('window_runoff', [0, 2.2, -3.2], 1.94, 3.6, [1, 0, 1], 0, 0.08, 1.65);
  add('pipe_leak', [-2.22, 2.07, -3.2], 1.29, 3.13, wall);
  add('moss', [-1.32, 0.39, -3.14], 2.7, 0.83, wall, 0.01, 0.03, 0.32);
  add('peak_poster', [-1.47, 1.67, -3.2], 1.34, 1.65, wall, 0.043);
  add('fish_poster', [-0.67, 1.4, -3.2], 0.94, 1.24, wall, -0.074);
  add('fruit_stickers', [-2.81, 1.14, -3.02], 0.36, 0.42, wall, 0.21);
  add('bolt_rust', [-2.63, 2.36, -2.98], 0.52, 1.62, wall);
  add('plaster_split', [0, 1.69, -4], 0.91, 2.46, side, 0.08);
  add('window_runoff', [0, 1.07, -5.47], 2.34, 1.65, side);
  add('spray_wave', [0, 0.96, -6.71], 1.59, 1.15, side);
  add('chalk_flower', [0.75, 0.196, -2.4], 0.85, 0.78, undefined, -0.34);
  add('oil_spots', [0.24, 0, 0.8], 2.42, 2.28, undefined, -0.35);
  add('asphalt_crack', [-1.63, 0, 0.66], 2.51, 2.07, undefined, 0.26);
  add('tire_scuff', [2.55, 0, 1.53], 3.67, 1.88, undefined, -0.23);
  add('hatching', [-2.57, 0.115, -1.11], 3.14, 1.03, [0, 0.72, 0.69], 0, 0.36, 0.94);
  add('moss', [-0.64, 0.094, -1], 1.21, 0.74, [0, 0.72, 0.69], 0, 0.11, 0.72);
  add('gum', [-1.45, 0.196, -1.64], 0.87, 0.68);
  add('straight', [3.5, 0, -1.3], 1.42, 2.61, undefined, Math.PI, 0.42);
  return list;
}
