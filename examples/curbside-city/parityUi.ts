/**
 * Curbside Pause, World Maps, Story/Jobs, Safehouse Shop, Hot-Car Exports, Garage (All 25 Vehicles),
 * Citizen Talk-To, Progress/100%, Settings & Custom Map JSON Import/Export (`examples/curbside-city/parityUi.ts`).
 */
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
import { CURBSIDE_MAPS, type CitizenProfile, type CurbsideMapId } from './livingCity';
import { CURBSIDE_TALK_CHOICES, moodOfAttitude } from './citizensAndGangs';
import type { MapFrenzyDef, MapJobDef } from './missions';
import { HANDLING_DEFAULTS, HANDLING_SLIDERS, sanitizeHandling, type HandlingSettings } from './handlingSettings';

export interface CurbsideSettings {
  musicVol: number;
  sfxVol: number;
  dayCycle: boolean;
  crtFilter: boolean;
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
}

export type ParityTab = 'modes' | 'maps' | 'shop' | 'exports' | 'garage' | 'progress' | 'settings' | 'talk';

export interface ParityUiContext {
  currentMapId: CurbsideMapId;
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
  onStartTaxi: () => void;
  onStartService: (role: 'fire' | 'tow' | 'icecream' | 'garbage') => void;
  onToggleObserve: () => void;
  onSwitchMap: (mapId: CurbsideMapId) => void;
  onImportCustomMap: (jsonText: string) => void;
  onBuyItem: (item: ShopItem) => string;
  onSelectVehicle: (arch: VehicleArchetype) => void;
  onUpdateSettings: (patch: Partial<CurbsideSettings>) => void;
  onTalkChoice: (citizen: CitizenProfile, choiceIdx: number) => { text: string; close?: boolean } | string;
  getGangRespectSummary?: () => string;
  onExportSaveJson: () => string;
}

export class ParityModalController {
  private readonly modal = document.getElementById('parity-modal')!;
  private readonly tabsEl = document.getElementById('pm-tabs')!;
  private readonly bodyEl = document.getElementById('pm-body')!;
  private readonly titleEl = document.getElementById('pm-title')!;
  private activeTab: ParityTab = 'modes';
  private activeCitizen: CitizenProfile | null = null;
  private talkFeedback = '';
  isOpen = false;

  constructor(private readonly ctx: ParityUiContext) {
    document.getElementById('pm-resume')?.addEventListener('click', () => this.close());
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close();
    });
  }

  open(tab: ParityTab = 'modes', citizen?: CitizenProfile): void {
    this.activeTab = tab;
    if (citizen) {
      this.activeCitizen = citizen;
      this.talkFeedback = '';
    }
    this.isOpen = true;
    this.modal.classList.add('open');
    this.ctx.onPauseChange(true);
    this.render();
  }

  close(): void {
    this.isOpen = false;
    this.modal.classList.remove('open');
    this.ctx.onPauseChange(false);
  }

  toggle(tab: ParityTab = 'modes'): void {
    if (this.isOpen) this.close();
    else this.open(tab);
  }

  render(): void {
    const tabs: [ParityTab, string][] = [
      ['modes', '🎬 Jobs & Modes'],
      ['maps', '🗺 Worlds (4)'],
      ['shop', '🛒 Safehouse Shop'],
      ['exports', '🚢 Hot-Car Exports'],
      ['garage', '🚗 All 25 Vehicles'],
      ['progress', '📊 100% & Stamps'],
      ['settings', '⚙ Settings & Save'],
    ];
    if (this.activeCitizen) tabs.push(['talk', `💬 ${this.activeCitizen.name}`]);

    this.titleEl.textContent = `CURBSIDE · ${CURBSIDE_MAPS[this.ctx.currentMapId].name} · CASH $${this.ctx.getCash().toLocaleString()}`;
    this.tabsEl.innerHTML = '';
    for (const [id, label] of tabs) {
      const b = document.createElement('button');
      b.className = `pm-tab${this.activeTab === id ? ' on' : ''}`;
      b.textContent = label;
      b.onclick = () => { this.activeTab = id; this.render(); };
      this.tabsEl.appendChild(b);
    }

    this.bodyEl.innerHTML = '';
    if (this.activeTab === 'modes') this.renderModes();
    else if (this.activeTab === 'maps') this.renderMaps();
    else if (this.activeTab === 'shop') this.renderShop();
    else if (this.activeTab === 'exports') this.renderExports();
    else if (this.activeTab === 'garage') this.renderGarage();
    else if (this.activeTab === 'progress') this.renderProgress();
    else if (this.activeTab === 'settings') this.renderSettings();
    else if (this.activeTab === 'talk') this.renderTalk();
  }

  private renderModes(): void {
    const passedJobs = this.ctx.getPassedJobs();
    const passedFz = this.ctx.getPassedFrenzies();
    const jobs = this.ctx.getAllJobs();
    const frenzies = this.ctx.getAllFrenzies();

    const grid = document.createElement('div');
    grid.className = 'pm-grid';

    // Quick Arcade & Side Job Cards
    const quickCards: { title: string; desc: string; btn: string; run: () => void }[] = [
      {
        title: '🔥 CHAOS RUN (2:00 Arcade)',
        desc: '2-minute timed mayhem run! Explosions +5s, ×5 chain +3s. Bronze 15k / Silver 40k / Gold 80k.',
        btn: 'Start Chaos Run',
        run: () => { this.close(); this.ctx.onStartChaosRun(); },
      },
      {
        title: '🚕 TAXI FARES DUTY',
        desc: `Pick up fares across ${CURBSIDE_MAPS[this.ctx.currentMapId].name} (+$500 every 5-streak). Done: ${this.ctx.getTaxiCompleted()}.`,
        btn: 'Go On-Duty Taxi',
        run: () => { this.close(); this.ctx.onStartTaxi(); },
      },
      {
        title: '🚒 BORROWED BLUES: FIRE',
        desc: 'Drive the Fire Engine and extinguish vehicle blaze callouts for $120+ bonuses.',
        btn: 'Drive Fire Engine',
        run: () => { this.close(); this.ctx.onStartService('fire'); },
      },
      {
        title: '🪝 BORROWED BLUES: TOW',
        desc: 'Drive Vex’s Tow Truck and haul city wrecks back to the Docks Yard.',
        btn: 'Drive Tow Truck',
        run: () => { this.close(); this.ctx.onStartService('tow'); },
      },
      {
        title: '🍦 ICE CREAM VAN CHIMES',
        desc: 'Play Doreen’s banned chimes to lure crowds & defy Mayor Lull!',
        btn: 'Drive Ice Cream Van',
        run: () => { this.close(); this.ctx.onStartService('icecream'); },
      },
      {
        title: '👁 OBSERVE FREE CAMERA',
        desc: 'HUD-free free-roam city observer camera (WASD + Mouse orbit).',
        btn: this.ctx.getObserveMode() ? 'Exit Observe' : 'Enter Observe Mode',
        run: () => { this.close(); this.ctx.onToggleObserve(); },
      },
    ];

    for (const q of quickCards) {
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.innerHTML = `<div><h3>${q.title}</h3><p>${q.desc}</p></div>`;
      const b = document.createElement('button');
      b.className = 'pm-btn';
      b.textContent = q.btn;
      b.onclick = q.run;
      c.appendChild(b);
      grid.appendChild(c);
    }
    this.bodyEl.appendChild(grid);

    // Story & Side Jobs List (all jobs from active map JSON!)
    if (jobs.length > 0) {
      const h = document.createElement('h3');
      h.style.cssText = 'margin:14px 0 8px;color:#fde047;font-size:13px';
      h.textContent = `STORY & SIDE JOBS (${passedJobs.size}/${jobs.length} PASSED)`;
      this.bodyEl.appendChild(h);
      const jGrid = document.createElement('div');
      jGrid.className = 'pm-grid';
      for (const j of jobs) {
        const done = passedJobs.has(j.id);
        const arcBadge = j.arc === 'night' ? '☾ NIGHT SHIFT' : '★ STORY';
        const c = document.createElement('div');
        c.className = 'pm-card';
        c.innerHTML = `<div><h3>${done ? '✅ ' : ''}${j.title}</h3><p>${arcBadge} · $${j.reward} · ${j.steps.length} steps</p></div>`;
        const b = document.createElement('button');
        b.className = `pm-btn${done ? ' sec' : ''}`;
        b.textContent = done ? 'Replay (50% pay)' : 'Launch Job';
        b.onclick = () => { this.close(); this.ctx.onStartJob(j); };
        c.appendChild(b);
        jGrid.appendChild(c);
      }
      this.bodyEl.appendChild(jGrid);
    }

    // Rampage Frenzies
    if (frenzies.length > 0) {
      const h = document.createElement('h3');
      h.style.cssText = 'margin:14px 0 8px;color:#f472b6;font-size:13px';
      h.textContent = `RAMPAGE FRENZIES (${passedFz.size}/${frenzies.length} PASSED)`;
      this.bodyEl.appendChild(h);
      const fGrid = document.createElement('div');
      fGrid.className = 'pm-grid';
      for (const fz of frenzies) {
        const done = passedFz.has(fz.id);
        const c = document.createElement('div');
        c.className = 'pm-card';
        c.innerHTML = `<div><h3>${done ? '✅ ' : '💎 '}${fz.goal.toUpperCase()} ×${fz.target}</h3><p>${fz.seconds}s limit · ${fz.gift ? `Gift: ${fz.gift.toUpperCase()}` : 'Any weapon'} · $1,000</p></div>`;
        const b = document.createElement('button');
        b.className = `pm-btn${done ? ' sec' : ''}`;
        b.textContent = 'Start Frenzy';
        b.onclick = () => { this.close(); this.ctx.onStartFrenzy(fz); };
        c.appendChild(b);
        fGrid.appendChild(c);
      }
      this.bodyEl.appendChild(fGrid);
    }
  }

  private renderMaps(): void {
    const grid = document.createElement('div');
    grid.className = 'pm-grid';
    for (const id of Object.keys(CURBSIDE_MAPS) as CurbsideMapId[]) {
      const m = CURBSIDE_MAPS[id];
      const active = id === this.ctx.currentMapId;
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.innerHTML = `<div><h3>${active ? '📍 ' : '🌉 '}${m.name}</h3><p>${m.tagline}</p></div>`;
      const b = document.createElement('button');
      b.className = `pm-btn${active ? ' sec' : ''}`;
      b.disabled = active;
      b.textContent = active ? 'Current Map' : `Cross Bridge → ${m.name}`;
      b.onclick = () => this.ctx.onSwitchMap(id);
      c.appendChild(b);
      grid.appendChild(c);
    }
    this.bodyEl.appendChild(grid);

    // Custom Map JSON Importer (Player-created maps!)
    const box = document.createElement('div');
    box.className = 'pm-card';
    box.style.marginTop = '12px';
    box.innerHTML = `<h3>🛠 Custom Map Loader (MY MAPS)</h3><p>Load any Curbside-format custom map <code>.json</code> file created in the Map Editor (shared cash, perks &amp; weapons carry over!).</p>`;
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.style.color = '#cbd5e1';
    inp.onchange = async () => {
      const file = inp.files?.[0];
      if (!file) return;
      const text = await file.text();
      this.ctx.onImportCustomMap(text);
    };
    box.appendChild(inp);
    this.bodyEl.appendChild(box);
  }

  private renderShop(): void {
    const cash = this.ctx.getCash();
    const owned = this.ctx.getOwnedUpgrades();
    const passed = this.ctx.getPassedJobs();
    const grid = document.createElement('div');
    grid.className = 'pm-grid';

    for (const item of SHOP_ITEMS) {
      const isOwned = item.kind === 'upgrade' && owned.has(item.id);
      const locked = item.after !== undefined && !passed.has(item.after);
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.innerHTML = `<div><h3>${item.name} — $${item.price}</h3><p>${item.blurb}</p></div>`;
      const b = document.createElement('button');
      b.className = `pm-btn${isOwned || locked ? ' sec' : ''}`;
      b.disabled = isOwned || locked || cash < item.price;
      b.textContent = isOwned ? 'OWNED' : locked ? `Unlock via ${item.after}` : cash < item.price ? 'Need Cash' : `Buy ($${item.price})`;
      b.onclick = () => {
        this.ctx.onBuyItem(item);
        this.render();
      };
      c.appendChild(b);
      grid.appendChild(c);
    }
    this.bodyEl.appendChild(grid);
  }

  private renderExports(): void {
    const done = this.ctx.getExportsDone();
    const list = this.ctx.getExportList();
    const note = document.createElement('p');
    note.style.cssText = 'font-size:12px;color:#a7bad0;margin-bottom:10px';
    note.textContent = `Deliver matching vehicles to the Docks Export Bay (x:272, z:224) with ≥50% health! Complete all 8 for a $5,000 list bonus (${done.size}/8 delivered).`;
    this.bodyEl.appendChild(note);

    const grid = document.createElement('div');
    grid.className = 'pm-grid';
    for (const ord of list) {
      const ok = done.has(ord.id);
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.innerHTML = `<div><h3>${ok ? '✅ ' : '🚘 '}${ord.label}</h3><p>Up to $${ord.basePrice} (scaled by car health)</p></div>`;
      grid.appendChild(c);
    }
    this.bodyEl.appendChild(grid);
  }

  private renderGarage(): void {
    const grid = document.createElement('div');
    grid.className = 'pm-grid';
    for (const arch of ALL_VEHICLE_ARCHETYPES) {
      const sp = VEHICLE_ARCHETYPE_SPECS[arch];
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.innerHTML = `<div><h3>${sp.label}</h3><p>Top ${Math.round(sp.maxSpeed * 3.6)} km/h · HP ${sp.maxHp}${sp.serviceRole ? ` · ${sp.serviceRole.toUpperCase()}` : ''}</p></div>`;
      const b = document.createElement('button');
      b.className = 'pm-btn';
      b.textContent = 'Drive Now';
      b.onclick = () => { this.close(); this.ctx.onSelectVehicle(arch); };
      c.appendChild(b);
      grid.appendChild(c);
    }
    this.bodyEl.appendChild(grid);
  }

  private renderProgress(): void {
    const pct = computeCompletionPct({
      jobsPassed: this.ctx.getPassedJobs().size,
      totalJobs: Math.max(1, this.ctx.getAllJobs().length),
      frenziesPassed: this.ctx.getPassedFrenzies().size,
      totalFrenzies: Math.max(1, this.ctx.getAllFrenzies().length),
      packagesFound: this.ctx.getFoundPackages(),
      totalPackages: Math.max(1, this.ctx.getTotalPackages()),
      racesWon: this.ctx.getRacesWon(),
      totalRaces: Math.max(1, this.ctx.getTotalRaces()),
      exportsDone: this.ctx.getExportsDone().size,
      taxiFares: this.ctx.getTaxiCompleted(),
      chaosMedal: this.ctx.getChaosMedal(),
    });
    const lvl = levelFor(this.ctx.getTotalCred());
    const perks = this.ctx.getPerks();
    const earnedStamps = this.ctx.getStampsEarned();

    const head = document.createElement('div');
    head.className = 'pm-card';
    head.style.marginBottom = '10px';
    head.innerHTML = `
      <h3>100% COMPLETION: <span style="color:#4ade80">${pct}%</span> · CRED LEVEL ${lvl.level} (${lvl.into}/${lvl.need})</h3>
      <p>Jobs: ${this.ctx.getPassedJobs().size}/${this.ctx.getAllJobs().length} · Frenzies: ${this.ctx.getPassedFrenzies().size}/${this.ctx.getAllFrenzies().length} · Packages: ${this.ctx.getFoundPackages()}/${this.ctx.getTotalPackages()} · Races: ${this.ctx.getRacesWon()}/${this.ctx.getTotalRaces()} · Exports: ${this.ctx.getExportsDone().size}/8 · Taxi: ${this.ctx.getTaxiCompleted()}</p>
    `;
    this.bodyEl.appendChild(head);

    // 8 CRED Perks
    const pGrid = document.createElement('div');
    pGrid.className = 'pm-grid';
    for (const p of ALL_PERKS) {
      const r = perks[p.id] ?? 0;
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.innerHTML = `<h3>${p.name} (${r}/4)</h3><p>${r > 0 ? p.says(r) : p.says(1)}</p>`;
      pGrid.appendChild(c);
    }
    this.bodyEl.appendChild(pGrid);

    // Named Mayhem Stamps
    const sh = document.createElement('h3');
    sh.style.cssText = 'margin:12px 0 8px;color:#f6c478;font-size:13px';
    sh.textContent = `NAMED MAYHEM STAMPS (${earnedStamps.size}/${STAMPS.length})`;
    this.bodyEl.appendChild(sh);
    const sGrid = document.createElement('div');
    sGrid.className = 'pm-grid';
    for (const st of STAMPS) {
      const ok = earnedStamps.has(st.id);
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.style.opacity = ok ? '1' : '0.55';
      c.innerHTML = `<h3>${ok ? '🏆 ' : '🔒 '}${st.title} (+$${st.bonusCash})</h3><p>${st.desc}</p>`;
      sGrid.appendChild(c);
    }
    this.bodyEl.appendChild(sGrid);
    const gangLine = this.ctx.getGangRespectSummary?.();
    if (gangLine) {
      const gh = document.createElement('div');
      gh.className = 'pm-card';
      gh.style.marginTop = '12px';
      gh.innerHTML = `<h3>🐍 STREET GANG RESPECT</h3><p>${gangLine}</p>`;
      this.bodyEl.appendChild(gh);
    }
  }

  private renderSettings(): void {
    const s = this.ctx.getSettings();
    const wrap = document.createElement('div');
    wrap.className = 'pm-grid';

    const mkSlider = (label: string, val: number, onCh: (v: number) => void) => {
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.innerHTML = `<h3>${label}: ${Math.round(val * 100)}%</h3>`;
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = '0'; inp.max = '1'; inp.step = '0.05'; inp.value = String(val);
      inp.oninput = () => { onCh(Number(inp.value)); c.querySelector('h3')!.textContent = `${label}: ${Math.round(Number(inp.value) * 100)}%`; };
      c.appendChild(inp);
      return c;
    };

    wrap.appendChild(mkSlider('Radio Music Volume', s.musicVol, (v) => this.ctx.onUpdateSettings({ musicVol: v })));
    wrap.appendChild(mkSlider('SFX & Sirens Volume', s.sfxVol, (v) => this.ctx.onUpdateSettings({ sfxVol: v })));

    const mkToggle = (title: string, desc: string, on: boolean, onClick: () => void) => {
      const c = document.createElement('div');
      c.className = 'pm-card';
      c.innerHTML = `<div><h3>${title}</h3><p>${desc}</p></div>`;
      const b = document.createElement('button');
      b.className = `pm-btn${on ? '' : ' sec'}`;
      b.textContent = on ? 'ON' : 'OFF';
      b.onclick = () => { onClick(); this.render(); };
      c.appendChild(b);
      return c;
    };

    wrap.appendChild(mkToggle('Continuous 24h Day Cycle', '30s per in-game hour (sunsets, dusk, night shift).', s.dayCycle, () => this.ctx.onUpdateSettings({ dayCycle: !s.dayCycle })));
    wrap.appendChild(mkToggle('CRT / Neon Filter', 'Subtle broadcast punchy contrast & saturation.', s.crtFilter, () => this.ctx.onUpdateSettings({ crtFilter: !s.crtFilter })));
    wrap.appendChild(mkToggle('Touch Steering: Point', 'On: the stick points where to go, push further for more gas (default). Off: Classic, the stick steers left/right.', s.touchSteering === 'point', () => this.ctx.onUpdateSettings({ touchSteering: s.touchSteering === 'point' ? 'classic' : 'point' })));
    wrap.appendChild(mkToggle('Left-Handed Layout', 'Mirrors the touch controls and the HUD.', s.leftHanded, () => this.ctx.onUpdateSettings({ leftHanded: !s.leftHanded })));
    // v6.6.1: first-person look (the demo's 1P view: mouse with pointer lock, a drag on the right half, right stick);
    // 6.7.2: the chase view orbits on it too, so it's the camera's look speed.
    const sens = s.lookSensitivity ?? 1;
    const sensCard = document.createElement('div');
    sensCard.className = 'pm-card';
    const sensLabel = (v: number) => `Camera Look Speed: ${v.toFixed(1)}×`;
    sensCard.innerHTML = `<h3>${sensLabel(sens)}</h3>`;
    const sensIn = document.createElement('input');
    sensIn.type = 'range'; sensIn.min = '0.2'; sensIn.max = '2.5'; sensIn.step = '0.1'; sensIn.value = String(sens);
    sensIn.oninput = () => {
      const v = Number(sensIn.value);
      this.ctx.onUpdateSettings({ lookSensitivity: v });
      sensCard.querySelector('h3')!.textContent = sensLabel(v);
    };
    sensCard.appendChild(sensIn);
    wrap.appendChild(sensCard);
    wrap.appendChild(mkToggle('Invert Look Up/Down', 'First-person and chase views: pushing up looks down (mouse, touch and right stick).', s.invertY === true, () => this.ctx.onUpdateSettings({ invertY: !s.invertY })));
    // 6.6.2: Handling (the model and its ranges are `handlingSettings.ts`; this is only its panel).
    const hHead = document.createElement('h3');
    hHead.style.cssText = 'grid-column:1/-1;margin:10px 0 0;color:#f6c478;font-size:13px';
    hHead.textContent = 'HANDLING';
    wrap.appendChild(hHead);
    const handling = sanitizeHandling(s.handling);
    for (const def of HANDLING_SLIDERS) {
      const card = document.createElement('div');
      card.className = 'pm-card';
      const title = document.createElement('h3');
      const label = (v: number) => `${def.label}: ${def.format(v)}`;
      title.textContent = label(handling[def.key]);
      const sub = document.createElement('p');
      sub.textContent = def.sub;
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = String(def.min); inp.max = String(def.max); inp.step = String(def.step); inp.value = String(handling[def.key]);
      inp.oninput = () => {
        const v = Number(inp.value);
        handling[def.key] = v;
        this.ctx.onUpdateSettings({ handling: { ...handling } });
        title.textContent = label(v);
      };
      card.append(title, sub, inp);
      wrap.appendChild(card);
    }
    const resetCard = document.createElement('div');
    resetCard.className = 'pm-card';
    resetCard.innerHTML = `<div><h3>Reset Handling</h3><p>Back to the default steering, grip and camera.</p></div>`;
    const resetBtn = document.createElement('button');
    resetBtn.className = 'pm-btn sec';
    resetBtn.textContent = 'Reset handling';
    resetBtn.onclick = () => {
      this.ctx.onUpdateSettings({ handling: { ...HANDLING_DEFAULTS } });
      this.render();
    };
    resetCard.appendChild(resetBtn);
    wrap.appendChild(resetCard);
    wrap.appendChild(mkToggle('Classic Overhead Camera', 'Toggle Curbside classic angled-overhead view vs Chase cam.', s.cameraStyle === 'overhead', () => this.ctx.onUpdateSettings({ cameraStyle: s.cameraStyle === 'overhead' ? 'chase' : 'overhead' })));

    const expCard = document.createElement('div');
    expCard.className = 'pm-card';
    expCard.innerHTML = `<div><h3>💾 Export Save JSON</h3><p>Copy your cross-map shared wallet, CRED, perks &amp; story progress.</p></div>`;
    const eb = document.createElement('button');
    eb.className = 'pm-btn sec';
    eb.textContent = 'Copy Save JSON';
    eb.onclick = () => {
      navigator.clipboard?.writeText(this.ctx.onExportSaveJson()).catch(() => {});
      eb.textContent = 'Copied!';
    };
    expCard.appendChild(eb);
    wrap.appendChild(expCard);

    this.bodyEl.appendChild(wrap);
  }

  private renderTalk(): void {
    const cit = this.activeCitizen;
    if (!cit) return;
    const head = document.createElement('div');
    head.className = 'pm-card';
    head.style.marginBottom = '10px';
    const rel = moodOfAttitude(cit.attitude).toUpperCase();
    head.innerHTML = `<h3>💬 ${cit.name} — ${cit.job} (${cit.district})</h3><p>Temper: <b>${cit.temper}</b> · Relationship: <b>${rel}</b> (${Math.round(cit.attitude)}) ${this.talkFeedback ? `<br/><span style="color:#fde047">${this.talkFeedback}</span>` : ''}</p>`;
    this.bodyEl.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'pm-grid';
    CURBSIDE_TALK_CHOICES.forEach((opt, idx) => {
      const b = document.createElement('button');
      b.className = 'pm-btn sec';
      b.style.textAlign = 'left';
      b.textContent = `${idx + 1}. ${opt.label}`;
      b.onclick = () => {
        const res = this.ctx.onTalkChoice(cit, idx);
        if (typeof res === 'string') {
          this.talkFeedback = res;
          this.render();
        } else {
          this.talkFeedback = res.text;
          if (res.close) this.close();
          else this.render();
        }
      };
      grid.appendChild(b);
    });
    this.bodyEl.appendChild(grid);
  }
}
