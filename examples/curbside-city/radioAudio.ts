/**
 * Curbside Procedural Radio (All 7 Stations / 28 Tracks), Chase Score, Sirens, Rotor & Scanner Audio
 * (`examples/curbside-city/radioAudio.ts`) — powered by Fresnel Engine's `ProceduralMusicEngine` (`v3.9.0`).
 */
import { ProceduralMusicEngine, type MusicDef } from '../../src/index';

export interface CurbsideStation {
  id: string;
  name: string;
  genre: string;
  tracks: readonly { title: string; artist: string; bpm: number; root: number; scale: 'minor' | 'dorian' | 'phrygian' | 'major' }[];
}

export const CURBSIDE_STATIONS: readonly CurbsideStation[] = [
  {
    id: 'nightdrive', name: 'NIGHTDRIVE FM', genre: 'Synthwave / Outrun',
    tracks: [
      { title: 'Velvet Asphalt', artist: 'K. Mercer', bpm: 112, root: 57, scale: 'minor' },
      { title: 'Midnight Expressway', artist: 'Chrome Static', bpm: 118, root: 60, scale: 'minor' },
      { title: 'Rain on Chrome', artist: 'Neon District', bpm: 106, root: 55, scale: 'dorian' },
      { title: 'Last Bus Downtown', artist: 'Sable Drive', bpm: 116, root: 62, scale: 'minor' },
    ],
  },
  {
    id: 'breakneck', name: 'BREAKNECK 99.1', genre: 'Drum & Bass / Breakbeat',
    tracks: [
      { title: 'Redline Overpass', artist: 'Sub-Zero Crew', bpm: 162, root: 53, scale: 'phrygian' },
      { title: 'Slipstream', artist: 'DJ Kerb', bpm: 168, root: 57, scale: 'minor' },
      { title: 'Three-Star Alley', artist: 'Riot Signal', bpm: 158, root: 55, scale: 'minor' },
      { title: 'Full Lock', artist: 'Apex Drift', bpm: 170, root: 58, scale: 'phrygian' },
    ],
  },
  {
    id: 'lowtide', name: 'LOW TIDE', genre: 'Coastline Chill / Balearic',
    tracks: [
      { title: 'Marina Dusk', artist: 'Pier 9', bpm: 94, root: 60, scale: 'major' },
      { title: 'Salt Spray', artist: 'Low Key Trio', bpm: 98, root: 62, scale: 'dorian' },
      { title: 'Pelican Drift', artist: 'Boardwalk', bpm: 90, root: 57, scale: 'major' },
      { title: 'Lighthouse Beam', artist: 'Calm Harbour', bpm: 96, root: 55, scale: 'major' },
    ],
  },
  {
    id: 'sideways808', name: 'SIDEWAYS 808', genre: 'Boom-Bap / Street Hip-Hop',
    tracks: [
      { title: 'Neon Mile Walk', artist: 'Vipers Click', bpm: 92, root: 50, scale: 'minor' },
      { title: 'Boombox Corner', artist: 'Lil’ Concrete', bpm: 88, root: 55, scale: 'phrygian' },
      { title: 'Kerb Check', artist: '808 Taxi', bpm: 96, root: 53, scale: 'minor' },
      { title: 'Night Shift Flow', artist: 'Docks Syndicate', bpm: 90, root: 57, scale: 'dorian' },
    ],
  },
  {
    id: 'getaway', name: 'GETAWAY 104.3', genre: 'Funk / Chase Rock',
    tracks: [
      { title: 'Hotwire Boogie', artist: 'The Resprays', bpm: 126, root: 57, scale: 'dorian' },
      { title: 'Bumper to Bumper', artist: 'Tarmac Brass', bpm: 132, root: 52, scale: 'minor' },
      { title: 'Payphone Blues', artist: 'Doreen & The Chimes', bpm: 120, root: 55, scale: 'dorian' },
      { title: 'No Kerb No Curbside', artist: 'The Loud Ones', bpm: 136, root: 57, scale: 'minor' },
    ],
  },
  {
    id: 'dubwise', name: 'DUBWISE 88.8', genre: 'Roots Dub / Reggae',
    tracks: [
      { title: 'Rustwater Skank', artist: 'King Pier', bpm: 84, root: 55, scale: 'minor' },
      { title: 'Echo Dock', artist: 'Tape Delay Sound', bpm: 80, root: 57, scale: 'dorian' },
      { title: 'Harbour Fog', artist: 'Rico Dub', bpm: 86, root: 53, scale: 'minor' },
      { title: 'Heavy Bassline', artist: 'Channel Dub', bpm: 82, root: 50, scale: 'minor' },
    ],
  },
  {
    id: 'insertcoin', name: 'INSERT COIN', genre: 'Chiptune / Arcade Electro',
    tracks: [
      { title: 'Chaos Run 1989', artist: '8-Bit Arcade', bpm: 142, root: 60, scale: 'minor' },
      { title: 'Turbo Token', artist: 'Bitshift', bpm: 148, root: 62, scale: 'major' },
      { title: 'High Score Alley', artist: 'Pixel Patrol', bpm: 138, root: 57, scale: 'minor' },
      { title: 'Continue? 9..8..7', artist: 'Laser Coin', bpm: 145, root: 64, scale: 'phrygian' },
    ],
  },
];

export function buildMusicDef(stationIdx: number, trackIdx: number, chaseBoost = false): MusicDef {
  const st = CURBSIDE_STATIONS[stationIdx % CURBSIDE_STATIONS.length];
  const tr = st.tracks[trackIdx % st.tracks.length];
  const isMinor = tr.scale === 'minor' || tr.scale === 'phrygian';
  const notes = isMinor
    ? [['A2', 'C3', 'E3', 'A3'], ['F2', 'A2', 'C3', 'F3'], ['G2', 'B2', 'D3', 'G3'], ['E2', 'G2', 'B2', 'E3']]
    : [['C3', 'E3', 'G3', 'B3'], ['A2', 'C3', 'E3', 'G3'], ['F2', 'A2', 'C3', 'E3'], ['G2', 'B2', 'D3', 'F3']];
  const bass = isMinor ? ['A1', 'F1', 'G1', 'E1'] : ['C2', 'A1', 'F1', 'G1'];

  const bpm = chaseBoost ? Math.max(146, tr.bpm + 24) : tr.bpm;
  const kickPat = st.id === 'breakneck' || chaseBoost ? 'x..x..x...x..x..' : st.id === 'dubwise' ? '....x.......x...' : 'x...x...x...x...';
  const snarePat = st.id === 'sideways808' ? '....x.......x..x' : '....x.......x...';
  const hatPat = st.id === 'lowtide' ? '..x...x...x...x.' : 'x.x.x.x.x.x.x.x.';

  // One bar per chord: barSteps 16ths at `bpm` quarter-notes -> 4 beats per chord.
  const barSec = (4 * 60) / bpm;
  return {
    id: `${st.id}-${trackIdx}${chaseBoost ? '-chase' : ''}`,
    name: `${st.name} — ${tr.title}`,
    use: chaseBoost ? 'tension' : 'day',
    chords: notes.map((c, i) => ({ notes: c.join(' '), bass: bass[i] })),
    order: 'cycle',
    chordMin: barSec,
    chordMax: barSec,
    pulseRate: bpm,
    barSteps: 16,
    swell: 0.35,
    release: 0.8,
    pad: 0.2,
    padTone: st.id === 'insertcoin' ? 'glass' : st.id === 'lowtide' ? 'soft' : 'warm',
    brightness: st.id === 'insertcoin' ? 0.85 : 0.65,
    bass: 0.28,
    bells: 0,
    bellTone: 'glass',
    pulse: 0,
    arp: 0.16,
    arpTone: st.id === 'insertcoin' ? 'square' : 'pluck',
    arpMode: st.id === 'breakneck' ? 'updown' : 'up',
    arpRate: '8ths',
    drums: 1,
    drumsIn: 0,
    drumTracks: [
      { sound: 'kick', steps: kickPat, level: 0.55 },
      { sound: 'snare', steps: snarePat, level: 0.42 },
      { sound: 'hat', steps: hatPat, level: 0.22 },
    ],
    air: 0,
    echo: st.id === 'dubwise' ? 0.55 : 0.26,
    space: st.id === 'lowtide' ? 0.45 : 0.22,
    level: 1,
  };
}

/** Complete Curbside Radio + Doppler Police Sirens + Heli Rotor + Scanner Audio Manager. */
export class CurbsideAudioController {
  private ctx: AudioContext | null = null;
  private music: ProceduralMusicEngine | null = null;
  private masterGain: GainNode | null = null;
  private musicGainNode: GainNode | null = null;
  private sfxGainNode: GainNode | null = null;

  // Live continuous siren & helicopter rotor oscillators
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private rotorOsc: OscillatorNode | null = null;
  private rotorGain: GainNode | null = null;

  stationIndex = 0; // 0..6, 7 = OFF
  trackIndex = 0;
  musicVolume = 0.42;
  sfxVolume = 0.65;
  muted = true;
  /** False while recorded sirens and rotors play instead of these. */
  synthSirens = true;
  private inChaseScore = false;
  private sirenPhase = 0;

  // Share the game's gesture-unlocked context, including its visibility and map teardown lifecycle.
  private ensureStarted(context: AudioContext): void {
    if (!this.ctx) {
      this.ctx = context;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;
      this.masterGain.connect(this.ctx.destination);

      this.musicGainNode = this.ctx.createGain();
      this.musicGainNode.gain.value = this.musicVolume;
      this.musicGainNode.connect(this.masterGain);

      this.sfxGainNode = this.ctx.createGain();
      this.sfxGainNode.gain.value = this.sfxVolume;
      this.sfxGainNode.connect(this.masterGain);

      // Continuous police siren osc (silent unless heat >= 1)
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'sawtooth';
      const sirenFilter = this.ctx.createBiquadFilter();
      sirenFilter.type = 'bandpass';
      sirenFilter.frequency.value = 980;
      sirenFilter.Q.value = 2.4;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(sirenFilter);
      sirenFilter.connect(this.sirenGain);
      this.sirenGain.connect(this.sfxGainNode);
      this.sirenOsc.start();

      // Continuous helicopter rotor thump (silent unless heli active)
      this.rotorOsc = this.ctx.createOscillator();
      this.rotorOsc.type = 'triangle';
      this.rotorOsc.frequency.value = 34;
      this.rotorGain = this.ctx.createGain();
      this.rotorGain.gain.value = 0;
      this.rotorOsc.connect(this.rotorGain);
      this.rotorGain.connect(this.sfxGainNode);
      this.rotorOsc.start();
    }
  }

  setPlayback(context: AudioContext | null): void {
    if (this.muted === !context) return;
    if (context) this.ensureStarted(context);
    this.muted = !context;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(context ? 0.85 : 0, this.ctx.currentTime, 0.06);
    }
    if (context) this.startCurrentStation();
    else {
      // Finish the fade with the master so a quick resume cannot bring back the previous track.
      this.music?.stop(0.08);
      this.music = null;
    }
  }

  setVolumes(musicVol: number, sfxVol: number): void {
    this.musicVolume = Math.max(0, Math.min(1, musicVol));
    this.sfxVolume = Math.max(0, Math.min(1, sfxVol));
    if (this.musicGainNode && this.ctx) {
      this.musicGainNode.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.05);
    }
    if (this.sfxGainNode && this.ctx) {
      this.sfxGainNode.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.05);
    }
  }

  getStationLabel(): string {
    if (this.stationIndex >= CURBSIDE_STATIONS.length) return 'RADIO OFF';
    return CURBSIDE_STATIONS[this.stationIndex].name;
  }

  getNowPlaying(): { station: string; title: string; artist: string } | null {
    if (this.stationIndex >= CURBSIDE_STATIONS.length) return null;
    const st = CURBSIDE_STATIONS[this.stationIndex];
    const tr = st.tracks[this.trackIndex % st.tracks.length];
    return { station: st.name, title: tr.title, artist: tr.artist };
  }

  cycleStation(): { station: string; title: string; artist: string } | null {
    this.stationIndex = (this.stationIndex + 1) % (CURBSIDE_STATIONS.length + 1);
    this.trackIndex = (this.trackIndex + 1) % 4;
    if (!this.muted) this.startCurrentStation();
    return this.getNowPlaying();
  }

  private startCurrentStation(): void {
    if (!this.ctx || !this.musicGainNode) return;
    this.music?.stop();
    this.music = null;
    if (this.stationIndex >= CURBSIDE_STATIONS.length) return;
    const def = buildMusicDef(this.stationIndex, this.trackIndex, this.inChaseScore);
    // The engine schedules itself on the audio clock from construction (autoTick); it reads its mood lazily.
    this.music = new ProceduralMusicEngine(this.ctx, this.musicGainNode, () => def, 1, 0.6);
  }

  /** Update spatial Doppler sirens, heli rotor, and automatic 3★+ Chase Score intensity! */
  update(dt: number, stars: number, nearestCopDist: number, heliActive: boolean): void {
    if (!this.ctx || this.muted) return;
    const wantChase = stars >= 3;
    if (wantChase !== this.inChaseScore) {
      this.inChaseScore = wantChase;
      this.startCurrentStation();
    }

    const now = this.ctx.currentTime;
    if (this.sirenOsc && this.sirenGain) {
      if (this.synthSirens && stars >= 1 && nearestCopDist < 120) {
        this.sirenPhase += dt * (stars >= 3 ? 3.4 : 1.8);
        const wail = stars >= 3
          ? 640 + Math.abs(Math.sin(this.sirenPhase * Math.PI)) * 520
          : 580 + Math.sin(this.sirenPhase * Math.PI) * 260;
        const att = Math.max(0, 1 - nearestCopDist / 120);
        this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.03);
        this.sirenGain.gain.setTargetAtTime(att * att * 0.14, now, 0.06);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.1);
      }
    }

    if (this.rotorOsc && this.rotorGain) {
      if (this.synthSirens && heliActive) {
        const thump = 28 + Math.sin(now * 42) * 8;
        this.rotorOsc.frequency.setTargetAtTime(thump, now, 0.02);
        this.rotorGain.gain.setTargetAtTime(0.11, now, 0.12);
      } else {
        this.rotorGain.gain.setTargetAtTime(0, now, 0.15);
      }
    }
  }

  /** Play Police Scanner squelch + roger pip. */
  playScannerPip(): void {
    if (!this.ctx || !this.sfxGainNode || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.setValueAtTime(1120, now + 0.055);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(this.sfxGainNode);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** Play Ice Cream Van chime jingle (for Borrowed Blues / Doreen!). */
  playIceCreamChime(): void {
    if (!this.ctx || !this.sfxGainNode || this.muted) return;
    const notes = [523.25, 659.25, 783.99, 659.25, 880, 783.99];
    const now = this.ctx.currentTime;
    notes.forEach((f, idx) => {
      const o = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.11, now + idx * 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.13);
      o.connect(g);
      g.connect(this.sfxGainNode!);
      o.start(now + idx * 0.14);
      o.stop(now + idx * 0.14 + 0.14);
    });
  }

  /** Play musical sting ('pass' | 'fail' | 'stamp' | 'wasted' | 'countdown' | 'go'). */
  playSting(kind: 'pass' | 'fail' | 'stamp' | 'wasted' | 'countdown' | 'go'): void {
    if (!this.ctx || !this.sfxGainNode || this.muted) return;
    const seqs: Record<typeof kind, number[]> = {
      pass: [440, 554.37, 659.25, 880],
      fail: [311.13, 277.18, 220],
      stamp: [523.25, 783.99, 1046.5],
      wasted: [220, 196, 164.81, 130.81],
      countdown: [523.25],
      go: [783.99, 1046.5],
    };
    const freqs = seqs[kind];
    const now = this.ctx.currentTime;
    freqs.forEach((f, i) => {
      const o = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      o.type = kind === 'wasted' ? 'sawtooth' : 'triangle';
      o.frequency.value = f;
      const t0 = now + i * 0.1;
      g.gain.setValueAtTime(0.14, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      o.connect(g);
      g.connect(this.sfxGainNode!);
      o.start(t0);
      o.stop(t0 + 0.25);
    });
  }
}
