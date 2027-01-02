/**
 * Everything musical in Curbside, and the sounds that go with it: the car radio (`music/stations.ts`), the score for
 * when it is off or the player is on foot (`music/places.ts`), the title and menu music, the stings, the synth sirens
 * and rotor that stand in until the recordings load, and the desk they all meet on.
 *
 * One of these can outlive the map it was made on: it keeps its own timer and draws nothing from the world but what
 * `update` tells it, so the music plays on while one place gives way to the next.
 */
import { AdaptiveScore, Mixer, SoundDesk, type MusicDef } from '../../src/index';
import { CarRadio, onAir } from './music/carRadio';
import { AFTER_HOURS, MENU, TITLE, sting, stingDuck, stingGrid, stingSeconds, type StingName } from './music/cues';
import { levelled } from './music/levels';
import { PLACE_THEMES, type ScoreMood, type ScorePlace } from './music/places';
import { ALL_STATIONS, type CurbsideStation, type StationTrack } from './music/stations';
import { MUSIC_DESK, inTunnel } from './soundDesks';

export { ALL_STATIONS, CURBSIDE_STATIONS, REGIONAL_STATIONS, type CurbsideStation } from './music/stations';

/** A station's piece as it is played, `chaseBoost`: with what a chase adds to it. */
export function buildMusicDef(stationIdx: number, trackIdx: number, chaseBoost = false): MusicDef {
  const st = ALL_STATIONS[stationIdx % ALL_STATIONS.length];
  const m = levelled(st.tracks[trackIdx % st.tracks.length].music);
  // The chords on their own as well, for anything that reads a mood and not a score.
  const chords = m.score!.flatMap((part) => part.bars).filter((b) => b.chord).slice(0, 8).map((b) => ({ notes: b.chord!, bass: b.bass }));
  return { ...m, name: `${st.name} — ${m.name}`, chords, ...(chaseBoost ? { use: 'tension', overlays: { ostinato: '1.11.11.1.11.112', ostinatoTone: 'bowed', ostinatoShift: -1, pulse: 0.5 } } : {}) };
}

/** What is going on, for the music. */
export interface MusicScene {
  map: string;
  /** The map's theme in the score. */
  theme: ScorePlace;
  /** Hour of the day, 0 to 24; how dark it is and how hard it rains, 0 to 1. */
  hour: number;
  night: number;
  rain: number;
  /** The car being driven: no roof, m/s, and how much signal there is (0 deep in a tunnel). */
  car: { open: boolean; speed: number; signal: number } | null;
  /** On foot: how far the player's own car is, and to which side (-1 to 1). Its radio plays on for a while. */
  parked: { distance: number; pan: number } | null;
  race: boolean;
  /** A job under way: how far along, 0 to 1. */
  job: number | null;
  /** How much is going on in the street (`CurbsideEvents.intensity`), 0 to 1. */
  event?: number;
  /** The After Hours circuit. */
  afterHours: boolean;
}

/** Volumes apart from the overall music and effects ones; 0.8 is as written. */
export interface MusicMix {
  score: number;
  radio: number;
  /** Music while the game is paused. */
  paused: boolean;
}

const WRITTEN = 0.8;
/** How far the music as a whole comes up for the slider: at its usual 0.42 it sits under the effects. */
const MUSIC = 1.7;
/** Seconds between two looks at the music. */
const STEP = 0.06;
/** The hiss on the air while the city has no power. */
const STATIC_LEVEL = 0.04;
/** Metres and seconds the radio of a car just left is heard for. */
const PARKED_FAR = 26, PARKED_LONG = 40;

/** How tense a moment is, 0 to 1. */
export function tensionOf(stars: number, nearestCop: number, scene: Pick<MusicScene, 'race' | 'job' | 'event'> | null, stir = 0): number {
  const heat = [0, 0.25, 0.45, 0.66, 0.88, 1][Math.max(0, Math.min(5, Math.floor(stars)))];
  const close = stars >= 1 && nearestCop < 45 ? 0.12 * (1 - nearestCop / 45) : 0;
  const race = scene?.race ? 0.62 : 0;
  const job = scene?.job == null ? 0 : 0.22 + 0.36 * Math.max(0, Math.min(1, scene.job));
  const event = 0.5 * Math.max(0, Math.min(1, scene?.event ?? 0));
  return Math.min(1, Math.max(heat + close, race, job, event) + stir);
}

/** The version of a place's theme for this hour and sky. */
export function moodOf(hour: number, night: number, rain: number, was: ScoreMood = 'day'): ScoreMood {
  // Leaving a mood takes a little more than coming to it did, or a passing cloud would keep turning the page.
  if (rain > (was === 'rain' ? 0.12 : 0.3)) return 'rain';
  if (night > (was === 'night' ? 0.72 : 0.85)) return 'night';
  if (night > (was === 'dusk' ? 0.04 : 0.12) || (hour > 17.2 && hour < 20.5) || (hour > 5 && hour < 6.8)) return 'dusk';
  return 'day';
}

/** Curbside's music, sirens, rotor and scanner. */
export class CurbsideAudioController {
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private desk: SoundDesk | null = null;
  private score: AdaptiveScore | null = null;
  private radio: CarRadio | null = null;
  private menu: AdaptiveScore | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private bootTimer: ReturnType<typeof setTimeout> | null = null;
  /** The music on `ctx` has been set going (`prepare` alone doesn't). */
  private started = false;

  // Live continuous siren & helicopter rotor oscillators
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private rotorOsc: OscillatorNode | null = null;
  private rotorGain: GainNode | null = null;
  // Emergency blackout radio static & dying 60 Hz mains hum
  private blackout = false;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private staticGain: GainNode | null = null;
  private staticSrc: AudioBufferSourceNode | null = null;

  /** On the dial; one past the last is OFF. */
  stationIndex = 0;
  /** The player turned the dial (or this is still the station of the place the page opened on). */
  private tuned = false;
  musicVolume = 0.42;
  sfxVolume = 0.65;
  muted = true;
  /** False while recorded sirens and rotors play instead of these. */
  synthSirens = true;
  /** Phones: fewer voices, a shorter hall. */
  lite = false;
  private mix: MusicMix = { score: WRITTEN, radio: WRITTEN, paused: false };
  private menuMode: 'title' | 'pause' | null = null;
  private scene: MusicScene | null = null;
  private mood: ScoreMood = 'day';
  /** The place `mood` was last read in. */
  private place = '';
  private wanting: { mood: ScoreMood; since: number } = { mood: 'day', since: 0 };
  private stars = 0;
  /** In a car at the last update (the scene may be one object the game writes over each frame). */
  private driving = false;
  private stirred = 0;
  private stirUntil = 0;
  private bracedUntil = 0;
  private quietSince = 0;
  /** Until then the run is over (wasted, busted): no tension and no word of the stars. */
  private overUntil = 0;
  /** Audio time the car was left at; -Infinity once its radio is off. */
  private leftAt = -Infinity;
  private sirenPhase = 0;
  /** How often each sting has played. */
  readonly stings: Partial<Record<StingName, number>> = {};

  /** The mixer the music plays through, ahead of the touch that starts it (behind the loading screen). Nothing sounds. */
  prepare(context: AudioContext): void {
    if (this.ctx === context) return;
    this.dispose();
    this.ctx = context;
    this.mixer = new Mixer(context, context.destination, { channels: { score: 0, radio: 0, stings: 0, menu: 0, effects: this.sfxVolume * 0.85 } });
    // Keep a lightweight gain node ready immediately; only build the 2 s static noise buffer if blackout is active.
    this.staticGain = context.createGain();
    this.staticGain.gain.value = 0;
    this.staticGain.connect(this.mixer.channel('effects'));
    if (this.blackout) this.ensureStaticNoise();
    this.applyVolumes(0.01);
    if (this.muted) this.hush(true, 0);
  }

  // Share the game's gesture-unlocked context, splitting heavy synth/score setup off the touch handler.
  private ensureStarted(context: AudioContext): void {
    this.prepare(context);
    if (this.started) return;
    this.started = true;
    // Defer score, radio, menu, oscillators & noise buffers past the first touch so phones never freeze on tap.
    this.bootTimer = setTimeout(() => {
      this.bootTimer = null;
      if (this.ctx !== context || !this.mixer) return;
      const engine = this.lite ? { lite: true, maxVoices: 40 } : { maxVoices: 120 };
      this.score = new AdaptiveScore(context, this.mixer.channel('score'), { engine, stings: this.mixer.channel('stings') });
      this.radio = new CarRadio(context, this.mixer.channel('radio'), engine);
      this.menu = new AdaptiveScore(context, this.mixer.channel('menu'), { engine });

      this.desk = new SoundDesk(this.mixer, {}, MUSIC_DESK, this.lite ? 'low' : 'high');
      this.applyVolumes(0.01);

      this.sirenOsc = context.createOscillator();
      this.sirenOsc.type = 'sawtooth';
      const sirenFilter = context.createBiquadFilter();
      sirenFilter.type = 'bandpass';
      sirenFilter.frequency.value = 980;
      sirenFilter.Q.value = 2.4;
      this.sirenGain = context.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(sirenFilter).connect(this.sirenGain).connect(this.mixer.channel('effects'));
      this.sirenOsc.start();

      this.rotorOsc = context.createOscillator();
      this.rotorOsc.type = 'triangle';
      this.rotorOsc.frequency.value = 34;
      this.rotorGain = context.createGain();
      this.rotorGain.gain.value = 0;
      this.rotorOsc.connect(this.rotorGain).connect(this.mixer.channel('effects'));
      this.rotorOsc.start();

      this.humOsc = context.createOscillator();
      this.humOsc.type = 'sawtooth';
      this.humOsc.frequency.value = 60;
      const humLp = context.createBiquadFilter();
      humLp.type = 'lowpass';
      humLp.frequency.value = 160;
      this.humGain = context.createGain();
      this.humGain.gain.value = 0;
      this.humOsc.connect(humLp).connect(this.humGain).connect(this.mixer.channel('effects'));
      this.humOsc.start();

      if (this.blackout) this.ensureStaticNoise();
      if (this.menuMode) {
        this.menu.play(this.menuMode === 'title' ? levelled(TITLE) : levelled(MENU), 1.6);
      }
      if (this.muted) this.hush(true, 0);
      this.timer = setInterval(() => this.step(), STEP * 1000);
      this.step();
    }, 0);
  }

  private ensureStaticNoise(): void {
    if (this.staticSrc || !this.ctx || !this.mixer) return;
    const context = this.ctx;
    const len = context.sampleRate * 2;
    const nbuf = context.createBuffer(1, len, context.sampleRate);
    const ch = nbuf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = context.createBufferSource();
    src.buffer = nbuf;
    src.loop = true;
    const bp = context.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    bp.Q.value = 1.1;
    if (!this.staticGain) {
      this.staticGain = context.createGain();
      this.staticGain.connect(this.mixer.channel('effects'));
    }
    this.staticGain.gain.value = this.blackout ? STATIC_LEVEL : 0;
    src.connect(bp).connect(this.staticGain);
    src.start();
    this.staticSrc = src;
  }

  /** The run's sound: on this context, or none (paused, sound off). What was playing goes on where it stopped. */
  setPlayback(context: AudioContext | null): void {
    if (context) this.ensureStarted(context);
    if (this.muted === !context) return;
    this.muted = !context;
    // Behind the pause sheet the music goes next door and out; the door opens again as play goes on.
    this.hush(this.muted, this.muted ? 0.4 : 0.18);
    this.setDesk();
    if (context) this.step();
  }

  /** Which of the desk's snapshots goes with what is going on. */
  private setDesk(): void {
    const { desk } = this;
    if (!desk) return;
    const signal = this.scene?.car?.signal ?? 1;
    const to = this.muted ? 'paused' : inTunnel(1 - signal, desk.at === 'tunnel') ? 'tunnel' : '';
    if (to !== desk.at) desk.go(to, to === 'paused' ? 0.35 : desk.at === 'paused' ? 0.5 : 1);
  }

  private hush(on: boolean, time: number): void {
    for (const name of ['score', 'radio', 'stings', 'effects']) this.mixer?.hold(name, 'paused', on ? 1 : 0, time);
  }

  /** The front door's music: on the title, behind the pause sheet (if the player wants it), or none. */
  setMenu(mode: 'title' | 'pause' | null, context: AudioContext | null): void {
    if (mode === 'pause' && !this.mix.paused) mode = null;
    if (!context) mode = null;
    if (context && mode) this.ensureStarted(context);
    if (mode === this.menuMode) return;
    this.menuMode = mode;
    this.menu?.play(mode === 'title' ? levelled(TITLE) : mode === 'pause' ? levelled(MENU) : null, mode ? 1.6 : 0.8);
  }

  setVolumes(musicVol: number, sfxVol: number): void {
    this.musicVolume = Math.max(0, Math.min(1, musicVol));
    this.sfxVolume = Math.max(0, Math.min(1, sfxVol));
    this.applyVolumes(0.15);
  }

  setMix(mix: MusicMix): void {
    this.mix = { ...mix };
    this.applyVolumes(0.15);
  }

  private applyVolumes(fade: number): void {
    const { mixer, desk } = this;
    if (!mixer) return;
    const music = this.musicVolume * MUSIC;
    const volumes: Record<string, number> = {
      score: (music * this.mix.score) / WRITTEN,
      radio: (music * this.mix.radio) / WRITTEN,
      menu: music,
      // Stings answer what the player did: they go with whichever is louder.
      stings: (music * Math.max(this.mix.score, this.mix.radio)) / WRITTEN,
      effects: this.sfxVolume * 0.85,
    };
    for (const [name, volume] of Object.entries(volumes)) mixer.setVolume(name, volume, fade);
    // The desk has them too, or it would set them back.
    desk?.edit({ strips: Object.fromEntries(Object.entries(volumes).map(([name, volume]) => [name, { volume }])) });
  }

  getStationLabel(): string {
    return ALL_STATIONS[this.stationIndex]?.name ?? 'RADIO OFF';
  }

  /** The station and song: what the set plays, or what is on there now. */
  getNowPlaying(): { station: string; title: string; artist: string } | null {
    const st = ALL_STATIONS[this.stationIndex];
    if (!st) return null;
    const tr: StationTrack = (this.radioOn && this.radio?.trackOn(st)) || onAir(st, Date.now() / 1000).track;
    return { station: st.name, title: tr.title, artist: tr.artist };
  }

  cycleStation(): { station: string; title: string; artist: string } | null {
    this.tuned = true;
    this.stationIndex = (this.stationIndex + 1) % (ALL_STATIONS.length + 1);
    if (!this.muted) this.step();
    return this.getNowPlaying();
  }

  /** The dial, to keep with the player's settings: a station's id, or `off`; null while it follows the place. */
  get dial(): string | null {
    return this.tuned ? (this.station?.id ?? 'off') : null;
  }

  /** The dial as the player left it. */
  restoreDial(dial: string | undefined): void {
    const at = dial === 'off' ? ALL_STATIONS.length : ALL_STATIONS.findIndex((s) => s.id === dial);
    if (at < 0) return;
    this.tuned = true;
    this.stationIndex = at;
  }

  /** The local station, until the player has turned the dial. */
  localStation(map: string): void {
    const home = ALL_STATIONS.findIndex((s) => s.home === map);
    if (!this.tuned && home >= 0) this.stationIndex = home;
  }

  private get station(): CurbsideStation | null {
    return ALL_STATIONS[this.stationIndex] ?? null;
  }
  /** Can the radio be heard: in the car, or walking away from it? */
  private get radioOn(): boolean {
    const s = this.scene;
    return this.menuMode !== 'title' && !!this.station && !!s && !s.afterHours && this.mix.radio > 0 && (!!s.car || (this.ctx?.currentTime ?? 0) - this.leftAt < PARKED_LONG);
  }

  /** Something happened: `amount` more tension for a while. */
  stir(amount: number, seconds: number): void {
    const t = this.ctx?.currentTime ?? 0;
    this.stirred = t < this.stirUntil ? Math.max(this.stirred, amount) : amount;
    this.stirUntil = Math.max(this.stirUntil, t + seconds);
  }

  /** The page will be busy (a map loading): write this many seconds of music ahead, so that it plays on meanwhile. */
  brace(seconds = 10): void {
    if (!this.ctx) return;
    this.bracedUntil = this.ctx.currentTime + seconds;
    for (const m of [this.score, this.radio, this.menu]) if (m) m.lookahead = seconds;
    this.step();
  }

  /** Make room for speech, the scanner or a blast. */
  makeRoom(by: 'voice' | 'scanner' | 'blast', seconds: number, strength = 1): void {
    const m = this.mixer;
    if (!m || this.muted) return;
    const depth = (by === 'voice' ? 0.5 : by === 'scanner' ? 0.6 : 0.65) * Math.min(1, strength);
    for (const name of ['score', 'radio', 'stings']) m.duck(name, depth, seconds, by === 'blast' ? 1.4 : 0.7, by === 'blast' ? 0.02 : 0.12);
  }

  private step(): void {
    const { ctx, score, radio, menu, mixer } = this;
    if (!ctx || !score || !radio || !menu || !mixer) return;
    const t = ctx.currentTime;
    if (this.bracedUntil && t > this.bracedUntil) {
      this.bracedUntil = 0;
      for (const m of [score, radio, menu]) m.lookahead = 1.2;
    }
    menu.step();
    this.setDesk();
    this.desk?.step(STEP);
    // Paused: nothing more is written, and it goes on from the same bar afterwards.
    if (this.muted) return;
    const s = this.scene;
    const radioOn = this.radioOn && !this.blackout;
    if (s) {
      const mood = moodOf(s.hour, s.night, s.rain, this.mood);
      if (mood !== this.wanting.mood) this.wanting = { mood, since: t };
      // A few seconds to be sure of the sky, but not on arriving somewhere.
      if (mood !== this.mood && (s.map !== this.place || t - this.wanting.since > 5)) this.mood = mood;
      this.place = s.map;
      radio.setCabin({ outside: s.car ? 0 : 1, distance: s.parked?.distance ?? 0, pan: s.parked?.pan ?? 0, open: !!s.car?.open, speed: s.car?.speed ?? 0, signal: s.car?.signal ?? 1 });
    }
    radio.tune(radioOn ? this.station : null);
    // The score stands aside for the radio, and stops costing anything once it has.
    mixer.hold('score', 'radio', radioOn || this.blackout ? 1 : 0, radioOn || this.blackout ? 0.5 : 2);
    if (!radioOn) this.quietSince = t;
    const wanted = !s || this.menuMode === 'title' || (radioOn && (!score.piece || t - this.quietSince > 2.5)) || this.musicVolume === 0 || this.mix.score === 0 ? null : levelled(s.afterHours ? AFTER_HOURS : PLACE_THEMES[s.theme][this.mood]);
    if (wanted !== score.piece) score.play(wanted, wanted ? 1.6 : 0.6);
    score.step();
    radio.step();
  }

  /** Update spatial Doppler sirens, heli rotor, and what the music follows. */
  update(dt: number, stars: number, nearestCopDist: number, heliActive: boolean, scene: MusicScene | null = null): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (scene) {
      if (scene.car || !scene.parked || scene.parked.distance > PARKED_FAR) this.leftAt = -Infinity;
      else if (this.driving) this.leftAt = now;
      this.driving = !!scene.car;
      this.scene = scene;
    }
    const over = now < this.overUntil;
    const tension = over ? 0 : tensionOf(stars, nearestCopDist, this.scene, now < this.stirUntil ? this.stirred : 0);
    this.score?.setTension(tension);
    this.radio?.setTension(tension);
    if (!over && stars > this.stars && stars >= 2) this.playSting('heat');
    else if (!over && stars === 0 && this.stars >= 2) this.playSting('clear');
    this.stars = stars;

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

  /** Blackout audio mode: dips radio to filtered emergency static & winds down the 60 Hz city hum. */
  setBlackout(active: boolean): void {
    if (this.blackout === active) return;
    this.blackout = active;
    if (!this.ctx || !this.mixer) return;
    const now = this.ctx.currentTime;
    if (this.humGain && this.humOsc) {
      if (active) {
        this.humOsc.frequency.setValueAtTime(60, now);
        this.humOsc.frequency.exponentialRampToValueAtTime(22, now + 2.2);
        this.humGain.gain.setValueAtTime(0.09, now);
        this.humGain.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
      } else {
        this.humOsc.frequency.setValueAtTime(28, now);
        this.humOsc.frequency.exponentialRampToValueAtTime(60, now + 1.2);
        this.humGain.gain.setValueAtTime(0.05, now);
        this.humGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
      }
    }
    if (active) this.ensureStaticNoise();
    if (this.staticGain) {
      this.staticGain.gain.setTargetAtTime(active ? STATIC_LEVEL : 0, now, 0.35);
    }
  }

  /** Synthesized spatial transformer bang + electrical arc crackle (works even without sound pack). */
  playTransformerBang(): void {
    if (!this.ctx || !this.mixer || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.45);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(g).connect(this.mixer.channel('effects'));
    osc.start(now);
    osc.stop(now + 0.55);

    const len = Math.floor(this.ctx.sampleRate * 0.28);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    const n = this.ctx.createBufferSource();
    n.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 1400;
    hp.Q.value = 0.9;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.22;
    n.connect(hp).connect(ng).connect(this.mixer.channel('effects'));
    n.start(now);
  }

  /** Play Police Scanner squelch + roger pip. */
  playScannerPip(): void {
    if (!this.ctx || !this.mixer || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.setValueAtTime(1120, now + 0.055);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(this.mixer.channel('effects'));
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** Play Ice Cream Van chime jingle (for Borrowed Blues / Doreen!). */
  playIceCreamChime(): void {
    if (!this.ctx || !this.mixer || this.muted) return;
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
      g.connect(this.mixer!.channel('effects'));
      o.start(now + idx * 0.14);
      o.stop(now + idx * 0.14 + 0.14);
    });
  }

  /** A sting over whatever is playing, in its key and on its beat. */
  playSting(kind: StingName): void {
    const { ctx, mixer, score } = this;
    // (The town goes about its business behind the title too, and is not heard over it.)
    if (!ctx || !mixer || !score || this.muted || this.musicVolume === 0 || this.menuMode === 'title') return;
    this.stings[kind] = (this.stings[kind] ?? 0) + 1;
    const host = this.radioOn ? this.radio!.host : null;
    let made: MusicDef | null = null;
    const at = score.sting((key, bpm) => levelled((made = sting(kind, key, bpm)), `sting-${kind}`), stingGrid(kind), host);
    const depth = stingDuck(kind);
    if (depth > 0) for (const name of ['score', 'radio']) mixer.duck(name, depth, at - ctx.currentTime + stingSeconds(kind, made!) * 0.8, 1.2, 0.15);
    if (kind === 'wasted' || kind === 'busted') {
      this.overUntil = ctx.currentTime + 6;
      this.stirUntil = 0;
      // The game stands still behind the card and sends no word of the tension until it is over.
      score.release();
      this.radio?.setTension(0);
    } else if (kind === 'event') this.stir(0.3, 14);
    else if (kind === 'nearmiss') this.stir(0.16, 5);
  }

  /** What the tools and tests look at. */
  get playing(): { score: string | null; radio: string | null; menu: string | null; stage: number; voices: number } {
    return {
      score: this.score?.playing?.id ?? null, radio: this.radio?.host?.def.id ?? null, menu: this.menu?.playing?.id ?? null,
      stage: this.score?.stage ?? 0, voices: (this.score?.voices ?? 0) + (this.radio?.voices ?? 0) + (this.menu?.voices ?? 0),
    };
  }

  dispose(): void {
    if (this.bootTimer !== null) clearTimeout(this.bootTimer);
    this.bootTimer = null;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const o of [this.sirenOsc, this.rotorOsc, this.humOsc, this.staticSrc]) {
      try { o?.stop(); } catch { /* its context is gone */ }
      o?.disconnect();
    }
    for (const m of [this.score, this.radio, this.menu, this.desk, this.mixer]) m?.dispose();
    this.desk = null;
    this.sirenOsc = this.rotorOsc = this.humOsc = this.staticSrc = null;
    this.sirenGain = this.rotorGain = this.humGain = this.staticGain = null;
    this.score = this.menu = null;
    this.radio = null;
    this.mixer = null;
    this.ctx = null;
    this.started = false;
    this.menuMode = null;
  }
}
