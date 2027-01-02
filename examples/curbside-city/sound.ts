import { inSteps, musicDrumSteps, type AudioBus, type Rest } from '../../src/index';
import { stingDrums } from './music/cues';
import type { CurbsideSettings } from './parityUi';
import type { CurbsideAudioController } from './radioAudio';

/**
 * A place's sound got ready while it is made, out of sight: {@link CurbsideSound.prepare}, and then the fanfares' drums a
 * few at a time. Should they turn back meanwhile, what hangs on the page's audio context is taken off it again.
 */
export async function soundAhead(
  host: { ifLetGo?(undo: () => void): void; audio(): AudioContext | null },
  bus: Pick<AudioBus, 'dispose'>,
  sound: CurbsideSound,
  rest?: Rest,
  more?: (context: AudioContext) => void,
): Promise<AudioContext | null> {
  host.ifLetGo?.(() => bus.dispose());
  const context = sound.prepare(() => host.audio(), more);
  if (context) await inSteps(musicDrumSteps(context, stingDrums()), rest);
  return context;
}

/** The player's preference, temporary silence and the browser's activation gate are independent. */
export class CurbsideSound {
  private preview: GainNode | null = null;

  constructor(
    private readonly bus: Pick<AudioBus, 'context' | 'isEnabled' | 'toggle' | 'setVolume'> & Partial<Pick<AudioBus, 'prepare'>>,
    private readonly radio: Pick<CurbsideAudioController, 'setVolumes' | 'setPlayback'> & Partial<Pick<CurbsideAudioController, 'setMix' | 'prepare'>>,
    private readonly settings: Pick<CurbsideSettings, 'sound' | 'musicVol' | 'sfxVol' | 'scoreVol' | 'radioVol' | 'pauseMusic'>,
    private readonly paused: () => boolean,
    /** Told when a touch has turned the sound on. */
    private readonly opened: () => void = () => {},
  ) {}

  sync(): void {
    const { sound, musicVol, sfxVol } = this.settings;
    const playing = sound && !this.paused();
    if (!sound && this.bus.isEnabled) this.bus.toggle();
    this.bus.setVolume(playing ? sfxVol / 0.65 : 0);
    this.radio.setVolumes(musicVol, sfxVol);
    this.radio.setMix?.({ score: this.settings.scoreVol ?? 0.8, radio: this.settings.radioVol ?? 0.8, paused: this.settings.pauseMusic === true });
    this.radio.setPlayback(playing ? this.bus.context : null);
    if (!sound || !sfxVol) this.stopPreview();
  }

  /**
   * While the place is being made ready, out of sight: everything the first touch would otherwise make and wait for
   * (the context itself, the bus, the mixer; `more`: what the game hangs on them). Nothing sounds, and sound isn't on.
   */
  prepare(context: () => AudioContext | null, more: (context: AudioContext) => void = () => {}): AudioContext | null {
    if (!this.settings.sound) return null;
    try {
      const ctx = context();
      if (!ctx) return null;
      this.bus.prepare?.();
      this.radio.prepare?.(ctx);
      more(ctx);
      return ctx;
    } catch (e) {
      // Then the touch makes it all, as it may.
      console.warn('[Curbside] sound is not ready before the touch:', e);
      return null;
    }
  }

  /** Called synchronously from trusted gestures. A phone call can interrupt an already enabled context. */
  activate(): void {
    if (!this.settings.sound) return;
    if (!this.bus.isEnabled) {
      try {
        this.bus.toggle();
      } catch {
        // A browser may deny context creation. Leave gameplay usable and retry on the next gesture.
        return;
      }
      this.opened();
      this.sync();
      return;
    }
    const ctx = this.bus.context;
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
  }

  private stopPreview(): void {
    this.preview?.disconnect();
    this.preview = null;
  }

  /** Preview only the SFX level while the underlying game and radio stay quiet. */
  test(): string {
    if (!this.settings.sound) return 'Sound off';
    if (!this.settings.sfxVol) return 'Raise SFX';
    this.activate();
    const ctx = this.bus.context;
    if (!ctx || ctx.state === 'closed') return 'Unavailable';
    this.stopPreview();
    const tone = ctx.createOscillator();
    const level = (this.preview = ctx.createGain());
    const t = ctx.currentTime;
    tone.frequency.setValueAtTime(523.25, t);
    tone.frequency.setValueAtTime(783.99, t + 0.16);
    level.gain.setValueAtTime(0, t);
    level.gain.linearRampToValueAtTime(0.12 * this.settings.sfxVol, t + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, t + 0.57);
    tone.connect(level).connect(ctx.destination);
    tone.onended = () => {
      if (this.preview === level) this.stopPreview();
    };
    tone.start(t);
    tone.stop(t + 0.6);
    return ctx.state === 'running' ? 'Playing…' : 'Tap again';
  }
}
