/**
 * `examples/curbside-city/ui/frontDoor.ts` — 1:1 port of Curbside's `src/ui/frontDoor.ts`,
 * orchestrating Title, Pause, Settings, How to Play, Version History, Character Picker,
 * Rotate Overlay, and 3-2-1 Countdown on top of Fresnel Engine's `MenuStack`.
 */
import { MenuStack, type NavCommand, type Panel, type SettingsSheet } from '../../../src/index';
import type { PlayerCharacter } from '../../curbside-ui/curbsideSettings';
import { CharacterPicker } from './characterPicker';
import { Countdown } from './countdown';
import { HowToPlay, type HowToTouchSettings } from './howToPlay';
import { PauseOverlay, type PauseReason } from './pauseOverlay';
import { RotateOverlay } from './rotateOverlay';
import { TitleScreen, type TitleMode } from './titleScreen';
import { NOOP_FRONT_DOOR_AUDIO, type FrontDoorAudio, type FrontDoorInputSource } from './types';
import { VersionHistory, type ReleaseEntry } from './versionHistory';
import { WorldMapScreen, shieldSvg, type WorldMapScreenOptions } from './worldMapScreen';
import { atlasPlace, formatHour } from './atlas';

export interface FrontDoorHooks {
  startGame(): void;
  enterTitle(): void;
  restart(): void;
  setPaused(paused: boolean, reason?: PauseReason): void;
  isPaused(): boolean;
  pauseReason(): PauseReason;
  applyUpdate(): void;
}

export interface FrontDoorConfig {
  version?: string;
  buildId?: string;
  forceInstallTip?: boolean;
  getCharacter(): PlayerCharacter;
  setCharacter(c: PlayerCharacter): void;
  getTouchSettings(): HowToTouchSettings;
  onSettingsChange?(fn: () => void): () => void;
  /** Optional engine `SettingsSheet` (or custom settings panel) opened by SETTINGS. */
  settingsSheet?: SettingsSheet;
  onOpenSettings?(onClose: () => void, showFocus: boolean): Panel | void;
  /** The places and what is known of them: puts the world map on the title and in the pause menu. */
  world?: Pick<WorldMapScreenOptions, 'here' | 'status' | 'onGo'>;
  loadReleases?: () => Promise<readonly ReleaseEntry[]> | readonly ReleaseEntry[];
}

export class FrontDoor {
  readonly title: TitleScreen;
  readonly pause: PauseOverlay;
  readonly howTo: HowToPlay;
  readonly versions: VersionHistory;
  readonly character: CharacterPicker;
  readonly rotate: RotateOverlay;
  readonly countdown: Countdown;
  readonly worldMap: WorldMapScreen | null;
  readonly stack = new MenuStack();
  private pausedForRotate = false;
  private activeSettingsPanel: Panel | null = null;

  /** Set by the owner: a panel open over play (e.g. talk panel) that takes menu commands. */
  playNav: ((cmd: NavCommand) => void) | null = null;

  constructor(
    parent: HTMLElement,
    pauseEl: HTMLElement,
    private readonly input: FrontDoorInputSource,
    private readonly hooks: FrontDoorHooks,
    private readonly config: FrontDoorConfig,
    private readonly audio: FrontDoorAudio = NOOP_FRONT_DOOR_AUDIO,
  ) {
    this.title = new TitleScreen(
      parent,
      {
        onPlay: () => this.play(),
        onMode: (mode) => this.play(mode),
        onSettings: () => this.openSettings(),
        onHowTo: () => this.openHowTo(),
        onCharacter: () => this.openCharacter(),
        onVersions: () => this.openVersions(),
        onWorldMap: config.world && (() => this.openWorldMap()),
        version: config.version,
        forceInstallTip: config.forceInstallTip,
        onSettingsChange: config.onSettingsChange,
      },
      audio,
    );

    this.pause = new PauseOverlay(
      pauseEl,
      {
        resume: () => this.resume(),
        settings: () => this.openSettings(),
        howTo: () => this.openHowTo(),
        restart: () => {
          hooks.restart();
          hooks.setPaused(false);
        },
        quit: () => {
          this.audio.ui('back');
          hooks.setPaused(false);
          hooks.enterTitle();
        },
        update: () => hooks.applyUpdate(),
      },
      {
        version: config.version,
        buildId: config.buildId,
        onSettingsChange: config.onSettingsChange,
      },
    );

    this.versions = new VersionHistory(
      parent,
      {
        currentVersion: config.version,
        buildId: config.buildId,
        loadReleases: config.loadReleases,
      },
      audio,
    );
    this.howTo = new HowToPlay(parent, config.getTouchSettings, audio);
    this.character = new CharacterPicker(
      parent,
      {
        getCharacter: config.getCharacter,
        setCharacter: config.setCharacter,
      },
      audio,
    );
    this.countdown = new Countdown(parent, audio);
    const { world } = config;
    this.worldMap = world
      ? new WorldMapScreen(
          parent,
          {
            here: world.here,
            status: world.status,
            onGo: (id) => {
              if (id !== world.here) {
                world.onGo(id);
                return;
              }
              this.worldMap!.hide();
              this.stack.pop(this.worldMap!);
              if (this.title.isOpen) this.play();
              else this.hooks.setPaused(false);
            },
            onClose: () => this.stack.pop(this.worldMap!),
          },
          audio,
        )
      : null;
    this.rotate = new RotateOverlay(
      parent,
      () => this.onPortrait(),
      () => this.onLandscape(),
    );
  }

  get inTitle(): boolean {
    return this.title.isOpen;
  }

  get menuUp(): boolean {
    return this.stack.open;
  }

  get pauseMenuOpen(): boolean {
    return this.pause.menuOpen;
  }

  showTitle(best: number): void {
    // Turned upright or sent to the background while the map loaded: the title doesn't wait for that.
    this.countdown.cancel();
    this.pausedForRotate = false;
    if (this.hooks.isPaused()) this.hooks.setPaused(false);
    this.stack.closeAll();
    this.syncPlace();
    this.title.open(best, this.input.lastDevice);
    this.stack.push(this.title);
  }

  update(): void {
    const pauses = this.input.consumePause();
    for (let cmd = this.input.consumeNav(); cmd; cmd = this.input.consumeNav()) this.route(cmd);
    if (pauses % 2 === 1) this.togglePause();
    if (this.title.isOpen) {
      this.title.setDevice(this.input.lastDevice);
      this.syncPlace();
    }
  }

  /** The plate on the title: where the player is about to drive, and how it is there now. */
  private syncPlace(): void {
    const { world } = this.config;
    const place = world && atlasPlace(world.here);
    if (!place) return;
    const now = world.status(world.here);
    this.title.setPlace(shieldSvg(place), place.name, `${formatHour(now.hour)}, ${now.weather === 'clear' ? 'clear' : now.weather === 'rain' ? 'raining' : 'snowing'}`);
  }

  openWorldMap(): void {
    this.worldMap?.openOn(this.stack, this.input.lastDevice !== 'touch');
  }

  openPause(): void {
    if (this.title.isOpen) return;
    if (!this.hooks.isPaused() || this.countdown.isRunning) this.hooks.setPaused(true, 'paused');
  }

  showPause(reason: PauseReason): void {
    if (reason === 'paused' && this.countdown.isRunning) {
      this.countdown.cancel();
      this.pausedForRotate = false;
    }
    this.pause.show(reason, this.input.lastDevice);
    if (reason === 'paused') {
      if (this.stack.top !== this.pause) this.stack.push(this.pause);
    } else if (reason === 'contextLost') {
      this.closeAboveAndIncluding(this.pause);
      this.stack.push(this.pause);
    } else {
      this.closeAboveAndIncluding(this.pause);
    }
  }

  hidePause(): void {
    this.pause.hide();
    this.closeAboveAndIncluding(this.pause);
  }

  openPanel(panel: Panel): void {
    this.stack.push(panel);
  }

  closePanel(panel: Panel): void {
    this.stack.pop(panel);
  }

  openVersions(): void {
    this.versions.open(() => this.stack.pop(this.versions), this.input.lastDevice !== 'touch');
    this.stack.push(this.versions);
  }

  openSettings(): void {
    const showFocus = this.input.lastDevice !== 'touch';
    if (this.config.settingsSheet) {
      const sheet = this.config.settingsSheet;
      sheet.open();
      sheet.nav.showFocus(showFocus);
      this.activeSettingsPanel = sheet;
      this.stack.push(sheet);
      return;
    }
    if (this.config.onOpenSettings) {
      const panel = this.config.onOpenSettings(() => {
        if (this.activeSettingsPanel) {
          this.stack.pop(this.activeSettingsPanel);
          this.activeSettingsPanel = null;
        }
      }, showFocus);
      if (panel) {
        this.activeSettingsPanel = panel;
        this.stack.push(panel);
      }
    }
  }

  openCharacter(): void {
    this.character.open(() => this.stack.pop(this.character), this.input.lastDevice !== 'touch');
    this.stack.push(this.character);
  }

  openHowTo(): void {
    this.howTo.open(this.input.lastDevice, () => this.stack.pop(this.howTo), this.input.lastDevice !== 'touch');
    this.stack.push(this.howTo);
  }

  play(mode?: TitleMode): void {
    if (this.hooks.isPaused()) this.hooks.setPaused(false);
    this.title.close();
    this.stack.closeAll();
    this.hooks.startGame();
    mode?.onSelect();
  }

  togglePause(): void {
    if (this.countdown.isRunning) {
      this.hooks.setPaused(true, 'paused');
      return;
    }
    const top = this.stack.top;
    if (top && (top === this.activeSettingsPanel || top === this.howTo || top.sheet)) {
      top.back();
      return;
    }
    if (this.title.isOpen || this.rotate.active) return;
    if (this.hooks.isPaused()) {
      if (this.hooks.pauseReason() === 'paused') this.resume();
      return;
    }
    this.hooks.setPaused(true, 'paused');
  }

  private route(cmd: NavCommand): void {
    if (!this.stack.open) {
      this.playNav?.(cmd);
      return;
    }
    this.stack.handle(cmd);
  }

  private resume(): void {
    this.audio.ui('back');
    this.hooks.setPaused(false);
  }

  private closeAboveAndIncluding(target: Panel): void {
    const popped: Panel[] = [];
    let found = false;
    while (this.stack.open) {
      const p = this.stack.pop()!;
      popped.push(p);
      if (p === target) {
        found = true;
        break;
      }
    }
    if (!found) {
      for (let i = popped.length - 1; i >= 0; i--) this.stack.push(popped[i]);
      return;
    }
    for (const p of popped) {
      if (p !== this.pause) p.hide?.();
      if (p === this.activeSettingsPanel) this.activeSettingsPanel = null;
    }
  }

  private onPortrait(): void {
    this.countdown.cancel();
    if (this.title.isOpen || (this.hooks.isPaused() && !this.pausedForRotate)) return;
    this.pausedForRotate = true;
    this.hooks.setPaused(true, 'rotate');
  }

  private onLandscape(): void {
    if (!this.pausedForRotate) return;
    if (!this.hooks.isPaused() || this.hooks.pauseReason() !== 'rotate') {
      this.pausedForRotate = false;
      return;
    }
    if (document.hidden) {
      // Turned while nobody looks (the lock screen): the pause menu, not a countdown into play.
      this.pausedForRotate = false;
      this.hooks.setPaused(true, 'paused');
      return;
    }
    this.countdown.start(() => {
      this.pausedForRotate = false;
      this.hooks.setPaused(false);
    });
  }
}
