import { describe, expect, it } from 'vitest';
import { TownNews } from '../examples/curbside-city/citizensAndGangs';
import { SHOP_ITEMS, computeCompletionPct } from '../examples/curbside-city/economy';
import { evaluateShopItemState } from '../examples/curbside-city/ui/progressScreens';

describe('Phase 5: TownNews, ShopSheet & StatsSheet 1:1 logic', () => {
  it('TownNews records events with area name, deduplicates within 180s, and expires after 1200s shelf-life', () => {
    const news = new TownNews((x) => (x > 0 ? 'Neon Mile' : 'Docks'));
    news.note('stunt', 10, 0);
    news.step(30);
    news.note('stunt', 12, 0); // duplicate kind in same area within 180s refreshes timestamp instead of adding
    expect(news.items).toHaveLength(1);
    expect(news.items[0].at).toBe(30);

    news.note('blast', -20, 0);
    expect(news.items).toHaveLength(2);
    expect(news.tell(() => 0)).toBeTruthy();

    // Advance past 1200s shelf-life
    news.step(1250);
    expect(news.tell(() => 0)).toBeNull();
  });

  it('evaluateShopItemState() handles ok / owned / broke / locked (including s5-ribbon gating)', () => {
    const toughSkin = SHOP_ITEMS.find((s) => s.id === 'armour')!;
    expect(toughSkin).toBeTruthy();

    // Broke when cash < price
    expect(
      evaluateShopItemState(
        { id: toughSkin.id, price: toughSkin.price, unlockMission: toughSkin.after, upgrade: toughSkin.kind === 'upgrade' },
        { cash: toughSkin.price - 1, ownedUpgrades: new Set(), passedMissions: new Set() },
      ),
    ).toBe('broke');

    // Ok when cash >= price
    expect(
      evaluateShopItemState(
        { id: toughSkin.id, price: toughSkin.price, unlockMission: toughSkin.after, upgrade: toughSkin.kind === 'upgrade' },
        { cash: toughSkin.price, ownedUpgrades: new Set(), passedMissions: new Set() },
      ),
    ).toBe('ok');

    // Owned once purchased
    expect(
      evaluateShopItemState(
        { id: toughSkin.id, price: toughSkin.price, unlockMission: toughSkin.after, upgrade: toughSkin.kind === 'upgrade' },
        { cash: 99999, ownedUpgrades: new Set([toughSkin.id]), passedMissions: new Set() },
      ),
    ).toBe('owned');

    // Story-gated item (s5-ribbon) is locked until mission passed
    expect(
      evaluateShopItemState(
        { id: 'rocket-ammo', price: 1200, unlockMission: 's5-ribbon', upgrade: false },
        { cash: 50000, ownedUpgrades: new Set(), passedMissions: new Set() },
      ),
    ).toBe('locked');

    expect(
      evaluateShopItemState(
        { id: 'rocket-ammo', price: 1200, unlockMission: 's5-ribbon', upgrade: false },
        { cash: 50000, ownedUpgrades: new Set(), passedMissions: new Set(['s5-ribbon']) },
      ),
    ).toBe('ok');
  });

  it('computeCompletionPct() reaches 0% empty and 100% when all weighted categories complete', () => {
    expect(
      computeCompletionPct({
        jobsPassed: 0,
        totalJobs: 25,
        frenziesPassed: 0,
        totalFrenzies: 8,
        packagesFound: 0,
        totalPackages: 40,
        racesWon: 0,
        totalRaces: 6,
        exportsDone: 0,
        taxiFares: 0,
        chaosMedal: false,
      }),
    ).toBe(0);

    expect(
      computeCompletionPct({
        jobsPassed: 25,
        totalJobs: 25,
        frenziesPassed: 8,
        totalFrenzies: 8,
        packagesFound: 40,
        totalPackages: 40,
        racesWon: 6,
        totalRaces: 6,
        exportsDone: 8,
        taxiFares: 10,
        chaosMedal: true,
      }),
    ).toBe(100);
  });
});
