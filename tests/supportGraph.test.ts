import { describe, expect, it } from 'vitest';
import { SupportGraph, type SupportPart } from '../src/experimental/supportGraph';

const ground: SupportPart = { id: 'g', anchor: true, strength: 100 };

describe('SupportGraph', () => {
  it('breaks directly and cascades dependents', () => {
    const g = new SupportGraph([
      ground,
      { id: 'post', strength: 5, supports: ['g'] },
      { id: 'beam', strength: 5, supports: ['post'] },
      { id: 'roof', strength: 5, supports: ['beam'] },
    ]);
    expect(g.hit('post', 2)).toEqual([]);
    expect(g.health('post')).toBe(3);
    expect(g.hit('post', 3)).toEqual(['post', 'beam', 'roof']);
    expect(g.isDown('roof')).toBe(true);
    expect(g.health('roof')).toBe(0);
    expect(g.hit('post', 1)).toEqual([]);
  });

  it('keeps a beam bridging two posts until both fail', () => {
    const g = new SupportGraph([
      ground,
      { id: 'a', strength: 1, supports: ['g'] },
      { id: 'b', strength: 1, supports: ['g'] },
      { id: 'beam', strength: 9, supports: ['a', 'b'] },
    ]);
    expect(g.hit('a', 1)).toEqual(['a']);
    expect(g.isDown('beam')).toBe(false);
    expect(g.hit('b', 1)).toEqual(['b', 'beam']);
  });

  it('honors minSupports', () => {
    const g = new SupportGraph([
      ground,
      { id: 'a', strength: 1, supports: ['g'] },
      { id: 'b', strength: 1, supports: ['g'] },
      { id: 'c', strength: 1, supports: ['g'] },
      { id: 'slab', strength: 9, supports: ['a', 'b', 'c'], minSupports: 2 },
    ]);
    expect(g.hit('a', 1)).toEqual(['a']);
    expect(g.hit('c', 1)).toEqual(['c', 'slab']);
  });

  it('does not let loops hold each other up', () => {
    const g = new SupportGraph([
      ground,
      { id: 'root', strength: 1, supports: ['g'] },
      { id: 'x', strength: 9, supports: ['root', 'y'], minSupports: 1 },
      { id: 'y', strength: 9, supports: ['x'] },
    ]);
    expect(g.hit('root', 1)).toEqual(['root', 'x', 'y']);
  });

  it('lets a loop stand with enough independent rooted support', () => {
    const g = new SupportGraph([
      ground,
      { id: 'r1', strength: 1, supports: ['g'] },
      { id: 'r2', strength: 1, supports: ['g'] },
      { id: 'x', strength: 9, supports: ['r1', 'y'] },
      { id: 'y', strength: 9, supports: ['r2', 'x'] },
    ]);
    expect(g.hit('r1', 1)).toEqual(['r1']);
    expect(g.hit('r2', 1)).toEqual(['r2', 'x', 'y']);
  });

  it('can break anchors and resets everything', () => {
    const g = new SupportGraph([
      { id: 'g', anchor: true, strength: 2 },
      { id: 'p', strength: 5, supports: ['g'] },
    ]);
    expect(g.hit('g', 2)).toEqual(['g', 'p']);
    g.reset();
    expect(g.isDown('g')).toBe(false);
    expect(g.health('p')).toBe(5);
    expect(g.hit('p', 1)).toEqual([]);
  });

  it('validates construction', () => {
    const p = (o: Partial<SupportPart>): SupportPart => ({ id: 'p', strength: 1, supports: ['g'], ...o });
    expect(() => new SupportGraph([ground, ground])).toThrow(/duplicate/);
    expect(() => new SupportGraph([ground, p({ supports: ['nope'] })])).toThrow(/unknown support/);
    expect(() => new SupportGraph([ground, p({ supports: ['p'] })])).toThrow(/itself/);
    expect(() => new SupportGraph([ground, p({ supports: ['g', 'g'] })])).toThrow(/twice/);
    expect(() => new SupportGraph([ground, p({ strength: 0 })])).toThrow(/strength/);
    expect(() => new SupportGraph([ground, p({ strength: NaN })])).toThrow(/strength/);
    expect(() => new SupportGraph([ground, p({ minSupports: 0 })])).toThrow(/minSupports/);
    expect(() => new SupportGraph([ground, p({ minSupports: 2 })])).toThrow(/minSupports/);
    expect(() => new SupportGraph([ground, p({ minSupports: 1.5 })])).toThrow(/minSupports/);
    expect(() => new SupportGraph([{ id: '', strength: 1, anchor: true }])).toThrow(/id/);
  });

  it('rejects initially unsupported graphs', () => {
    expect(() => new SupportGraph([ground, { id: 'float', strength: 1 }])).toThrow(/not supported/);
    expect(
      () =>
        new SupportGraph([
          ground,
          { id: 'x', strength: 1, supports: ['y'] },
          { id: 'y', strength: 1, supports: ['x'] },
        ]),
    ).toThrow(/not supported/);
  });

  it('validates hit arguments and ids', () => {
    const g = new SupportGraph([ground]);
    expect(() => g.hit('nope', 1)).toThrow(/unknown/);
    expect(() => g.hit('g', -1)).toThrow(/amount/);
    expect(() => g.hit('g', NaN)).toThrow(/amount/);
    expect(() => g.isDown('nope')).toThrow(/unknown/);
    expect(() => g.health('nope')).toThrow(/unknown/);
  });
});
