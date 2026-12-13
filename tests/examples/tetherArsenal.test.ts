import { describe, expect, it } from 'vitest';
import { ARSENAL, ROLES } from '../../examples/tether-arena/arsenal';

describe('Tethered arena data: 8-weapon arsenal & 4 tactical roles', () => {
  it('defines all 8 Tethered weapons and 4 tactical roles cleanly', () => {
    expect(ARSENAL.map((w) => w.id)).toEqual([
      'carbine', 'scatter', 'hydra', 'pistol', 'blade', 'smg', 'rail', 'mortar',
    ]);
    expect(ROLES.map((r) => r.id)).toEqual(['assault', 'engineer', 'infiltrator', 'support']);
  });

  it('numbers weapon slots 0..7 and points every role at a valid primary slot', () => {
    expect(ARSENAL.map((w) => w.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const r of ROLES) expect(ARSENAL[r.primarySlot]).toBeDefined();
  });
});
