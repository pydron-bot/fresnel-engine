import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blank, compare } from '../scripts/visual/compare.mjs';
import { PAGES } from '../scripts/visual/scenes.mjs';

const width = 240;
const height = 132;
type Paint = (x: number, y: number) => [number, number, number];
function picture(paint: Paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...paint(x, y), 255], (y * width + x) * 4);
  return { data, width, height };
}
/** A street: sky, a row of houses with windows, a road with a dashed line, a red car and a thin pole. */
const street: Paint = (x, y) => {
  if (x === 180 && y > 20 && y < 100) return [60, 62, 70];
  if (x > 100 && x < 136 && y > 92 && y < 106) return [200, 40, 44];
  if (y > 90) return y === 116 && x % 24 < 12 ? [236, 232, 214] : [88, 90, 98];
  if (y > 30 + 8 * Math.floor(x / 48)) return x % 12 > 7 && y % 14 > 8 ? [70, 96, 128] : [206, 176, 150];
  return [140 + y, 186 + (y >> 1), 232];
};
const expected = picture(street);
/** Different on every pixel, the same every run. */
const grain = (x: number, y: number, k: number) => ((x * 7919 + y * 104729 + k * 1299709) % 17) - 8;

describe('comparing two pictures', () => {
  it('lets through what a renderer changes from one run to the next', () => {
    const same = compare(expected, expected);
    expect(same).toMatchObject({ same: true, area: 0, block: 0, mean: 0 });
    // Grain and compression.
    const noisy = picture((x, y) => street(x, y).map((v, k) => v + grain(x, y, k)) as [number, number, number]);
    expect(compare(expected, noisy).same).toBe(true);
    // Every edge half a pixel or a pixel over, the thin pole included.
    expect(compare(expected, picture((x, y) => street(Math.min(width - 1, x + 1), y))).same).toBe(true);
    // A few single pixels out of place: a rasteriser's cracks.
    expect(compare(expected, picture((x, y) => (x * 31 + y * 17) % 997 === 0 ? [255, 255, 255] : street(x, y))).same).toBe(true);
  });
  it('stops at something missing, small as it is, and says where', () => {
    const empty = picture((x, y) => (x > 100 && x < 136 && y > 92 && y < 106 ? [88, 90, 98] : street(x, y)));
    const result = compare(expected, empty);
    expect(result.same).toBe(false);
    expect(result.area).toBeLessThan(0.02);
    expect(result.block).toBeGreaterThan(0.9);
    expect(result.at.x).toBeGreaterThanOrEqual(96);
    expect(result.at.x).toBeLessThan(136);
    // The same whichever picture has it.
    expect(compare(empty, expected).same).toBe(false);
  });
  it('stops at a wrong colour, a picture that got darker, and a blank one', () => {
    expect(compare(expected, picture((x, y) => (street(x, y)[0] === 206 ? [206, 150, 176] : street(x, y)))).same).toBe(false);
    expect(compare(expected, picture((x, y) => street(x, y).map((v) => v * 0.72) as [number, number, number])).same).toBe(false);
    expect(compare(expected, picture(() => [0, 0, 0]))).toMatchObject({ same: false });
  });
  it('marks what changed in red and takes a looser limit from a scene', () => {
    const empty = picture((x, y) => (x > 100 && x < 136 && y > 92 && y < 106 ? [88, 90, 98] : street(x, y)));
    const { difference, area } = compare(expected, empty);
    const at = (x: number, y: number) => [...difference.data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];
    expect(at(118, 99)[0]).toBeGreaterThan(at(118, 99)[1] * 2);
    expect(at(20, 99)[0]).toBe(at(20, 99)[1]);
    expect(compare(expected, empty, { area: area + 0.01, block: 1 }).same).toBe(true);
  });
  it('knows a picture of nothing', () => {
    expect(blank(expected)).toBe(false);
    expect(blank(picture(() => [0, 0, 0]))).toBe(true);
    expect(blank(picture((x, y) => [96 + grain(x, y, 0) / 4, 128, 160]))).toBe(true);
    // Fog with one thing in it is a picture.
    expect(blank(picture((x, y) => (x > 100 && x < 136 && y > 40 && y < 80 ? [40, 44, 50] : [150, 160, 170])))).toBe(false);
  });
  it('refuses pictures of different sizes', () => {
    expect(() => compare(expected, { ...expected, width: width / 2, height: height * 2 })).toThrow('240×132 and 120×264');
  });
});

describe('the approved pictures', () => {
  it('are one for each view and renderer, and no more', () => {
    const wanted = PAGES.flatMap(({ name, shots }) => shots.flatMap((shot) => ['webgl', 'webgpu'].map((on) => `${name}-${shot.name}-${on}.webp`)));
    expect(new Set(wanted).size).toBe(wanted.length);
    expect(readdirSync('scripts/visual/approved').sort()).toEqual(wanted.sort());
  });
});
