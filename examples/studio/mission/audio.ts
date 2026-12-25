import type { DirectorPhase, DirectorSound } from '../../../src/experimental/directorSound';
import { ProceduralMusicEngine } from '../../../src/audio/musicEngine';
import { DirectorAudio } from '../director/sound';

/** Director's sound for a game that can be left and taken up again: cues come from a place, a score goes on at a bar. */
export class MissionAudio extends DirectorAudio {
  private master?: AudioNode;
  private pan?: StereoPannerNode;
  private distance?: GainNode;
  private firstBar = 0;

  /** The bar that sounds now, not the one the scheduler has got to. */
  bar(): number {
    if (!this.music || !this.ctx || !this.score) return 0;
    return this.firstBar + Math.floor(Math.max(0, this.music.stepAt(this.ctx.currentTime)) / (this.score.barSteps ?? 16));
  }
  /** Where the cues come from, in metres from the camera. The music stays in the middle. */
  spatial(right: number, forward: number): void {
    const c = this.ctx;
    if (!c || !this.master || !c.createStereoPanner) return;
    if (!this.pan) {
      this.pan = c.createStereoPanner();
      this.distance = c.createGain();
      this.pan.connect(this.distance).connect(this.master);
      this.output = this.pan;
    }
    const r = Math.hypot(right, forward);
    this.pan.pan.setTargetAtTime(right / Math.max(1, r), c.currentTime, 0.03);
    this.distance!.gain.setTargetAtTime(1 / Math.max(1, r / 4), c.currentTime, 0.03);
  }
  override unlock(): void {
    super.unlock();
    this.master ??= this.output;
  }
  /** Start the score here, at its bar and beside the cues' own way out. Director finds it playing and does the rest. */
  override play(sound: DirectorSound, phase: DirectorPhase, seconds: number, startBar = 0): string {
    const c = this.ctx;
    if (c && this.master) {
      if (this.current !== sound) {
        this.stop();
        this.current = sound;
      }
      const score = phase === 'pressure' ? (sound.pressure ?? sound.drive) : sound[phase];
      if (this.score !== score) {
        this.fading?.dispose();
        this.fading = this.music;
        this.fading?.stop(0.35);
        this.score = score;
        this.firstBar = startBar;
        this.music = score && new ProceduralMusicEngine(c, this.master, () => score, this.level, 0.35, true, { startBar });
      }
    }
    return super.play(sound, phase, seconds);
  }
  override dispose(): void {
    super.dispose();
    this.distance?.disconnect();
    this.master?.disconnect();
    this.pan = this.distance = this.master = undefined;
  }
}
