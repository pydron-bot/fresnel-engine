/**
 * `examples/curbside-city/ui/versionHistory.ts` — 1:1 port of Curbside's `src/ui/versionHistory.ts`,
 * parsing `CHANGELOG.md` headings (`## <version>` + `###` / top bullets) and built on Fresnel
 * Engine's `src/ui/` kit (`MenuNav`, `overlay`).
 */
import './tokens.css';
import './menu.css';
import { MenuNav, overlay, type Panel } from '../../../src/index';
import { offlineText, watchOffline } from '../../../src/offline';
import { FRONT_DOOR_ICONS } from './icons';
import { NOOP_FRONT_DOOR_AUDIO, type FrontDoorAudio } from './types';

export interface ReleaseEntry {
  version: string;
  title: string;
  date: string;
  notes: string[];
}

/**
 * Parse `CHANGELOG.md` headings (`## <version> ...`) into `ReleaseEntry[]` newest-first.
 * Recognizes `## 6.10.0`, `## [6.10.0] - 2026-12-14`, `## 6.10.0 — Title`, and skips empty
 * `## Unreleased` sections. `###` headings become release notes (falling back to top-level `- ` bullets).
 */
export function parseChangelogHeadings(markdown: string, maxNotesPerRelease = 6): ReleaseEntry[] {
  const releases: ReleaseEntry[] = [];
  let current: ReleaseEntry | null = null;
  const fallbackBullets: string[] = [];

  const flush = () => {
    if (!current) return;
    if (current.notes.length === 0 && fallbackBullets.length > 0) {
      current.notes.push(...fallbackBullets.slice(0, maxNotesPerRelease));
    }
    if (!current.title && current.notes.length > 0) {
      current.title = current.notes[0];
    }
    releases.push(current);
    current = null;
    fallbackBullets.length = 0;
  };

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      flush();
      const raw = h2[1].trim();
      if (/^unreleased\b/i.test(raw)) continue;
      // Match optional `[v]` + semver, optional date, optional em-dash/hyphen title.
      const m = /^\[?v?(\d+\.\d+\.\d+(?:-[\w.]+)?)\]?(?:\s*[-—–]\s*(\d{4}-\d{2}-\d{2}))?(?:\s*[-—–:]\s*(.+))?$/.exec(raw);
      if (!m) continue;
      current = {
        version: m[1],
        date: m[2] ?? '',
        title: (m[3] ?? '').trim(),
        notes: [],
      };
      continue;
    }
    if (!current) continue;
    const h3 = /^###\s+(.+)$/.exec(line);
    if (h3) {
      if (current.notes.length < maxNotesPerRelease) {
        current.notes.push(h3[1].trim());
      }
      continue;
    }
    const bullet = /^-\s+(.+)$/.exec(line);
    if (bullet && fallbackBullets.length < maxNotesPerRelease) {
      const cleaned = bullet[1]
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim();
      fallbackBullets.push(cleaned);
    }
  }
  flush();
  return releases;
}

export interface VersionHistoryOptions {
  currentVersion?: string;
  buildId?: string;
  /** Optional synchronous releases or async loader (defaults to importing `CHANGELOG.md?raw`). */
  loadReleases?: () => Promise<readonly ReleaseEntry[]> | readonly ReleaseEntry[];
}

export class VersionHistory implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;
  private readonly body: HTMLElement;
  private readonly buildEl: HTMLElement;
  private onClose: () => void = () => {};
  private loading = false;

  constructor(
    parent: HTMLElement,
    private readonly opts: VersionHistoryOptions = {},
    private readonly audio: FrontDoorAudio = NOOP_FRONT_DOOR_AUDIO,
  ) {
    const buildId = opts.buildId ?? 'dev';
    const { root, card } = overlay('versions', 'ui-sheet');
    this.root = root;
    this.nav = new MenuNav(root);
    card.innerHTML = `
      <header class="sheet-head"><h2>Version history</h2></header>
      <div class="sheet-body versions" data-scroll><p class="offline-state" role="status" hidden></p></div>`;
    const close = document.createElement('button');
    close.type = 'button';
    close.tabIndex = -1;
    close.className = 'sheet-close';
    close.setAttribute('aria-label', 'Close');
    close.innerHTML = FRONT_DOOR_ICONS.close;
    card.querySelector('.sheet-head')!.append(close);
    this.nav.add({ el: close, activate: () => this.back() });
    this.body = card.querySelector('.versions')!;
    const offline = this.body.querySelector<HTMLElement>('.offline-state')!;
    watchOffline((status) => {
      offline.hidden = false;
      offline.textContent = offlineText(status) + (status.updateReady ? ' · a new version opens next time' : '');
    });
    this.buildEl = document.createElement('footer');
    this.buildEl.className = 'build-id';
    this.buildEl.textContent = `Build ${buildId}`;
    this.body.append(this.buildEl);
    parent.append(root);
  }

  private fill(changelog: readonly ReleaseEntry[]): void {
    const currentVersion = this.opts.currentVersion ?? changelog[0]?.version ?? '';
    for (const r of changelog) {
      const el = document.createElement('section');
      el.className = `release${r.version === currentVersion ? ' current' : ''}`;
      el.innerHTML = '<header><b></b><span></span><time></time></header><ul></ul>';
      el.querySelector('b')!.textContent = `v${r.version}`;
      el.querySelector('span')!.textContent = r.title;
      el.querySelector('time')!.textContent = r.date;
      const ul = el.querySelector('ul')!;
      for (const n of r.notes) {
        const li = document.createElement('li');
        li.textContent = n;
        ul.append(li);
      }
      this.body.insertBefore(el, this.buildEl);
      this.nav.add({ el });
    }
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(onClose: () => void, showFocus: boolean): void {
    this.onClose = onClose;
    if (!this.loading) {
      this.loading = true;
      const loader =
        this.opts.loadReleases ??
        (async () => {
          const mod = await import('../CHANGELOG.md?raw');
          return parseChangelogHeadings(mod.default);
        });
      const res = loader();
      if (res instanceof Promise) {
        void res.then((entries) => this.fill(entries));
      } else {
        this.fill(res);
      }
    }
    this.root.hidden = false;
    this.body.scrollTop = 0;
    this.nav.focus();
    this.nav.showFocus(showFocus);
  }

  hide(): void {
    this.root.hidden = true;
  }

  back(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.audio.ui('back');
    this.onClose();
  }
}
