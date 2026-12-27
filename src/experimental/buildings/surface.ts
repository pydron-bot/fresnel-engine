import type { Point, HouseLayout } from './layout';
import type { Steps } from '../../core/steps';

export interface BuildingStyle<R> {
  generation: number;
  recipe: (input?: Partial<R>) => R;
  plan: (recipe: R) => Steps<HouseLayout>;
  mesh: (recipe: R, plan: HouseLayout, distance: Distance) => Steps<HouseMesh>;
}
export type Distance = 0 | 1 | 2 | 3;
export const buildingBudgets = [15000, 3000, 300, 2] as const;
export type Paint =
  | 'lime'
  | 'oak'
  | 'reed'
  | 'ridge'
  | 'glass'
  | 'shutter'
  | 'stone'
  | 'iron'
  | 'brick'
  | 'lamp'
  | 'leaf'
  | 'petal'
  | 'floor'
  | 'dark'
  | 'rope'
  | 'facade'
  | 'portrait';
export interface Panel {
  corners: Point[];
  paint: Paint;
  tone: number;
  tile: number;
}
export interface HouseMesh {
  panels: Panel[];
  triangles: number;
}
export type Transform = (x: number, y: number, z: number) => Point;
const snap = (v: number) => Math.round(v * 100000) / 100000;
const rounded = ([x, y, z]: Point): Point => [snap(x), snap(y), snap(z)];
export class Surfaces {
  readonly data: HouseMesh = { panels: [], triangles: 0 };
  face(paint: Paint, corners: Point[], tone = 1, tile = 0) {
    this.data.panels.push({ corners: corners.map(rounded), paint, tone: snap(tone), tile });
    this.data.triangles += corners.length - 2;
  }
  plane(f: Transform, paint: Paint, l: number, b: number, r: number, t: number, z: number, tone = 1, tile = 0) {
    this.face(paint, [f(l, b, z), f(r, b, z), f(r, t, z), f(l, t, z)], tone, tile);
  }
  // Extrude the front four corners back to the next four in matching order.
  prism(paint: Paint, a: Point[], b: Point[], tone = 1, back = true) {
    this.face(paint, a, tone);
    if (back) this.face(paint, [...b].reverse(), tone * 0.88);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.face(paint, [b[i], b[j], a[j], a[i]], tone * [0.61, 0.83, 1.08, 0.92][i]);
    }
  }
  box(
    f: Transform,
    p: Paint,
    l: number,
    b: number,
    r: number,
    t: number,
    z: number,
    out: number,
    tone = 1,
    back = false,
  ) {
    const rect = (d: number) => [f(l, b, d), f(r, b, d), f(r, t, d), f(l, t, d)];
    this.prism(p, rect(out), rect(z), tone, back);
  }
}
