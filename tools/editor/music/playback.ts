import { suspendWhenHidden } from '../../../src/audio/lifecycle';
import { ProceduralMusicEngine } from '../../../src/audio/musicEngine';
import type { MusicDef } from '../../../src/audio/musicTypes';

/** A scene owns its audio clock. Suspending the context freezes queued voices as well as the scheduler. */
export class SceneMusic {
  private readonly context = new AudioContext();
  private readonly engine: ProceduralMusicEngine;
  private paused = false;
  private readonly unbind: () => void;

  constructor(track: MusicDef) {
    const c = this.context;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 6;
    limiter.connect(c.destination);
    this.engine = new ProceduralMusicEngine(c, limiter, () => track, 0.6, 0.15);
    this.unbind = suspendWhenHidden(c, () => !this.paused);
  }
  pause(paused: boolean) {
    this.paused = paused;
    return paused ? this.context.suspend() : this.context.resume();
  }
  dispose() {
    this.unbind();
    this.engine.dispose();
    void this.context.close();
  }
}
