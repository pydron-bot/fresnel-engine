// 60-Second Playable First-Sortie Onboarding Coach (Phase 6).
// Runs live inside a real match (no static HTML controls walls or cutscenes),
// checking off 5 core beats: Jump/Vault -> Slide -> Ping/Fire -> Beacon/Vehicle -> Tactical Drop Pod.

import type { GameEvent, Player } from '../sim/world.ts';
import { prettyKey, type KeybindMap } from './prefs.ts';

export type SortieBeatId = 'jump' | 'slide' | 'engage' | 'squad' | 'drop';

export interface SortieBeat {
  id: SortieBeatId;
  title: string;
  hint: (keys: KeybindMap) => string;
}

export const SORTIE_BEATS: readonly SortieBeat[] = [
  { id: 'jump', title: 'Jump or Vault Cover', hint: (k) => `Press ${prettyKey(k.jump)} near low cover to vault` },
  { id: 'slide', title: 'Kinetic Crouch-Slide', hint: (k) => `Sprint forward (${prettyKey(k.forward)}) and tap ${prettyKey(k.crouch)}` },
  { id: 'engage', title: 'Spot or Fire', hint: (k) => `Left-click to fire or ${prettyKey(k.ping)} to spot enemies` },
  { id: 'squad', title: 'Deploy Beacon or Board Vehicle', hint: (k) => `Press ${prettyKey(k.beacon)} to place a beacon or ${prettyKey(k.use)} near a rig` },
  { id: 'drop', title: 'Open Tactical Map', hint: (k) => `Press ${prettyKey(k.tacticalMap)} to pick a Drop Pod or sector war node` },
];

const DONE_KEY = 'tethered.firstSortieDone';

export class FirstSortieGuide {
  active = false;
  index = 0;
  done = new Set<SortieBeatId>();
  private root: HTMLElement | null = null;
  private onFinish?: () => void;

  constructor(private parent?: HTMLElement, onFinish?: () => void) {
    this.onFinish = onFinish;
    try {
      this.completedBefore = localStorage.getItem(DONE_KEY) === '1';
    } catch {
      this.completedBefore = false;
    }
  }

  completedBefore = false;

  start(): void {
    this.active = true;
    this.index = 0;
    this.done.clear();
    if (this.parent && !this.root) {
      this.root = document.createElement('div');
      this.root.className = 'sortie-coach hidden';
      this.parent.appendChild(this.root);
    }
    this.root?.classList.remove('hidden');
  }

  stop(markDone = false): void {
    this.active = false;
    this.root?.classList.add('hidden');
    if (markDone) {
      this.completedBefore = true;
      try {
        localStorage.setItem(DONE_KEY, '1');
      } catch {
        /* ignore storage failure */
      }
      this.onFinish?.();
    }
  }

  /** Advance state purely from real sim events, player state, and map toggle. */
  step(events: GameEvent[], me: Player | null, tacticalOpened: boolean, keys: KeybindMap): boolean {
    if (!this.active) return false;
    if (me) {
      for (const e of events) {
        if (e.type === 'jump' && e.p === me.id) this.done.add('jump');
        if ((e.type === 'fire' && e.p === me.id) || (e.type === 'ping' && e.ping.by === me.id)) this.done.add('engage');
        if ((e.type === 'beacon' && e.p === me.id && e.what === 'deploy') || (e.type === 'enter' && e.p === me.id)) {
          this.done.add('squad');
        }
        if (e.type === 'dropPod' && e.p === me.id) this.done.add('drop');
      }
      if (me.slideT > 0) this.done.add('slide');
    }
    if (tacticalOpened) this.done.add('drop');

    // Move index to first incomplete beat.
    const next = SORTIE_BEATS.findIndex((b) => !this.done.has(b.id));
    this.index = next < 0 ? SORTIE_BEATS.length : next;
    this.render(keys);
    if (this.index >= SORTIE_BEATS.length) {
      this.stop(true);
      return true;
    }
    return false;
  }

  private render(keys: KeybindMap): void {
    if (!this.root) return;
    const beat = SORTIE_BEATS[Math.min(this.index, SORTIE_BEATS.length - 1)];
    const pct = Math.round((this.done.size / SORTIE_BEATS.length) * 100);
    this.root.innerHTML =
      `<div class="sc-top"><span>FIRST SORTIE · ${this.done.size}/${SORTIE_BEATS.length}</span>` +
      `<button type="button" class="sc-skip">Skip</button></div>` +
      `<div class="sc-title">${beat.title}</div>` +
      `<div class="sc-hint">${beat.hint(keys)}</div>` +
      `<div class="sc-bar"><i style="width:${pct}%"></i></div>`;
    this.root.querySelector('.sc-skip')?.addEventListener('click', () => this.stop(false));
  }
}
