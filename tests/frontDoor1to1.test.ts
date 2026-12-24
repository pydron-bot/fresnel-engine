import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import fixture from './fixtures/curbsideFrontDoor1to1.json';
import { ConfirmArm } from '../src/index';
import { curbsideTitleOffer } from '../examples/curbside-ui/curbsideSettings';
import {
  formatBestScore,
  shouldOfferInstallTip,
  computeTitleWideIndex,
} from '../examples/curbside-city/ui/titleScreen';
import { ATLAS_PLACES, atlasPlace, roadRoute } from '../examples/curbside-city/ui/atlas';
import { CURBSIDE_MAPS } from '../examples/curbside-city/livingCity';
import { PAUSE_CONFIRM_MS } from '../examples/curbside-city/ui/pauseOverlay';
import { COUNTDOWN_STEP_MS } from '../examples/curbside-city/ui/countdown';
import { shouldShowRotateOverlay } from '../examples/curbside-city/ui/rotateOverlay';
import {
  touchHowToRows,
  HOW_TO_CONTROLS,
  HOW_TO_TIPS,
} from '../examples/curbside-city/ui/howToPlay';
import { RADAR_LEGEND, RADAR_LEGEND_LINE } from '../examples/curbside-city/ui/types';
import { parseChangelogHeadings } from '../examples/curbside-city/ui/versionHistory';
import { CHARACTER_LABELS, CHARACTER_FIGURES } from '../examples/curbside-city/ui/characterPicker';

describe('Curbside front-door UI 1:1 parity', () => {
  // The title's list of other maps became the world map (ui/atlas.ts, ui/worldMapScreen.ts).
  it('the world map keeps every place the original had, by its own name, and each stays reachable from the others', () => {
    for (const w of fixture.worlds) {
      const place = atlasPlace(w.id)!;
      expect(place.name.toUpperCase()).toBe(w.name);
      expect(!!place.sandbox).toBe(w.hidden);
    }
    // Every map the build has is on it, once, and none is left off.
    const ids = ATLAS_PLACES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of Object.keys(CURBSIDE_MAPS)) expect(ids).toContain(id);
    // Where the original let you go from the title, a road goes too.
    for (const [here, offers] of Object.entries(fixture.titleWorldsByHere)) {
      for (const w of offers) if (!atlasPlace(here)!.sandbox && !atlasPlace(w.id)!.sandbox) expect(roadRoute(here, w.id), `${here} to ${w.id}`).not.toBeNull();
    }
  });

  it('matches original titleOffer() gating rules across save and testTools states', () => {
    for (const row of fixture.titleOfferMatrix) {
      expect(curbsideTitleOffer(row.save, row.testTools), row.label).toEqual(row.offer);
    }
  });

  it('pairs mode buttons 2-to-a-row with odd last visible entry taking full width', () => {
    expect(computeTitleWideIndex([])).toBe(-1);
    expect(computeTitleWideIndex([true])).toBe(0);
    expect(computeTitleWideIndex([true, true])).toBe(-1);
    expect(computeTitleWideIndex([true, true, true])).toBe(2);
    // Hidden entry leaves no gap: [visible, hidden, visible] -> 2 visible -> no wide item
    expect(computeTitleWideIndex([true, false, true])).toBe(-1);
    // [visible, visible, visible, hidden] -> 3 visible -> index 2 is wide
    expect(computeTitleWideIndex([true, true, true, false])).toBe(2);
  });

  it('offers the iOS Play full screen tip only on non-standalone iOS Safari before dismissal', () => {
    const iphoneUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
    const ipadDesktopUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
    const macUa = ipadDesktopUa;
    const desktopChrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36';

    expect(shouldOfferInstallTip({ userAgent: iphoneUa, maxTouchPoints: 5, standalone: false, dismissed: false })).toBe(true);
    expect(shouldOfferInstallTip({ userAgent: ipadDesktopUa, maxTouchPoints: 5, standalone: false, dismissed: false })).toBe(true);
    expect(shouldOfferInstallTip({ userAgent: iphoneUa, maxTouchPoints: 5, standalone: true, dismissed: false })).toBe(false);
    expect(shouldOfferInstallTip({ userAgent: iphoneUa, maxTouchPoints: 5, standalone: false, dismissed: true })).toBe(false);
    expect(shouldOfferInstallTip({ userAgent: macUa, maxTouchPoints: 0, standalone: false, dismissed: false })).toBe(false);
    expect(shouldOfferInstallTip({ userAgent: desktopChrome, maxTouchPoints: 0, standalone: false, dismissed: false })).toBe(false);
  });

  it('formats best score identically to original fmt()', () => {
    expect(formatBestScore(0)).toBe('0');
    expect(formatBestScore(-50)).toBe('0');
    expect(formatBestScore(14850.9)).toBe('14,850');
  });

  it('matches original two-tap pause confirmation timing (3000 ms) and arm/expire semantics', () => {
    expect(PAUSE_CONFIRM_MS).toBe(fixture.pauseConfirmMs);
    const arm = new ConfirmArm(PAUSE_CONFIRM_MS);
    expect(arm.press('restart', 1000)).toBe(false);
    expect(arm.isArmed('restart', 3999)).toBe(true);
    // Different button disarms the first
    expect(arm.press('quit', 2000)).toBe(false);
    expect(arm.armed).toBe('quit');
    // Second press within 3000 ms confirms
    expect(arm.press('quit', 4999)).toBe(true);
    expect(arm.armed).toBeNull();
    // Expired press re-arms instead of confirming
    expect(arm.press('restart', 10000)).toBe(false);
    expect(arm.press('restart', 13001)).toBe(false);
    expect(arm.armed).toBe('restart');
  });

  it('matches original 3-2-1 countdown step timing (650 ms)', () => {
    expect(COUNTDOWN_STEP_MS).toBe(fixture.countdownStepMs);
  });

  it('shows RotateOverlay only on coarse-pointer portrait devices', () => {
    expect(shouldShowRotateOverlay(true, true)).toBe(true);
    expect(shouldShowRotateOverlay(true, false)).toBe(false);
    expect(shouldShowRotateOverlay(false, true)).toBe(false);
    expect(shouldShowRotateOverlay(false, false)).toBe(false);
  });

  it('matches original HowToPlay device rows, tips and radar legend 1:1', () => {
    expect(RADAR_LEGEND).toEqual(fixture.radarLegend);
    expect(RADAR_LEGEND_LINE).toBe(fixture.radarLegendLine);
    expect(HOW_TO_TIPS.map(([title]) => title)).toEqual(fixture.howToTipTitles);
    expect(HOW_TO_TIPS[HOW_TO_TIPS.length - 1][1]).toBe(fixture.radarLegendLine);

    const pointRight = touchHowToRows({ leftHanded: false, steering: 'directional' });
    const classicLeft = touchHowToRows({ leftHanded: true, steering: 'classic' });
    expect(pointRight[0][1]).toContain('Left thumb');
    expect(pointRight[1][0]).toBe('Drive');
    expect(classicLeft[0][1]).toContain('Right thumb');
    expect(classicLeft[1]).toEqual(['Steer', 'Stick left / right; GAS to go']);
    expect(HOW_TO_CONTROLS.keyboard.rows.length).toBe(13);
    expect(HOW_TO_CONTROLS.gamepad.rows.length).toBe(10);
  });

  it('provides male and female character figures and labels', () => {
    expect(CHARACTER_LABELS).toEqual({ male: 'Male', female: 'Female' });
    expect(CHARACTER_FIGURES.male).toContain('<svg');
    expect(CHARACTER_FIGURES.female).toContain('<svg');
  });

  it('parses CHANGELOG.md headings into newest-first ReleaseEntry items', () => {
    const md = readFileSync(resolve(__dirname, '../CHANGELOG.md'), 'utf8');
    const releases = parseChangelogHeadings(md);
    expect(releases.length).toBeGreaterThan(5);
    const { version } = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));
    expect(releases[0].version).toBe(version);
    expect(releases[0].version).toMatch(/^\d+\.\d+\.\d+(?:-rc\.\d+(?:\.\d+)?)?$/);
    expect(parseChangelogHeadings('## 9.0.0-rc.1.2\n### Patch\n## 9.0.0-rc.1\n### Candidate\n## 8.23.0\n### Stable').map(r => r.version))
      .toEqual(['9.0.0-rc.1.2', '9.0.0-rc.1', '8.23.0']);
    expect(releases.some((r) => r.version === '6.10.0')).toBe(true);
    // Unreleased heading must be skipped
    expect(releases.some((r) => /unreleased/i.test(r.version))).toBe(false);
  });
});
