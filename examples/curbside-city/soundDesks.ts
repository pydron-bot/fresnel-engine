/**
 * Curbside's sound as a desk (`SoundDesk`): the usual one, one in a tunnel and one behind the pause sheet. The music has its own
 * desk, which plays on from one place to the next (`radioAudio.ts`); the street's belongs to its place.
 */
import { Mixer, SOUND_CHAINS, SoundDesk, type DeskState } from '../../src/index';

/** In from here, 0 outside to 1 deep under the hill, and out again from a little less: a car that waits in the mouth doesn't go to and fro. */
export const inTunnel = (depth: number, was: boolean): boolean => depth > (was ? 0.12 : 0.3);

export const MUSIC_DESK: Record<string, DeskState> = {
  /** What is left of the station comes out of a worn little speaker. */
  tunnel: { strips: { radio: { rack: SOUND_CHAINS.radio } } },
  paused: { strips: { score: { rack: SOUND_CHAINS.nextRoom }, radio: { rack: SOUND_CHAINS.nextRoom } } },
};

/** Only what comes back from the walls: the street itself goes on past the desk, as it is. */
const STREET_DESK: Record<string, DeskState> = {
  tunnel: { strips: { walls: { volume: 0.36, rack: SOUND_CHAINS.tunnel.map((e) => (e.effect === 'reverb' ? { ...e, settings: { ...e.settings, mix: 1 } } : e)) } } },
};

/** The street in a tunnel. Until the first one it costs nothing, and is not there. */
export class TunnelSound {
  private mixer: Mixer | null = null;
  private desk: SoundDesk | null = null;
  private from: AudioNode | null = null;

  /** Once a frame: `street` is all that is heard there, `depth` 0 outside to 1 deep under the hill. */
  step(dt: number, depth: number, context: AudioContext | null, street: AudioNode | null, low: boolean): void {
    if (this.from && (this.from !== street || this.from.context !== context)) this.dispose();
    if (!this.desk) {
      if (!context || !street || !inTunnel(depth, false)) return;
      this.mixer = new Mixer(context, context.destination, { channels: { walls: 0 } });
      street.connect(this.mixer.channel('walls'));
      this.from = street;
      this.desk = new SoundDesk(this.mixer, {}, STREET_DESK, low ? 'low' : 'high');
    }
    const to = inTunnel(depth, this.desk.at === 'tunnel') ? 'tunnel' : '';
    if (to !== this.desk.at) this.desk.go(to, to ? 0.8 : 1.4);
    this.desk.step(dt);
  }

  /** The snapshot it is at. */
  get at(): string { return this.desk?.at ?? ''; }

  dispose(): void {
    if (this.mixer) this.from?.disconnect(this.mixer.channel('walls'));
    this.desk?.dispose();
    this.mixer?.dispose();
    this.desk = this.mixer = this.from = null;
  }
}
