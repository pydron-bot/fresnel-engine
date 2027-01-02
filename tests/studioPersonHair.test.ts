import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { hair as Hair } from '../examples/studio-person/hair';

/**
 * The finished hairstyles of the person page. Branches that start from an older file have twice brought back an older
 * shape without anyone noticing: a count and the spread of all points tell.
 */
const FINISHED: [style: 'bob' | 'silver' | 'curl', phone: boolean, street: boolean, triangles: number, spread: number][] = [
  ['bob', false, false, 67896, 30.006],
  ['bob', false, true, 54096, 29.676],
  ['bob', true, false, 6410, 28.644],
  ['bob', true, true, 4624, 28.859],
  ['silver', false, false, 67896, 29.19],
  ['silver', false, true, 54096, 28.616],
  ['silver', true, false, 6410, 26.337],
  ['silver', true, true, 4624, 26.939],
  ['curl', false, false, 71656, 30.882],
  ['curl', false, true, 57856, 30.178],
  ['curl', true, false, 6114, 28.676],
  ['curl', true, true, 4628, 29.208],
];

describe('hairstyles of the person page', () => {
  let hair: typeof Hair;
  beforeAll(async () => {
    const pen = new Proxy({}, { get: (_t, k) => (/^create.*Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => pen }) });
    ({ hair } = await import('../examples/studio-person/hair'));
    return () => vi.unstubAllGlobals();
  });
  it.each(FINISHED)('%s, phone %s, street %s', (style, phone, street, triangles, spread) => {
    const { index, attributes } = hair(phone, street, undefined, style).mesh.geometry;
    const p = attributes.position;
    let sum = 0;
    for (let i = 0; i < p.count; i++) sum += p.getX(i) ** 2 + 2 * p.getY(i) ** 2 + 3 * p.getZ(i) ** 2 + p.getX(i) * p.getY(i);
    expect([index!.count / 3, +((1000 * sum) / p.count).toFixed(3)]).toEqual([triangles, spread]);
  });
});
