/**
 * Story & Modes: everything there is to do here, on one sheet over the paused game. Jobs and side work, the shop, the
 * export list, every vehicle, progress, my own maps, and the fine handling and backup settings.
 */
import './ui/hub.css';
import { MenuNav } from '../../src/ui/menuNav';
import { onTap } from '../../src/ui/tap';
import { addRoadPanel, addProfilePanel } from './workshop/panel';
import {
  ALL_PERKS,
  SHOP_ITEMS,
  STAMPS,
  computeCompletionPct,
  levelFor,
  type ExportOrder,
  type PerkId,
  type ShopItem,
  type VehicleArchetype,
} from './economy';
import { ALL_VEHICLE_ARCHETYPES, VEHICLE_ARCHETYPE_SPECS } from './vehicles';
import { CURBSIDE_MAPS, type CurbsideMapId } from './livingCity';
import type { HudMode } from './ui/attention';
import { properName, sentence } from './ui/words';
import type { MapFrenzyDef, MapJobDef } from './missions';
import { HANDLING_DEFAULTS, HANDLING_SLIDERS, sanitizeHandling, type HandlingSettings } from './handlingSettings';

export interface CurbsideSettings {
  driving?: import('./driving').DriveMode;
  horizontalStick?: boolean;
  sound: boolean;
  reduceMotion?: boolean;
  batterySaver?: boolean;
  musicVol: number;
  sfxVol: number;
  /** The score, the car radio and people's voices on their own, 0 to 1; 0.8 is as mixed. */
  scoreVol?: number;
  radioVol?: number;
  voiceVol?: number;
  /** The station the player last tuned to, or `off`; unset, the radio starts on the local one. */
  station?: string;
  /** Music behind the pause sheet. */
  pauseMusic?: boolean;
  /** Sirens change pitch as they pass, houses muffle, the sea comes from its side; off, only louder, quieter, left and right. */
  sound3d?: boolean;
  dayCycle: boolean;
  crtFilter: boolean;
  /** Optional HDR headroom ("Brighter lights (HDR)"), shown only when the display supports it; default `'off'`. */
  hdr?: 'off' | 'soft' | 'full';
  cameraStyle: 'chase' | 'overhead';
  /** Touch steering (Original Curbside settings.steering): the stick points where to go, or steers left/right. */
  touchSteering: 'point' | 'classic';
  /** Mirror the touch controls and the HUD for left-handed play. */
  leftHanded: boolean;
  /** v6.6.1: first-person look speed (mouse, touch and right stick), 1 = default; and up/down flipped. */
  lookSensitivity?: number;
  invertY?: boolean;
  /** 6.6.2: Settings → Handling (`handlingSettings.ts`; missing values are the defaults). */
  handling?: Partial<HandlingSettings>;
  /** How big the words are, on every screen. */
  textSize?: 'normal' | 'large' | 'larger';
  /** What people say, written on screen. */
  subtitles?: 'on' | 'large' | 'off';
  /** Marker and warning colours that don't need red told from green. */
  safeColours?: boolean;
  /** When the driving display shows: as it matters, always, or only warnings. */
  hud?: HudMode;
}

export type ParityTab = 'modes' | 'maps' | 'shop' | 'exports' | 'garage' | 'progress' | 'settings';

export interface ParityUiContext {
  currentMapId: CurbsideMapId;
  currentMap: unknown;
  customDrive: boolean;
  onRestoreSave(text: string): void;
  getCash: () => number;
  getTotalCred: () => number;
  getPerks: () => Record<PerkId, number>;
  getOwnedUpgrades: () => Set<string>;
  getPassedJobs: () => Set<string>;
  getPassedFrenzies: () => Set<string>;
  getFoundPackages: () => number;
  getTotalPackages: () => number;
  getRacesWon: () => number;
  getTotalRaces: () => number;
  getExportsDone: () => Set<string>;
  getExportList: () => readonly ExportOrder[];
  getTaxiCompleted: () => number;
  getChaosMedal: () => boolean;
  getStampsEarned: () => Set<string>;
  getAllJobs: () => readonly MapJobDef[];
  getAllFrenzies: () => readonly MapFrenzyDef[];
  getSettings: () => CurbsideSettings;
  getObserveMode: () => boolean;
  onPauseChange: (paused: boolean) => void;
  onStartJob: (job: MapJobDef) => void;
  onStartFrenzy: (fz: MapFrenzyDef) => void;
  onStartChaosRun: () => void;
  /** The City's blackout job (`lightsOut.ts`); null where there is none. */
  getLightsOut: () => { done: boolean; reward: number } | null;
  onStartLightsOut: () => void;
  onStartTaxi: () => void;
  onStartService: (role: 'fire' | 'tow' | 'icecream' | 'garbage') => void;
  onToggleObserve: () => void;
  onImportCustomMap: (jsonText: string) => void;
  onBuyItem: (item: ShopItem) => string;
  onSelectVehicle: (arch: VehicleArchetype) => void;
  onUpdateSettings: (patch: Partial<CurbsideSettings>) => void;
  getGangRespectSummary?: () => string;
  onExportSaveJson: () => string;
}

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

const GOAL_WORDS: Record<Exclude<MapFrenzyDef['goal'], 'combo'>, string> = {
  knockdown: 'people knocked down',
  nearMiss: 'near misses',
  carjack: 'cars taken',
  drift: 'seconds sideways',
  wreck: 'cars wrecked',
  hitAndRun: 'hit and runs',
  smash: 'things smashed',
};

/** What a frenzy asks for: "10 cars wrecked". */
export const frenzyGoal = (goal: MapFrenzyDef['goal'], target: number): string => (goal === 'combo' ? `a ×${target} chain` : `${target} ${GOAL_WORDS[goal]}`);

/** How far along a frenzy is: "3 of 10 cars wrecked". */
export const frenzyProgress = (goal: MapFrenzyDef['goal'], done: number, target: number): string =>
  goal === 'combo' ? `Chain ×${done}, ×${target} wins it` : `${done} of ${target} ${GOAL_WORDS[goal]}`;

interface HubRow {
  title: string;
  text?: string;
  /** Already passed, bought or delivered. */
  done?: boolean;
  dim?: boolean;
  bar?: number;
  action?: { label: string; run: () => void; disabled?: boolean };
}

const TABS: ReadonlyArray<readonly [ParityTab, string]> = [
  ['modes', 'Jobs'],
  ['shop', 'Shop'],
  ['exports', 'Exports'],
  ['garage', 'Vehicles'],
  ['progress', 'Progress'],
  ['maps', 'My maps'],
  ['settings', 'Handling & backup'],
];

export class ParityModalController {
  private readonly modal = document.getElementById('parity-modal')!;
  private readonly boxEl = this.modal.querySelector<HTMLElement>('.pm-box')!;
  private readonly tabsEl = document.getElementById('pm-tabs')!;
  private readonly bodyEl = document.getElementById('pm-body')!;
  private readonly cashEl = document.getElementById('pm-cash')!;
  private activeTab: ParityTab = 'modes';
  isOpen = false;

  constructor(private readonly ctx: ParityUiContext) {
    onTap(document.getElementById('pm-resume')!, () => this.close());
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close();
    });
    for (const [id, label] of TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pm-tab tab';
      b.dataset.tab = id;
      b.textContent = label;
      onTap(b, () => {
        MenuNav.feedback?.('activate');
        this.activeTab = id;
        this.render();
        this.boxEl.scrollTop = 0;
      });
      this.tabsEl.append(b);
    }
  }

  open(tab: ParityTab = 'modes'): void {
    this.activeTab = tab;
    this.isOpen = true;
    this.modal.classList.add('open');
    this.ctx.onPauseChange(true);
    this.render();
    this.boxEl.scrollTop = 0;
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.modal.classList.remove('open');
    this.ctx.onPauseChange(false);
  }

  toggle(tab: ParityTab = 'modes'): void {
    if (this.isOpen) this.close();
    else this.open(tab);
  }

  render(): void {
    this.cashEl.textContent = money(this.ctx.getCash());
    for (const b of this.tabsEl.querySelectorAll<HTMLElement>('.pm-tab')) {
      const on = b.dataset.tab === this.activeTab;
      b.classList.toggle('on', on);
      if (on) b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    // Bought something: the keys and the pad stay where they were on the list.
    const controls = (): HTMLButtonElement[] => [...this.bodyEl.querySelectorAll('button')];
    const at = controls().indexOf(document.activeElement as HTMLButtonElement);
    this.bodyEl.replaceChildren();
    this.renderTab();
    if (at < 0) return;
    const now = controls();
    (now.slice(at).find((b) => !b.disabled) ?? now.slice(0, at).reverse().find((b) => !b.disabled))?.focus();
  }

  private renderTab(): void {
    switch (this.activeTab) {
      case 'modes': return this.renderModes();
      case 'maps': return this.renderMaps();
      case 'shop': return this.renderShop();
      case 'exports': return this.renderExports();
      case 'garage': return this.renderGarage();
      case 'progress': return this.renderProgress();
      case 'settings': return this.renderSettings();
    }
  }

  private heading(title: string, side = ''): void {
    const h = document.createElement('h3');
    h.textContent = title;
    if (side) {
      const small = document.createElement('small');
      small.textContent = side;
      h.append(small);
    }
    this.bodyEl.append(h);
  }

  private note(text: string): void {
    const p = document.createElement('p');
    p.className = 'pm-note';
    p.textContent = text;
    this.bodyEl.append(p);
  }

  private grid(rows: readonly HubRow[]): HTMLElement {
    const grid = document.createElement('div');
    grid.className = 'pm-grid';
    grid.append(...rows.map((r) => this.row(r)));
    this.bodyEl.append(grid);
    return grid;
  }

  private row(r: HubRow): HTMLElement {
    const card = document.createElement('div');
    card.className = 'pm-card';
    card.classList.toggle('done', r.done === true);
    card.classList.toggle('dim', r.dim === true);
    const words = document.createElement('div');
    const title = document.createElement('b');
    title.textContent = r.title;
    words.append(title);
    if (r.text) {
      const p = document.createElement('p');
      p.textContent = r.text;
      words.append(p);
    }
    if (r.bar !== undefined) {
      const bar = document.createElement('div');
      bar.className = 'pm-bar';
      const fill = document.createElement('i');
      fill.style.transform = `scaleX(${Math.max(0, Math.min(1, r.bar)).toFixed(3)})`;
      bar.append(fill);
      words.append(bar);
    }
    card.append(words);
    if (r.action) {
      const { label, run, disabled } = r.action;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pm-btn sec';
      b.disabled = disabled === true;
      b.textContent = label;
      onTap(b, () => {
        MenuNav.feedback?.('activate');
        run();
      });
      card.append(b);
    }
    return card;
  }

  private renderModes(): void {
    const go = (run: () => void) => () => {
      this.close();
      run();
    };
    const passed = this.ctx.getPassedJobs();
    const jobs = this.ctx.getAllJobs();
    if (jobs.length > 0) {
      this.heading('Story', `${passed.size} of ${jobs.length} done`);
      this.grid(
        jobs.map((j) => {
          const done = passed.has(j.id);
          return {
            title: sentence(j.title),
            text: `${j.arc === 'night' ? 'Night shift' : 'Story'} · ${j.steps.length} ${j.steps.length === 1 ? 'step' : 'steps'} · ${money(done ? j.reward / 2 : j.reward)}`,
            done,
            action: { label: done ? 'Play again' : 'Start', run: go(() => this.ctx.onStartJob(j)) },
          };
        }),
      );
    }

    this.heading('Side work');
    const fares = this.ctx.getTaxiCompleted();
    const dark = this.ctx.getLightsOut();
    this.grid([
      ...(dark ? [{ title: 'Lights Out', text: `The whole city goes dark. Stop the van, bring the power back · ${money(dark.done ? dark.reward / 2 : dark.reward)}`, done: dark.done, action: { label: dark.done ? 'Play again' : 'Start', run: go(() => this.ctx.onStartLightsOut()) } }] : []),
      { title: 'Chaos Run', text: 'Two minutes, all points. 15,000 for bronze, 80,000 for gold.', action: { label: 'Start', run: go(() => this.ctx.onStartChaosRun()) } },
      { title: 'Taxi', text: fares ? `${fares} fares so far. Five in a row pay $500 more.` : 'Drop fares off fast. Five in a row pay $500 more.', action: { label: 'Go on duty', run: go(() => this.ctx.onStartTaxi()) } },
      { title: 'Fire engine', text: 'Drive to the call and put the blaze out.', action: { label: 'Go on duty', run: go(() => this.ctx.onStartService('fire')) } },
      { title: 'Tow truck', text: 'Haul wrecks back to the yard for Vex.', action: { label: 'Go on duty', run: go(() => this.ctx.onStartService('tow')) } },
      { title: 'Ice cream van', text: 'Play the chimes the mayor banned.', action: { label: 'Go on duty', run: go(() => this.ctx.onStartService('icecream')) } },
      { title: 'Observe', text: 'A free camera over the living town.', action: { label: this.ctx.getObserveMode() ? 'Stop' : 'Watch', run: go(() => this.ctx.onToggleObserve()) } },
    ]);

    const beaten = this.ctx.getPassedFrenzies();
    const frenzies = this.ctx.getAllFrenzies();
    if (frenzies.length > 0) {
      this.heading('Frenzies', `${beaten.size} of ${frenzies.length} beaten`);
      this.grid(
        frenzies.map((fz) => ({
          title: frenzyGoal(fz.goal, fz.target).replace(/^a /, 'A '),
          text: `In ${fz.seconds} seconds · ${fz.gift ? `${sentence(fz.gift.toUpperCase())} supplied` : 'any weapon'} · $1,000`,
          done: beaten.has(fz.id),
          action: { label: 'Start', run: go(() => this.ctx.onStartFrenzy(fz)) },
        })),
      );
    }
  }

  private renderMaps(): void {
    const box = document.createElement('div');
    box.className = 'pm-panel';
    addRoadPanel(box, this.ctx.currentMap, this.ctx.onImportCustomMap);
    this.bodyEl.append(box);
  }

  private renderShop(): void {
    const cash = this.ctx.getCash();
    const owned = this.ctx.getOwnedUpgrades();
    const passed = this.ctx.getPassedJobs();
    this.grid(
      SHOP_ITEMS.map((item) => {
        const has = item.kind === 'upgrade' && owned.has(item.id);
        const locked = item.after !== undefined && !passed.has(item.after);
        const after = locked ? this.ctx.getAllJobs().find((j) => j.id === item.after) : undefined;
        return {
          title: sentence(item.name),
          text: locked ? `In the shop after ${after ? `“${sentence(after.title)}”` : 'a later job'}` : item.blurb,
          done: has,
          dim: locked,
          action: {
            label: has ? 'Owned' : money(item.price),
            disabled: has || locked || cash < item.price,
            run: () => {
              this.ctx.onBuyItem(item);
              this.render();
            },
          },
        };
      }),
    );
  }

  private renderExports(): void {
    const done = this.ctx.getExportsDone();
    const list = this.ctx.getExportList();
    this.heading('Wanted at the docks', `${done.size} of ${list.length} delivered`);
    this.note('Bring each car to the export bay at least half in one piece: the better its state, the better the price. The whole list pays $5,000 more.');
    this.grid(list.map((o) => ({ title: sentence(o.label), text: `Up to ${money(o.basePrice)}`, done: done.has(o.id) })));
  }

  private renderGarage(): void {
    this.heading('Every vehicle in town', `${ALL_VEHICLE_ARCHETYPES.length}`);
    const fastest = Math.max(...ALL_VEHICLE_ARCHETYPES.map((a) => VEHICLE_ARCHETYPE_SPECS[a].maxSpeed));
    this.grid(
      ALL_VEHICLE_ARCHETYPES.map((arch) => {
        const sp = VEHICLE_ARCHETYPE_SPECS[arch];
        return {
          title: sentence(sp.label),
          text: `${Math.round(sp.maxSpeed * 3.6)} km/h · takes ${sp.maxHp} damage`,
          bar: sp.maxSpeed / fastest,
          action: {
            label: 'Drive',
            run: () => {
              this.close();
              this.ctx.onSelectVehicle(arch);
            },
          },
        };
      }),
    );
  }

  private renderProgress(): void {
    const c = this.ctx;
    const jobs = c.getAllJobs().length;
    const frenzies = c.getAllFrenzies().length;
    const pct = computeCompletionPct({
      jobsPassed: c.getPassedJobs().size,
      totalJobs: Math.max(1, jobs),
      frenziesPassed: c.getPassedFrenzies().size,
      totalFrenzies: Math.max(1, frenzies),
      packagesFound: c.getFoundPackages(),
      totalPackages: Math.max(1, c.getTotalPackages()),
      racesWon: c.getRacesWon(),
      totalRaces: Math.max(1, c.getTotalRaces()),
      exportsDone: c.getExportsDone().size,
      taxiFares: c.getTaxiCompleted(),
      chaosMedal: c.getChaosMedal(),
    });
    const of = (title: string, n: number, all: number): HubRow => ({ title, text: `${n} of ${all}`, bar: all ? n / all : 0, done: all > 0 && n >= all });
    this.heading(properName(CURBSIDE_MAPS[c.currentMapId].name), `${pct}% complete`);
    this.grid([
      of('Jobs', c.getPassedJobs().size, jobs),
      of('Frenzies', c.getPassedFrenzies().size, frenzies),
      of('Packages', c.getFoundPackages(), c.getTotalPackages()),
      of('Races', c.getRacesWon(), c.getTotalRaces()),
      of('Exports', c.getExportsDone().size, c.getExportList().length),
      { title: 'Taxi fares', text: `${c.getTaxiCompleted()} delivered` },
    ]);

    const lvl = levelFor(c.getTotalCred());
    const perks = c.getPerks();
    this.heading(`Cred level ${lvl.level}`, `${lvl.into} of ${lvl.need} to the next`);
    this.grid(
      ALL_PERKS.map((p) => {
        const rank = perks[p.id] ?? 0;
        return { title: sentence(p.name), text: `${rank} of 4 · ${sentence(p.says(Math.max(1, rank)))}`, bar: rank / 4, dim: rank === 0 };
      }),
    );

    const stamps = c.getStampsEarned();
    this.heading('Stamps', `${stamps.size} of ${STAMPS.length}`);
    this.grid(STAMPS.map((st) => ({ title: sentence(st.title), text: `${st.desc} · ${money(st.bonusCash)}`, done: stamps.has(st.id), dim: !stamps.has(st.id) })));

    const gangs = c.getGangRespectSummary?.();
    if (gangs) {
      this.heading('Gangs');
      this.note(gangs);
    }
  }

  /** What the settings sheet has no room for: the fine handling, and the campaign's backup. */
  private renderSettings(): void {
    this.heading('Handling');
    this.note('Sound, steering, camera and display are in Settings, on the pause menu.');
    const handling = sanitizeHandling(this.ctx.getSettings().handling);
    const grid = document.createElement('div');
    grid.className = 'pm-grid';
    for (const def of HANDLING_SLIDERS) {
      const label = document.createElement('label');
      label.className = 'pm-card pm-slider';
      const title = document.createElement('b');
      const value = document.createElement('span');
      const sub = document.createElement('p');
      const input = document.createElement('input');
      title.textContent = def.label;
      value.textContent = def.format(handling[def.key]);
      sub.textContent = def.sub;
      input.type = 'range';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step);
      input.value = String(handling[def.key]);
      input.oninput = () => {
        handling[def.key] = Number(input.value);
        this.ctx.onUpdateSettings({ handling: { ...handling } });
        value.textContent = def.format(handling[def.key]);
      };
      label.append(title, value, sub, input);
      grid.append(label);
    }
    grid.append(
      this.row({
        title: 'As it was',
        text: 'The default steering, grip and camera.',
        action: {
          label: 'Reset handling',
          run: () => {
            this.ctx.onUpdateSettings({ handling: { ...HANDLING_DEFAULTS } });
            this.render();
          },
        },
      }),
    );
    this.bodyEl.append(grid);

    const box = document.createElement('div');
    box.className = 'pm-panel';
    if (this.ctx.customDrive) box.textContent = 'Go back to a campaign map to back up or restore progress.';
    else addProfilePanel(box, this.ctx.onExportSaveJson, this.ctx.onRestoreSave);
    this.bodyEl.append(box);
  }
}
