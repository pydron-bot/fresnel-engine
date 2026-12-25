/**
 * How this visitor can install the game:
 * - `prompt`: the browser has an install dialog ready ({@link InstallOffer.install} opens it);
 * - `share`: iPhone and iPad, Share and then Add to Home Screen;
 * - `safari`: a browser inside another app on an iPhone or iPad: it can't install, Safari can;
 * - `dock`: Safari on a Mac, File and then Add to Dock;
 * - `menu`: Firefox on Android, in the browser's menu.
 */
export type InstallWay = 'prompt' | 'share' | 'safari' | 'dock' | 'menu';

export interface InstallVisitor {
  userAgent: string;
  /** `navigator.maxTouchPoints`: an iPad calls itself a Mac, but a Mac has no touch screen. */
  touchPoints: number;
  /** The page runs as an installed app already. */
  installed: boolean;
  /** The browser has offered its own dialog (`beforeinstallprompt`). */
  prompt: boolean;
}

/** Apps that show pages but can't put them on the Home Screen, though some call themselves Safari. */
const IN_APP = /FBAN|FBAV|Instagram|Line\/|GSA\/|Snapchat|musical_ly|BytedanceWebview|LinkedInApp|Pinterest|Twitter/;

/** How this visitor can install the game, or null: installed already, or a browser that can't or that says nothing. */
export function installWay(v: InstallVisitor): InstallWay | null {
  const ua = v.userAgent;
  if (v.installed) return null;
  if (v.prompt) return 'prompt';
  const mac = /Macintosh/.test(ua);
  if (/iPhone|iPad|iPod/.test(ua) || (mac && v.touchPoints > 1)) {
    if (!/Safari\//.test(ua) || IN_APP.test(ua)) return 'safari';
    // Before iOS 16.4 only Safari itself could add to the Home Screen.
    const [, major, minor] = /OS (\d+)_(\d+)/.exec(ua) ?? [];
    if (/CriOS|FxiOS|EdgiOS/.test(ua) && major && Number(major) + Number(minor) / 10 < 16.4) return 'safari';
    return 'share';
  }
  // Add to Dock came with Safari 17. Every other browser on a Mac names itself.
  if (mac && /Version\/(1[7-9]|[2-9]\d)/.test(ua) && !/Chrom|Edg|OPR|Firefox/.test(ua)) return 'dock';
  if (/Android/.test(ua) && /Firefox\//.test(ua)) return 'menu';
  return null;
}

/** The square with an arrow that iPhones and iPads use for Share, in the text's colour and size. */
export const SHARE_ICON =
  '<svg viewBox="0 0 24 24" width="1.15em" height="1.15em" style="vertical-align:-0.2em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 9H6.8a1.3 1.3 0 0 0-1.3 1.3v8.9a1.3 1.3 0 0 0 1.3 1.3h10.4a1.3 1.3 0 0 0 1.3-1.3v-8.9A1.3 1.3 0 0 0 17.2 9h-1.7M12 14.5V3.5M8.5 6.9 12 3.4l3.5 3.5"/></svg>';

/** What to do, as a line of HTML for the game's own card. `prompt` has none: its button opens the browser's dialog. */
export function installSteps(way: InstallWay): string {
  switch (way) {
    case 'share':
      return `Tap ${SHARE_ICON} <b>Share</b>, then <b>Add to Home Screen</b> further down. No Share button? Tap <b>•••</b> first.`;
    case 'safari':
      return `This browser can’t install games. Open this page in <b>Safari</b>, tap ${SHARE_ICON} <b>Share</b>, then <b>Add to Home Screen</b>.`;
    case 'dock':
      return 'In the menu bar at the top, choose <b>File</b>, then <b>Add to Dock</b>.';
    case 'menu':
      return 'Open the browser’s menu, then choose <b>Install</b> or <b>Add to Home screen</b>.';
    case 'prompt':
      return '';
  }
}

/** Does the page run as an installed app: from a Home Screen, a Dock or an app launcher? */
export function isInstalledApp(win: Window = window): boolean {
  if ((win.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  // A browser window in its own full screen says `fullscreen` too, and needs no offer either.
  return ['fullscreen', 'standalone', 'minimal-ui', 'window-controls-overlay'].some((mode) => win.matchMedia?.(`(display-mode: ${mode})`).matches);
}

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
  userChoice?: Promise<{ outcome: string }>;
}

/**
 * The game's own way to be installed: what a button on its title screen or in its settings needs to know. Make one as
 * the page starts, because the browser offers its dialog once, early. The game draws the button and the steps.
 */
export class InstallOffer {
  private prompt: InstallPrompt | null = null;
  private done = false;
  /** An event target, so a game that takes its listeners off the page when it changes maps takes these off, too. */
  private readonly changes = new EventTarget();

  /** `key` is where `dismiss()` is remembered, in `localStorage`. */
  constructor(
    private readonly key: string,
    private readonly win: Window = window,
  ) {
    win.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault(); // The game offers it, when it suits.
      this.prompt = event as InstallPrompt;
      this.changed();
    });
    win.addEventListener('appinstalled', () => {
      this.prompt = null;
      this.done = true;
      this.changed();
    });
  }

  /** How to install, or null when there is nothing to offer: hide the button then. */
  get way(): InstallWay | null {
    const { userAgent, maxTouchPoints } = this.win.navigator;
    return this.done ? null : installWay({ userAgent, touchPoints: maxTouchPoints, installed: isInstalledApp(this.win), prompt: !!this.prompt });
  }

  /**
   * Show the steps without being asked: on an iPhone or iPad, where the browser has no sign of its own that a game can
   * be installed, until the player has dismissed them.
   */
  get suggest(): boolean {
    const { way } = this;
    return (way === 'share' || way === 'safari') && !this.dismissed;
  }

  get dismissed(): boolean {
    try {
      return this.win.localStorage.getItem(this.key) === 'dismissed';
    } catch {
      return false; // Storage is blocked.
    }
  }

  /** Never suggest it again. The button may stay. */
  dismiss(): void {
    try {
      this.win.localStorage.setItem(this.key, 'dismissed');
    } catch {
      // Storage is blocked: it comes back with the next visit.
    }
    this.changed();
  }

  /** Open the browser's dialog, from a tap. True when the player installed the game. */
  async install(): Promise<boolean> {
    const prompt = this.prompt;
    this.prompt = null; // It opens once. A browser that is turned down offers another one later.
    this.changed();
    if (!prompt) return false;
    try {
      await prompt.prompt();
      return (await prompt.userChoice)?.outcome === 'accepted';
    } catch {
      return false; // The browser has withdrawn the offer.
    }
  }

  /** Called whenever `way` or `suggest` may have changed. Returns a function that stops it. */
  onChange(fn: () => void): () => void {
    const tell = (): void => fn();
    this.changes.addEventListener('change', tell);
    return () => this.changes.removeEventListener('change', tell);
  }

  private changed(): void {
    this.changes.dispatchEvent(new Event('change'));
  }
}
