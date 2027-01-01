import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTetherFeel } from '../examples/tethered/src/client/gameFeel';
import { parseStormFeel } from '../external/storm-rescue/src/feel';

describe('Job 348 game feel switches (off by default, local-only in TETHER)', () => {
  it('Storm Rescue flags default strictly off and accept master + individual switches', () => {
    const off = parseStormFeel(new URLSearchParams(''));
    expect(off.any).toBe(false);
    expect(off.kept || off.hitPause || off.telegraph || off.lost || off.lessons || off.readable || off.gauges).toBe(false);

    const all = parseStormFeel(new URLSearchParams('feel=1'));
    expect(all.any).toBe(true);
    expect(all.kept && all.hitPause && all.telegraph && all.lost && all.lessons && all.readable && all.gauges).toBe(true);

    const one = parseStormFeel(new URLSearchParams('feelGauges=1'));
    expect(one.any).toBe(true);
    expect(one.gauges).toBe(true);
    expect(one.hitPause || one.kept || one.telegraph || one.lost || one.lessons || one.readable).toBe(false);

    const list = parseStormFeel(new URLSearchParams('feel=hitpause,telegraph'));
    expect(list.hitPause && list.telegraph).toBe(true);
    expect(list.kept || list.gauges).toBe(false);
  });

  it('TETHER flags default strictly off and never touch simulation or networking', () => {
    const off = parseTetherFeel(new URLSearchParams(''));
    expect(off.any).toBe(false);

    const all = parseTetherFeel(new URLSearchParams('feel=1'));
    expect(all.any).toBe(true);
    expect(all.hitPause && all.readable && all.gauges).toBe(true);

    const one = parseTetherFeel(new URLSearchParams('feelReadable=1'));
    expect(one.readable).toBe(true);
    expect(one.hitPause || one.gauges).toBe(false);

    const worldSrc = readFileSync(resolve('examples/tethered/src/sim/world.ts'), 'utf8');
    expect(worldSrc).not.toMatch(/gameFeel|tetherFeel|HitPause/);
  });
});
