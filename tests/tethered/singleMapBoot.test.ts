import { beforeEach, describe, expect, it } from 'vitest';
import { getBuiltMaps, Match, resetMapBuildsForTest, resolveBootTarget } from '../../examples/tethered/src/sim/match.ts';

describe('TETHER single-map boot', () => {
  beforeEach(() => {
    resetMapBuildsForTest();
  });

  it('resolves every address entry point directly to the played map', () => {
    expect(resolveBootTarget(new URLSearchParams('drill=course'), 'deepcut')).toEqual({ mode: 'course', map: 'range' });
    expect(resolveBootTarget(new URLSearchParams('map=yard&drill=course'), 'deepcut')).toEqual({ mode: 'course', map: 'range' });
    expect(resolveBootTarget(new URLSearchParams('map=nightfall'), 'yard')).toEqual({ mode: 'menu', map: 'nightfall' });
    expect(resolveBootTarget(new URLSearchParams('watch=1&map=rift'), 'yard')).toEqual({ mode: 'watch', map: 'rift' });
    expect(resolveBootTarget(new URLSearchParams('autoplay=1'), 'smelter')).toEqual({ mode: 'watch', map: 'smelter' });
    expect(resolveBootTarget(new URLSearchParams(''), 'basin')).toEqual({ mode: 'menu', map: 'basin' });
    expect(resolveBootTarget(new URLSearchParams('map=unknown'), 'railhead')).toEqual({ mode: 'menu', map: 'railhead' });
    expect(resolveBootTarget(new URLSearchParams(''), null)).toEqual({ mode: 'menu', map: 'terminal' });
  });

  it('builds only the requested map and reuses cached maps across matches', () => {
    new Match({ difficulty: 'normal', humanTeam: 0, map: 'range', seed: 1 });
    expect(getBuiltMaps()).toEqual(['range']);
    new Match({ difficulty: 'normal', humanTeam: 0, map: 'range', seed: 2 });
    expect(getBuiltMaps()).toEqual(['range']);
    new Match({ difficulty: 'normal', humanTeam: -1, map: 'yard', seed: 3 });
    expect(getBuiltMaps()).toEqual(['range', 'yard']);
  });
});
