/** Puts it together: the story decides, the sea does what it likes, and everything else follows. */
import * as THREE from 'three/webgpu';
import type { NavCommand } from 'fresnel-engine';
import type { GamePipeline } from 'fresnel-engine/webgpu';
import { Actors } from './actors';
import { Boat } from './boat';
import { Rig } from './camera';
import { Effects } from './effects';
import type { StormFeel } from './feel';
import { Glare } from './flares';
import type { Helm } from './handling';
import type { Controls } from './input';
import type { Kit } from './kit';
import * as L from './layout';
import { Life } from './life';
import type { Cue } from './music';
import { person } from './people';
import { Pilot } from './pilot';
import type { StormRigging } from './rigging';
import type { Saves, Settings } from './save';
import type { Ending } from './script';
import type { GameSound, SoundFrame } from './sound';
import { Story, type Checkpoint, type Hold, type Stage, type StoryEvent } from './story';
import type { Tier } from './tiers';
import type { Ui } from './ui';
import { WIND } from './wind';
import { World } from './world';

export const STEP = 1 / 60;
const STILL: Helm = { throttle: 0, steer: 0, boost: false };
/** Where the boat is put when a checkpoint is taken up again. */
const BERTHS: Partial<Record<Stage, L.Spot>> = {
  ida: L.START, teeth: { x: 190, z: 440 }, home: L.TEETH_LANDING, choice: L.DROP_OFF, light: L.DROP_OFF, wreck: L.DROP_OFF, adrift: L.LIGHT_LANDING, edda: { x: 96, z: -420 },
};
/** The longest she lies at the steps: everybody is off well before. */
const MOOR_SECONDS = 26;
/** The longest she keeps her speed down for somebody who isn't over the side yet. */
const WAIT_SECONDS = 8;
/** How long the last landing is watched before the night fades. */
const LAST_LANDING = 11;
type Mode = 'title' | 'play' | 'choice' | 'ending' | 'results';

export class Game {
  readonly story = new Story((e) => this.hear(e));
  readonly boat: Boat;
  readonly rig = new Rig();
  mode: Mode = 'title';
  paused = false;
  /** Set to let the pilot steer (`?pilot=1`, and the automated session). */
  pilotOn = false;
  /** Optional URL `?hdr=` override (`off` | `soft` | `full` | `1` | `force`). */
  hdrOverride: string | null = null;
  /** Optional opt-in Game Feel helpers (`?feel=1` or per-trick flags; strictly OFF by default). */
  feel: StormFeel | null = null;
  private hasMoved = false;
  private hasBoosted = false;
  private feelSkipPrev = false;
  private readonly actors: Actors;
  rigging: StormRigging | null = null;
  private readonly life: Life;
  private readonly effects: Effects;
  readonly glare: Glare;
  /** Less motion asked for, of the device or by turning the shake off: a glare without its rays and reflections. */
  private calm = false;
  private readonly pilot = new Pilot();
  private simTime = 0;
  private danger = 0;
  private hullWarned = false;
  private last: Checkpoint | null = null;
  /** Something to do in a moment, in seconds of game time. */
  private readonly later: { at: number; do: () => void }[] = [];
  private clock = 0;
  private target: Hold | null = null;
  private readonly ndc = new THREE.Vector3();
  private readonly holdV = new THREE.Vector3();
  /** Seconds left of lying at the steps while people get off. */
  private mooring = 0;
  /** Told, this time, why she doesn't answer the throttle yet. */
  private askedToWait = false;
  private boardedAt = -Infinity;
  /** The weather of the last landing, kept while people get off; the story is already at dawn. */
  private night: World['now'] | null = null;
  /** When a picture was last made. */
  private drawnAt = -Infinity;

  constructor(
    scene: THREE.Scene, readonly pipeline: GamePipeline, private readonly tier: Tier, kit: Kit, readonly world: World, private readonly saves: Saves,
    private readonly controls: Controls, private readonly ui: Ui, private readonly sound: GameSound, base: string, private readonly version: string,
  ) {
    this.boat = new Boat(scene, pipeline, kit, this.world);
    this.actors = new Actors(scene, kit, this.world, this.boat, base, version, tier.name === 'phone');
    this.effects = new Effects(scene, pipeline, tier);
    this.glare = new Glare(pipeline, this.world, tier);
    this.life = new Life(scene, kit, this.world, (x, y, z) => {
      this.effects.splash(x, y, z, 0.88, this.boat.hull.velocity.x * 0.25, this.boat.hull.velocity.z * 0.25);
      if (Math.random() < 0.5) this.sound.splash(0.32, { x, z });
    });
    this.actors.onSplash = (x, y, z, k) => {
      if (k > 0.2) this.effects.splash(x, y, z, 0.12 + k * 0.5);
      if (k > 0.45) this.sound.splash(0.12 + k * 0.2, { x, z });
    };
    this.actors.onDrip = (x, y, z) => this.effects.drip(x, y, z);
    this.world.sky.lightning.onStrike = (s) => this.sound.thunder(s.distance, s.ground);
    this.world.jump(this.story.mood);
    this.boat.place(L.START, 0.5);
    this.boat.present(0, 1, null);
    this.actors.arrange(this.story);
    this.rig.set('title');
    this.settings(saves.settings);
  }

  /** Lazily load and attach `?next=1` ropes & cloth AFTER the boat has been placed at `L.START`. */
  async attachRigging(scene: THREE.Scene): Promise<void> {
    if (!this.world.nextEnabled || this.rigging) return;
    const { StormRigging } = await import('./rigging');
    this.rigging = new StormRigging(scene, this.boat, this.world, this.actors, this.tier.name === 'phone');
  }

  /** The bodies' files, so the first frame has people in it. */
  get peopleReady(): boolean {
    return this.actors.bodies.batchList.every((b) => b.loaded);
  }

  settings(s: Settings): void {
    this.sound.levels(s.music, s.effects);
    this.rig.shakeOn = s.shake;
    this.calm = !s.shake || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.controls.haptics.enabled = s.haptics;
    this.controls.pad.setLeftHanded(s.leftHanded);
    this.ui.settings(s);
  }

  // ---------------------------------------------------------------- the shape of a game
  toTitle(): void {
    this.later.length = 0;
    this.paused = false;
    this.mode = 'title';
    this.ui.scene(false);
    this.sound.pause(false);
    this.sound.hush();
    this.ui.hush();
    this.ui.fade(false);
    this.story.rest();
    this.world.lampOn = true;
    this.world.sea.swell = 0;
    this.life.settle();
    this.world.setWreck(false);
    this.world.jump(this.story.mood);
    this.boat.place(L.START, 0.5);
    this.actors.clear();
    this.mooring = 0;
    this.night = null;
    this.actors.arrange(this.story);
    this.rig.set('title');
    this.sound.score('title', 2);
    this.ui.title({ canContinue: !!this.saves.checkpoint, endings: this.saves.data.endings, version: this.version });
  }

  begin(): void {
    this.sound.start();
    this.prepare();
    this.boat.place(L.START, 0.12);
    this.world.jump(this.story.mood);
    this.story.begin();
    this.rig.set('chase', 3);
  }

  resume(c: Checkpoint | null): void {
    if (!c) return this.begin();
    this.sound.start();
    this.prepare();
    this.last = c;
    // Taken up after an ending, it is the checkpoint again.
    this.saves.keep(c);
    this.world.setWreck(c.stage === 'adrift' || c.stage === 'edda' || c.stage === 'return');
    this.story.resume(c);
    this.world.jump(this.story.mood);
    const berth = c.stage === 'return' ? (c.route === 'light' ? { x: 150, z: -430 } : L.LIGHT_LANDING) : BERTHS[c.stage] ?? L.START;
    const to = this.story.holds[0];
    this.boat.place(berth, c.stage === 'choice' || !to ? 0 : this.faceSea(berth, to));
    this.rig.set(c.stage === 'choice' ? 'ashore' : 'chase');
  }

  /** Point her the way the pilot would go, so nobody starts by looking at a cliff. */
  private faceSea(from: L.Spot, to: L.Spot): number {
    if (from === L.LIGHT_LANDING) return -Math.PI / 2 - 0.5;
    if (from === L.TEETH_LANDING) return 1.35;
    return Math.atan2(to.x - from.x, to.z - from.z);
  }

  private prepare(): void {
    this.life.settle();
    this.actors.clear();
    this.mooring = 0;
    this.night = null;
    this.later.length = 0;
    this.mode = 'play';
    this.ui.scene(false);
    this.paused = false;
    this.danger = 0;
    this.hullWarned = false;
    this.world.lampOn = true;
    this.world.setWreck(false);
    this.world.sea.swell = 0;
    this.sound.pause(false);
    this.sound.hush();
    this.controls.reset();
    this.ui.hush();
    this.ui.fade(false);
    this.ui.show(null);
  }

  choose(route: Ending): void {
    if (this.mode !== 'choice') return;
    this.mode = 'play';
    this.ui.scene(false);
    this.controls.reset();
    this.ui.show(null);
    this.rig.set('chase', 2.4);
    this.story.choose(route);
  }

  pause(on: boolean): void {
    if (this.mode !== 'play' || on === this.paused) return;
    this.paused = on;
    this.controls.reset();
    this.sound.pause(on);
    this.ui.show(on ? 'pause' : null);
  }
  retry(): void {
    this.resume(this.last);
  }

  private sunk(): void {
    this.mode = 'ending';
    this.story.hush();
    this.sound.chime('warn');
    this.ui.notice(this.last ? 'Hull breached — back to checkpoint' : 'Hull breached — starting over', 'bad');
    this.ui.fade(true);
    this.after(1.6, () => {
      this.resume(this.last);
      this.story.hush();
      this.story.say('sunk', true);
    });
  }

  /** The hull as the boat last came in, before the harbour patched it. */
  private landed = 1;

  private finish(ending: Ending): void {
    this.mode = 'ending';
    this.sound.score('dawn', 4);
    this.ui.objective('');
    const both = [...this.story.saved, ...this.story.otherShip];
    // It stays night until the first of them are up on the jetty.
    const dawn = LAST_LANDING;
    this.night = { ...this.world.now };
    this.after(3.2, () => this.ui.scene(true));
    this.after(dawn, () => this.ui.fade(true));
    this.after(dawn + 1.4, () => {
      this.night = null;
      this.world.setWreck(true);
      this.world.jump(this.story.mood);
      this.world.lampOn = ending === 'light';
      this.boat.place(L.DROP_OFF, 0.02);
      this.mooring = 0;
      this.actors.gather(ending === 'light' ? both.filter((id) => id !== 'edda') : both);
      this.rig.set(ending === 'light' ? 'dawnLight' : 'dawn');
      this.ui.fade(false);
    });
    this.after(dawn + (ending === 'light' ? 8.8 : 1.5), () => this.rig.set('dawn'));
    this.after(dawn + (ending === 'light' ? 14.8 : 8.8), () => {
      this.mode = 'results';
      const picked = this.story.otherShip;
      const run = { people: this.story.saved.length, seconds: Math.round(this.story.elapsed) };
      const better = this.saves.finish(ending, run);
      const { endings, best } = this.saves.data;
      this.ui.results({ ending, saved: run.people, picked, seconds: run.seconds, hull: this.landed, best: best[ending], better, both: endings.length === 2 });
    });
  }

  private after(seconds: number, run: () => void): void {
    this.later.push({ at: this.clock + seconds, do: run });
  }

  // ---------------------------------------------------------------- the story's events
  private hear(e: StoryEvent): void {
    switch (e.type) {
      case 'line':
        this.ui.say(e.line, e.seconds);
        this.sound.speak(e.line, e.seconds, this.story.waiting(e.line.who));
        break;
      case 'stage':
        if (e.stage === 'adrift') this.world.sinkWreck();
        if (e.stage === 'choice') this.rig.set('ashore', 2.8);
        this.actors.arrange(this.story);
        this.sound.score(this.cue());
        break;
      case 'objective':
        this.ui.objective(e.text);
        break;
      case 'boarded': {
        this.actors.board(e.id);
        this.boardedAt = this.clock;
        this.ui.notice(`${person(e.id).name.split(' ')[0]} is aboard`, 'good');
        this.sound.chime('aboard');
        this.sound.aboard();
        this.controls.haptics.pulse(0.35, 90);
        break;
      }
      case 'ashore':
        this.actors.ashore(e.ids);
        this.mooring = MOOR_SECONDS;
        this.askedToWait = false;
        this.landed = this.boat.hull.health;
        this.boat.hull.health = 1;
        this.hullWarned = false;
        this.sound.chime('done');
        this.ui.notice(`${e.ids.length} safe ashore`, 'good');
        break;
      case 'picked':
        this.actors.picked(e.id);
        this.sound.chime('checkpoint');
        this.ui.notice(`Nordlys picked up ${person(e.id).name.split(' ')[0]}`, 'plain');
        break;
      case 'choice':
        this.mode = 'choice';
        this.controls.reset();
        this.ui.show('choice');
        break;
      case 'checkpoint':
        this.last = e.data;
        this.saves.keep(e.data);
        if (e.data.stage !== 'ida') this.ui.notice('Progress kept');
        break;
      case 'lamp':
        this.world.lampOn = e.on;
        if (e.on && this.story.stage === 'light') this.sound.chime('done');
        this.sound.score(this.cue());
        break;
      case 'strike':
        this.strikeLight();
        break;
      case 'dolphins':
        this.life.race();
        break;
      case 'flare':
        this.effects.flare(this.world, e.x, e.z);
        this.sound.flare(e);
        this.after(9, () => {
          if (this.story.stage !== 'wreck') return;
          this.effects.flare(this.world, e.x, e.z);
          this.sound.flare(e);
        });
        break;
      case 'rogue':
        this.rogue(e.phase);
        break;
      case 'wreckSinks':
        this.world.sinkWreck();
        this.sound.crunch(9, L.TRAWLER);
        break;
      case 'lanterns':
        this.actors.raiseLanterns(this.tier.name === 'phone' ? 20 : 34);
        this.sound.score('lanterns', 3);
        break;
      case 'edge':
        break;
      case 'end':
        this.finish(e.ending);
        break;
    }
  }

  private strikeLight(): void {
    const cam = this.rig.camera.position, top = this.world.lightAt;
    // Azimuth as the sky measures it: from +x toward +z.
    this.world.sky.lightning.strike(cam, { azimuth: Math.atan2(top.z - cam.z, top.x - cam.x), distance: Math.hypot(top.x - cam.x, top.z - cam.z) });
    this.sound.thunder(260, top);
    this.rig.shake(0.5);
    this.controls.haptics.pulse(0.8, 240);
  }

  private rogue(phase: 'warn' | 'hit' | 'gone'): void {
    if (phase === 'warn') {
      this.sound.chime('warn');
      this.danger = 1;
      this.feel?.rogueWarn();
      return;
    }
    if (phase !== 'hit') return;
    this.danger = 1;
    this.feel?.impact(0.9);
    this.sound.slam(9, L.TRAWLER);
    this.rig.shake(0.8);
    this.controls.haptics.pulse(1, 420);
    const h = this.boat.hull, near = Math.hypot(h.position.x - L.TRAWLER.x, h.position.z - L.TRAWLER.z);
    this.effects.splash(L.TRAWLER.x + 6, 2, L.TRAWLER.z + 4, 2.4);
    if (near > 70) return;
    // Bow into it and she rides over; caught side on, or close to the rock, it hurts.
    const into = -(Math.sin(h.yaw) * WIND.x + Math.cos(h.yaw) * WIND.z);
    const hurt = 0.22 * (1 - Math.max(0, into)) * (near < 26 ? 1.4 : 0.8);
    h.health = Math.max(0, h.health - hurt);
    h.velocity.x += WIND.x * 5 * (1 - into * 0.4);
    h.velocity.z += WIND.z * 5 * (1 - into * 0.4);
    this.effects.splash(h.position.x, h.position.y + 1, h.position.z, 1.8, WIND.x * 6, WIND.z * 6);
    if (hurt > 0.12) this.ui.notice('That one hurt', 'bad');
  }

  private cue(): Cue {
    const s = this.story;
    switch (s.stage) {
      case 'title': return 'title';
      case 'ida': case 'teeth': return 'outbound';
      case 'home': return s.lampOn ? 'outbound' : 'storm';
      case 'choice': return 'search';
      case 'light': case 'wreck': case 'edda': return 'storm';
      case 'adrift': return 'search';
      case 'return': return s.route === 'light' ? 'home' : 'search';
      case 'end': return 'dawn';
    }
  }

  // ---------------------------------------------------------------- time
  /** One step of the world, a sixtieth of a second. */
  fixed(dt: number): void {
    if (this.paused) return;
    this.simTime += dt;
    this.clock += dt;
    const { story, boat, world } = this;
    world.sea.time = this.simTime;
    world.simulate(dt, this.night ?? story.mood);
    // A big set lifts the whole sea for a few seconds before it breaks.
    const rogue = story.rogueIn;
    const swell = rogue !== null && rogue < 3 && rogue > -5 ? 2.1 : 0;
    world.sea.swell += (swell - world.sea.swell) * dt * 0.7;

    const p = boat.hull.position;
    this.target = story.target(p);
    let helm = STILL, hands = false;
    if (this.mode === 'play') {
      const at = { x: p.x, z: p.z, yaw: boat.hull.yaw, speed: boat.hull.speed };
      const goal = this.target ?? story.holds[0] ?? null;
      helm = this.pilotOn ? this.pilot.steer(dt, at, goal, rogue !== null) : this.controls.helm(boat.hull, dt);
      hands = Math.abs(helm.throttle) >= 0.05;
      if (hands) this.hasMoved = true;
      if (helm.boost) this.hasBoosted = true;
      if (this.feel?.flags.kept) {
        this.feel.bufferPower(helm.boost);
        if (!helm.boost && this.feel.consumePower(dt, hands)) helm = { ...helm, boost: true };
      }
      if (story.active && !this.pilotOn && !hands) helm = this.keepStation(helm);
    } else if (this.mode === 'choice' || this.mode === 'results' || this.mode === 'title') helm = { throttle: -Math.max(-1, Math.min(1, boat.hull.speed * 0.4)), steer: 0, boost: false };
    helm = this.minding(dt, helm, hands);
    boat.step(dt, helm, world.now.sea, this.contacts, world.wreckGone < 0.3);
    if (this.mode === 'play' || this.mode === 'choice') {
      story.update(dt, { x: p.x, z: p.z, speed: boat.hull.speed, yaw: boat.hull.yaw });
      story.reveal((h) => world.beamOn(h.x, h.z));
    }
    this.danger = Math.max(0, this.danger - dt * 0.12);
    if (this.mode === 'play') {
      if (boat.hull.health < 0.35 && !this.hullWarned) {
        this.hullWarned = true;
        story.say('hullLow', true);
        this.sound.chime('warn');
      }
      if (boat.hull.health <= 0) this.sunk();
    }
    for (let i = 0; i < this.later.length; i++) {
      if (this.later[i].at > this.clock) continue;
      const [job] = this.later.splice(i--, 1);
      job.do();
      if (!this.later.length) break;
    }
  }

  /** People half out of the water, or on the steps: she waits for them, and lies where they can get off. */
  private minding(dt: number, helm: Helm, hands: boolean): Helm {
    const { story, actors } = this, { hull } = this.boat, { boarding } = actors;
    // With nobody looking there is nothing to wait for.
    if (this.clock - this.drawnAt > 0.5) return helm;
    const drop = this.mode === 'play' && !this.pilotOn && story.active?.kind === 'drop' && Math.abs(hull.speed) < 2.4 && !hands;
    this.mooring = Math.max(0, this.mooring - dt);
    if (this.mooring > 0 && !boarding.leaving) this.mooring = 0;
    if (this.mooring > 0 || drop) {
      if (this.mode === 'play' && hands && !this.pilotOn && !this.askedToWait) {
        this.askedToWait = true;
        this.ui.notice('Wait until everyone is off');
      }
      if (this.boat.moor(dt, boarding.berth({ x: hull.position.x, z: hull.position.z, yaw: hull.yaw }))) boarding.berthed = true;
      return STILL;
    }
    this.boat.castOff();
    boarding.castOff();
    const most = this.mode === 'play' && this.clock - this.boardedAt < WAIT_SECONDS ? boarding.throttle(story.rogueIn !== null) : 1;
    if (most < 1) return { ...helm, throttle: Math.min(most, helm.throttle), boost: false };
    return helm;
  }

  /** Hands off beside somebody: the crew hold her there against the drift. */
  private keepStation(helm: Helm): Helm {
    return { ...helm, throttle: Math.max(-0.7, Math.min(0.7, -this.boat.hull.speed * 0.5)) };
  }

  private readonly contacts = {
    slam: (speed: number, x: number, z: number): void => {
      if (speed < 1.6) return;
      const k = Math.min(1.7, speed / 5);
      this.effects.splash(x, this.boat.hull.position.y + 0.2, z, k, this.boat.hull.velocity.x, this.boat.hull.velocity.z);
      this.world.foam.splash(x, z, 1.6 + k * 1.6, Math.min(1, k));
      this.sound.slam(speed);
      if (this.mode !== 'play') return;
      this.rig.shake(Math.min(0.55, speed * 0.055));
      if (speed > 3) this.controls.haptics.pulse(Math.min(0.8, speed * 0.09), 60);
    },
    hit: (speed: number): void => {
      if (this.mode !== 'play') return;
      this.sound.crunch(speed);
      this.rig.shake(Math.min(0.9, 0.2 + speed * 0.08));
      this.controls.haptics.pulse(Math.min(1, 0.3 + speed * 0.1), 130);
      this.danger = Math.min(1, this.danger + 0.4);
      if (speed > 2.6) {
        this.feel?.impact(Math.min(1, (speed - 2.0) / 5));
        this.ui.notice('Hull hit', 'bad');
      }
      else if (!this.story.talking) this.story.say('bump');
    },
  };

  /** Play on without drawing: how the automated session gets through a night in a minute. */
  advance(seconds: number): void {
    for (let t = 0; t < seconds; t += STEP) this.fixed(STEP);
  }

  /** Everything in its place for a picture: all of `render` but the picture (also for the warm-up before the first one). */
  prepareFrame(dt: number, alpha: number, width: number, height: number): void {
    const { world, boat, story, rig } = this;
    this.drawnAt = this.clock;
    // The sea is drawn at the same moment as the boat: between the last two steps.
    world.sea.time = this.simTime - STEP * (1 - alpha);
    const looking = this.mode === 'play' ? this.target : null;
    const pDt = this.feel?.flags.hitPause ? this.feel.takePresentationDt(dt) : dt;
    boat.present(pDt, alpha, looking);
    rig.update(pDt, width / Math.max(1, height), boat, world, story.active ?? (looking && looking.kind === 'pickup' ? looking : null));
    world.present(dt, rig.camera, boat.hull.renderPosition);
    const hp = this.hdrOverride;
    const hdrStrengthNow = hp === 'full' || hp === '1' || hp === 'force'
      ? 1
      : hp === 'soft'
        ? 0.5
        : hp === 'off'
          ? 0
          : this.saves.settings.hdr === 'full'
            ? 1
            : this.saves.settings.hdr === 'soft'
              ? 0.5
              : 0;
    this.pipeline.setHdr(hdrStrengthNow, { night: world.dusk, reducedMotion: this.calm, exposureNoFlash: world.exposureNoFlash });
    this.actors.update(dt, story);
    this.rigging?.update(dt, rig.camera, height);
    this.life.update(dt, boat);
    this.effects.update(dt, rig.camera, world, boat, height);
    this.glare.update(dt, rig.camera, world, boat, this.calm);
    this.actors.draw(rig.camera);
  }

  render(dt: number, alpha: number, width: number, height: number): void {
    this.controls.poll(dt, this.mode === 'play' && !this.paused);
    this.commands();
    if (this.paused) dt = 0;
    this.prepareFrame(dt, alpha, width, height);
    this.pipeline.render(dt, this.world.sky.lightDir);
    this.instruments(dt, width, height);
    this.listen(dt);
  }

  private commands(): void {
    const { controls, ui } = this;
    const rawSkip = controls.pressed('skip');
    if (controls.pressed('pause') && this.mode === 'play') {
      if (ui.panel === 'settings') ui.nav('back');
      else this.pause(!this.paused);
    }
    let nav: NavCommand | null;
    while ((nav = controls.nav())) if (ui.panel) ui.nav(nav);
    const playSkip = this.feel?.flags.kept
      ? (this.feel.bufferSkip(rawSkip), this.feel.consumeSkip(STEP, this.mode === 'play' && !this.paused && this.ui.speaking))
      : rawSkip;
    if (playSkip && this.mode === 'play' && !this.paused) this.skipLine();
    void this.feelSkipPrev;
  }

  /** Once for the whole line at a glance, again for the next. */
  skipLine(): void {
    if (this.mode !== 'play' || this.paused || this.ui.finishLine() || !this.ui.speaking) return;
    this.ui.hush();
    this.sound.hush();
    this.story.skip();
  }

  private instruments(dt: number, width: number, height: number): void {
    const { boat, story, rig } = this;
    this.ui.radio(dt);
    this.ui.device(this.controls.input.lastDevice, this.saves.settings.leftHanded);
    if (this.mode !== 'play' && this.mode !== 'choice') return;
    const p = boat.hull.renderPosition, look = rig.camera.matrixWorld.elements;
    this.ui.hud(dt, {
      boat: { x: p.x, z: p.z, yaw: boat.hull.renderYaw, speed: boat.hull.speed },
      view: Math.atan2(-look[8], -look[10]), hull: boat.hull.health, sprint: boat.sprint, holds: story.holds, target: this.target, active: story.active, aboard: story.aboard,
      saved: story.saved.length, repair: story.repair, warn: this.warning(), beam: this.world.lightLevel > 0.4 ? this.world.beamYaw : null, marker: this.project(width, height), holdAt: this.projectHold(width, height),
    });
    if (this.feel?.flags.any) {
      const lift = this.feel.stepTelegraph(dt);
      const t = this.target;
      const lostStrength = t ? this.feel.stepLost(dt, `${this.story.stage}:${t.x}:${t.z}`, Math.hypot(t.x - p.x, t.z - p.z)) : 0;
      this.feel.stepLessons(dt, this.mode === 'play' && !this.paused, this.hasMoved, this.hasBoosted, (text) => this.ui.notice(text));
      this.feel.updateHud(boat.hull.health, lostStrength, lift);
    }
  }

  /** Screen position for the boarding ring & text, anchored beside the person rather than over the cabin. */
  private projectHold(width: number, height: number): { x: number; y: number } | null {
    if (!this.actors.holdAnchor(this.story, this.holdV)) return null;
    const v = this.ndc.copy(this.holdV).project(this.rig.camera);
    if (v.z > 1) return { x: width * 0.5, y: height * 0.4 };
    let x = (v.x * 0.5 + 0.5) * width;
    let y = (0.5 - v.y * 0.5) * height;
    // Keep it off the boat cabin silhouette if person and boat nearly line up from the camera.
    const bp = this.boat.hull.renderPosition;
    const bv = this.holdV.set(bp.x, bp.y + 1.85, bp.z).project(this.rig.camera);
    if (bv.z <= 1) {
      const bx = (bv.x * 0.5 + 0.5) * width;
      const by = (0.5 - bv.y * 0.5) * height;
      const dx = x - bx, dy = y - by;
      if (Math.hypot(dx, dy) < 120) {
        const side = dx >= 0 ? 1 : -1;
        x = bx + side * Math.max(125, Math.abs(dx));
        y = Math.min(y, by - 18);
      } else {
        // Sit slightly above and beside the person so the ring never hides them either.
        x += (dx >= 0 ? 54 : -54);
        y -= 32;
      }
    }
    return {
      x: Math.max(92, Math.min(width - 92, x)),
      y: Math.max(115, Math.min(height - 135, y)),
    };
  }

  private warning(): string {
    if (this.story.rogueIn !== null && this.story.rogueIn > -4) return this.story.rogueIn > 0 ? 'Big set coming. Stand clear' : 'Bow into it';
    if (this.boat.hull.health < 0.25) return 'Taking water';
    return this.boat.inShoal && this.boat.hull.speed > 3 ? 'Shallow water' : '';
  }

  /** The target on the screen, or the edge nearest to it. */
  private project(width: number, height: number): { x: number; y: number; onScreen: boolean } | null {
    const t = this.target;
    if (!t) return null;
    const v = this.ndc.set(t.x, 3.2, t.z).project(this.rig.camera);
    const behind = v.z > 1;
    if (behind) {
      v.x = -v.x;
      v.y = -1;
    }
    const inset = Math.min(0.86, 1 - 90 / width);
    const onScreen = !behind && Math.abs(v.x) < inset && Math.abs(v.y) < 0.8;
    const x = Math.max(-inset, Math.min(inset, behind ? Math.sign(v.x || 1) * inset : v.x));
    const y = Math.max(-0.35, Math.min(0.52, v.y));
    return { x: (x * 0.5 + 0.5) * width, y: (0.5 - y * 0.5) * height, onScreen };
  }

  private readonly heard: SoundFrame = {
    x: 0, y: 0, z: 0, dirX: 0, dirZ: 1, power: 0, speed: 0, propWet: true, sea: 0, rain: 0, wind: 0, shore: 0, gulls: 0, tension: 0, ship: { x: 0, z: 0 },
    crier: (pick) => this.life.gulls.crier(this.heard.x, this.heard.z, pick),
  };
  private listen(dt: number): void {
    const { boat, world, story, rig, heard: f } = this, h = boat.hull, n = world.now, look = rig.camera.matrixWorld.elements;
    // At sea the ears are in the boat, looking the way the picture does; in the other scenes they are the camera's.
    const { x, y, z } = rig.shot === 'chase' ? h.renderPosition : rig.camera.position;
    f.x = x;
    f.y = y + 1.6;
    f.z = z;
    f.dirX = -look[8];
    f.dirZ = -look[10];
    f.power = this.mode === 'play' ? h.power : 0.08;
    f.speed = Math.abs(h.speed) / h.spec.topSpeed;
    f.propWet = h.propWet;
    const shelter = L.shelterAt(x, z);
    f.sea = n.sea * shelter;
    f.rain = n.rain;
    f.wind = 0.15 + n.sea * 1.35;
    // Depth is a fair stand-in for the distance to the nearest beach.
    f.shore = Math.max(0, L.depthAt(x, z)) * 9 * (0.4 + shelter * 0.6);
    f.gulls = this.life.gulls.heard(x, z);
    f.ship = this.life.nordlys;
    let cold = 0;
    for (const o of story.holds) if (o.cold !== undefined) cold = Math.max(cold, 1 - o.cold / o.coldMax!);
    f.tension = Math.min(1, n.sea * 0.42 + (Math.abs(h.speed) / h.spec.boostSpeed) * 0.24 + this.danger * 0.5 + cold * 0.3);
    this.sound.update(dt, f);
  }
}
