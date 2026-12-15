import { describe, it, expect } from 'vitest';
import fixture from './fixtures/curbsideUiKit1to1.json';
import {
  TapTracker,
  TAP_SLOP,
  TAP_EDGE,
  TAP_MAX_MS,
  FLING_GAP_MS,
  CLICK_TRAIL_MS,
  CLICK_TRAIL_PX,
  selectNearestNavIndex,
  ConfirmArm,
  MenuStack,
  textSetter,
  hiddenSetter,
  type NavRect,
  type Panel,
  type SettingsStorageLike,
} from '../src/index';
import {
  DEFAULT_CURBSIDE_SETTINGS,
  sanitizeCurbsideSettings,
  createCurbsideSettingsStore,
  createHandlingSettingsStore,
  DEFAULT_HANDLING_SETTINGS,
  curbsideTitleOffer,
} from '../examples/curbside-ui/curbsideSettings';

function makeMemoryStorage(): SettingsStorageLike & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

describe('Engine UI Kit & Curbside Options/Nav — 1:1 parity', () => {
  it('matches TapTracker constants and multi-touch/slop/scroll/slow-hold scenarios 1:1', () => {
    expect(TAP_SLOP).toBe(fixture.constants.TAP_SLOP);
    expect(TAP_EDGE).toBe(fixture.constants.TAP_EDGE);
    expect(TAP_MAX_MS).toBe(fixture.constants.TAP_MAX_MS);
    expect(FLING_GAP_MS).toBe(fixture.constants.FLING_GAP_MS);
    expect(CLICK_TRAIL_MS).toBe(fixture.constants.CLICK_TRAIL_MS);
    expect(CLICK_TRAIL_PX).toBe(fixture.constants.CLICK_TRAIL_PX);

    const tr = new TapTracker<string, string>();
    const rect = { left: 100, top: 200, right: 200, bottom: 250 };

    tr.down('btnA', 1, 150, 225, 1000, rect);
    tr.move(1, 155, 228);
    expect({
      case: 'cleanTap',
      hit: tr.up(1, 155, 228, 1120),
      trail1: tr.trailingClick(156, 229, 1180),
      trail2: tr.trailingClick(156, 229, 1200),
    }).toEqual(fixture.tapEvents[0]);

    tr.down('btnA', 2, 150, 225, 2000, rect);
    tr.move(2, 170, 225);
    expect({ case: 'dragSlop', hit: tr.up(2, 170, 225, 2100) }).toEqual(fixture.tapEvents[1]);

    tr.down('btnA', 3, 150, 225, 3000, rect);
    tr.down('btnB', 4, 150, 225, 3050, rect);
    expect({
      case: 'multiFinger',
      hit3: tr.up(3, 150, 225, 3100),
      hit4: tr.up(4, 150, 225, 3150),
    }).toEqual(fixture.tapEvents[2]);

    tr.down('item1', 5, 150, 225, 4000, rect, 'list1', 10);
    tr.scrolled('list1', 4040);
    expect({ case: 'scrollCancel', hit: tr.up(5, 150, 225, 4100, 35) }).toEqual(fixture.tapEvents[3]);

    tr.down('btnHold', 6, 150, 225, 5000, rect);
    const slowHit = tr.up(6, 150, 225, 6600);
    expect({ case: 'slowHold', hit: slowHit, slow: tr.slow }).toEqual(fixture.tapEvents[4]);

    tr.down('btnEdge', 7, 150, 225, 7000, rect);
    expect({ case: 'edgeInside', hit: tr.up(7, 206, 225, 7080) }).toEqual(fixture.tapEvents[5]);

    tr.down('btnEdge', 8, 198, 225, 8000, rect);
    expect({ case: 'edgeOutside', hit: tr.up(8, 210, 225, 8080) }).toEqual(fixture.tapEvents[6]);
  });

  it('matches Curbside sanitizeSettings & SettingsStore persistence (including non-persisted godMode) 1:1', () => {
    expect(DEFAULT_CURBSIDE_SETTINGS).toEqual(fixture.defaults);
    for (const c of fixture.sanitizeCases) {
      expect(sanitizeCurbsideSettings(c.input)).toEqual(c.output);
    }

    const storage = makeMemoryStorage();
    const store = createCurbsideSettingsStore(storage);
    store.update({ masterVolume: 0.42, quality: 'high', godMode: true });
    expect(store.current.godMode).toBe(true);
    expect(store.current.masterVolume).toBe(0.42);
    // Re-loading from storage must keep masterVolume/quality but NEVER restore godMode
    const reloaded = createCurbsideSettingsStore(storage);
    expect(reloaded.current.masterVolume).toBe(0.42);
    expect(reloaded.current.quality).toBe('high');
    expect(reloaded.current.godMode).toBe(false);
  });

  it('navigates 2-column grids spatially with vertical wrap-around via selectNearestNavIndex', () => {
    const rects: NavRect[] = [
      { left: 0, top: 0, width: 120, height: 40 },    // 0: col 0, row 0
      { left: 0, top: 60, width: 120, height: 40 },   // 1: col 0, row 1
      { left: 0, top: 120, width: 120, height: 40 },  // 2: col 0, row 2
      { left: 200, top: 0, width: 120, height: 40 },  // 3: col 1, row 0
      { left: 200, top: 60, width: 120, height: 40 }, // 4: col 1, row 1
    ];
    expect(selectNearestNavIndex(0, rects, 'down')).toBe(1);
    expect(selectNearestNavIndex(1, rects, 'down')).toBe(2);
    expect(selectNearestNavIndex(2, rects, 'down')).toBe(0); // vertical wrap
    expect(selectNearestNavIndex(0, rects, 'up')).toBe(2);   // vertical wrap upward
    expect(selectNearestNavIndex(0, rects, 'right')).toBe(3);
    expect(selectNearestNavIndex(4, rects, 'left')).toBe(1);
    expect(selectNearestNavIndex(3, rects, 'right')).toBe(-1); // horizontal does not wrap
  });

  it('supports MenuStack push/pop/back, ConfirmArm 2-tap window, titleOffer gating, and HandlingSettings', () => {
    const stack = new MenuStack();
    const log: string[] = [];
    const makePanel = (name: string): Panel => ({
      nav: { handle: (c: string) => log.push(`${name}:${c}`) } as unknown as Panel['nav'],
      back: () => {
        log.push(`${name}:back`);
        stack.pop();
      },
      hide: () => log.push(`${name}:hide`),
    });
    const title = makePanel('title');
    const options = makePanel('options');
    stack.push(title);
    stack.push(options);
    expect(stack.depth).toBe(2);
    stack.handle('down');
    stack.handle('back');
    expect(stack.top).toBe(title);
    expect(log).toEqual(['options:down', 'options:back']);

    const arm = new ConfirmArm(3000);
    expect(arm.press('quit', 1000)).toBe(false);
    expect(arm.press('quit', 4500)).toBe(false); // expired -> re-arms
    expect(arm.press('quit', 5200)).toBe(true);  // confirmed within 3000 ms

    // Curbside title gating
    expect(curbsideTitleOffer({ opening: false, missions: [], unlocks: [] }, false)).toEqual({
      extras: false,
      observe: false,
      sideModes: false,
    });
    expect(curbsideTitleOffer({ opening: true, missions: [], unlocks: [] }, false)).toEqual({
      extras: true,
      observe: true,
      sideModes: false,
    });
    expect(curbsideTitleOffer({ opening: true, missions: ['s2-noise'], unlocks: [] }, false)).toEqual({
      extras: true,
      observe: true,
      sideModes: true,
    });

    // HandlingSettings store clamps & resets cleanly
    const storage = makeMemoryStorage();
    const hStore = createHandlingSettingsStore(storage);
    hStore.update({ steerGain: 9.9, brakeBias: -2 });
    expect(hStore.current.steerGain).toBe(1.5);
    expect(hStore.current.brakeBias).toBe(0.25);
    hStore.reset();
    expect(hStore.current).toEqual(DEFAULT_HANDLING_SETTINGS);

    // Change-only domWrite helpers
    let writes = 0;
    const fakeEl = {
      _t: '' as string | null,
      get textContent() { return this._t; },
      set textContent(v: string | null) { writes++; this._t = v; },
      hidden: false,
    };
    const setText = textSetter(fakeEl);
    setText('100');
    setText('100');
    setText('101');
    expect(writes).toBe(2);
    const setHidden = hiddenSetter(fakeEl);
    setHidden(true);
    expect(fakeEl.hidden).toBe(true);
  });
});
