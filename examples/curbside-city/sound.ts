import type { AudioBus } from '../../src/index';
import type { CurbsideSettings } from './parityUi';
import type { CurbsideAudioController } from './radioAudio';

/** The player's preference, temporary silence and the browser's activation gate are independent. */
export class CurbsideSound {
  private preview: GainNode | null = null;

  constructor(
    private readonly bus: Pick<AudioBus, 'context' | 'isEnabled' | 'toggle' | 'setVolume'> & Partial<Pick<AudioBus, 'prepare'>>,
    private readonly radio: Pick<CurbsideAudioController, 'setVolumes' | 'setPlayback'> & Partial<Pick<CurbsideAudioController, 'setMix' | 'prepare'>>,
    private readonly settings: Pick<CurbsideSettings, 'sound' | 'musicVol' | 'sfxVol' | 'scoreVol' | 'radioVol' | 'pauseMusic'>,
    private readonly paused: () => boolean,
  ) {}

  /**
   * While the game loads: the context, the bus and the music's instruments, so that the player's first touch only has to
   * let them play. Rests between the two.
   */
  *prepare(): Generator<void, void> {
    if (!this.settings.sound) return;
    try {
      const ctx = this.bus.prepare?.();
      yield;
      if (ctx) this.radio.prepare?.(ctx);
    } catch {
      // A browser may deny it before a touch: then it is made in the first one.
    }
  }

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
