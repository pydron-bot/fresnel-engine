/**
 * What happens, in order: a small state machine with no graphics in it. The game feeds it the boat every step and
 * plays the events it sends back, so the same story runs in a test at a thousand times the speed.
 */
import { DROP_OFF, IDA_START, LIGHT_LANDING, PATROL_RADIUS, TEETH_LANDING, TRAWLER, TRAWLER_SIDE, type Spot } from './layout';
import type { PersonId } from './people';
import { LINES, lineSeconds, type Ending, type Line, type LineSet, type Speaker } from './script';

export type Stage = 'title' | 'ida' | 'teeth' | 'home' | 'choice' | 'light' | 'adrift' | 'wreck' | 'edda' | 'return' | 'end';

/** Somewhere to hold the boat while people come aboard (or go ashore). */
export interface Hold extends Spot {
  kind: 'pickup' | 'drop' | 'repair';
  radius: number;
  /** Seconds of holding for each person. */
  seconds: number;
  progress: number;
  /** Who is waiting here. */
  people: PersonId[];
  /** Drift, m/s. */
  vx: number;
  vz: number;
  /** Seconds left before the cold wins, for people in the water. */
  cold?: number;
  coldMax?: number;
  /** Shown on the compass and chart. */
  known: boolean;
  label: string;
}

export interface Checkpoint {
  stage: Stage;
  saved: PersonId[];
  aboard: PersonId[];
  otherShip: PersonId[];
  elapsed: number;
  route: Ending | null;
}

export type StoryEvent =
  | { type: 'line'; line: Line; seconds: number }
  | { type: 'stage'; stage: Stage }
  | { type: 'objective'; text: string }
  | { type: 'boarded'; id: PersonId; from: Hold }
  | { type: 'ashore'; ids: PersonId[] }
  | { type: 'picked'; id: PersonId }
  | { type: 'choice' }
  | { type: 'checkpoint'; data: Checkpoint }
  | { type: 'lamp'; on: boolean }
  | { type: 'strike' }
  | { type: 'dolphins' }
  | { type: 'flare'; x: number; z: number }
  | { type: 'rogue'; phase: 'warn' | 'hit' | 'gone' }
  | { type: 'wreckSinks' }
  | { type: 'lanterns' }
  | { type: 'edge' }
  | { type: 'end'; ending: Ending };

export interface StoryBoat {
  x: number;
  z: number;
  speed: number;
  yaw: number;
}

/** The sea and the sky each stage is heading for; the game eases toward them. */
export interface Mood {
  sea: number;
  rain: number;
  hour: number;
  /** Strikes a minute. */
  lightning: number;
}

export const HOLD_SPEED = 3;
const OBJECTIVES: Record<Stage, string> = {
  title: '',
  ida: 'Find Ida beyond the channel buoys',
  teeth: 'Reach the Halvorsens on the Teeth',
  home: 'Bring them home to the jetty',
  choice: 'Two calls, one boat',
  light: 'Take the breaker to Skarv Light',
  adrift: 'Find the Solveig’s crew in the water',
  wreck: 'Take the crew off the Solveig',
  edda: 'Fetch Edda from the lighthouse steps',
  return: 'Bring everyone home',
  end: '',
};
const RESUME: readonly Stage[] = ['ida', 'home', 'choice', 'adrift', 'edda', 'return'];
/** The story stage by stage, for the sky: how far through the night each one is. */
const MOODS: Record<Stage, Mood> = {
  title: { sea: 0.16, rain: 0, hour: 17.15, lightning: 0 },
  ida: { sea: 0.26, rain: 0, hour: 17.35, lightning: 0 },
  teeth: { sea: 0.46, rain: 0.22, hour: 17.62, lightning: 0.6 },
  home: { sea: 0.6, rain: 0.5, hour: 17.85, lightning: 1.5 },
  choice: { sea: 0.62, rain: 0.55, hour: 18.3, lightning: 1.5 },
  light: { sea: 0.78, rain: 0.7, hour: 19.2, lightning: 3 },
  adrift: { sea: 0.94, rain: 0.85, hour: 20.2, lightning: 4 },
  wreck: { sea: 0.88, rain: 0.8, hour: 19.6, lightning: 4 },
  edda: { sea: 1, rain: 1, hour: 20.6, lightning: 5 },
  return: { sea: 0.72, rain: 0.45, hour: 21.4, lightning: 1.2 },
  end: { sea: 0.14, rain: 0, hour: 6.15, lightning: 0 },
};

const DISTANCE = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);

export class Story {
  stage: Stage = 'title';
  route: Ending | null = null;
  holds: Hold[] = [];
  saved: PersonId[] = [];
  aboard: PersonId[] = [];
  otherShip: PersonId[] = [];
  /** Seconds of play, the choice not counted. */
  elapsed = 0;
  lampOn = true;
  /** 0 … 1 while the lighthouse is being repaired. */
  repair = 0;
  /** The hold the boat is in now. */
  active: Hold | null = null;
  /** Rogue set: seconds until the crest, or null. */
  rogueIn: number | null = null;
  private stageTime = 0;
  private readonly said = new Set<LineSet>();
  private readonly queue: Line[] = [];
  private lineLeft = 0;
  private rogues = 0;
  private edgeWait = 0;
  private lanternsAt = -1;

  constructor(private readonly emit: (e: StoryEvent) => void) {}

  get mood(): Mood {
    return MOODS[this.stage];
  }
  get objective(): string {
    return OBJECTIVES[this.stage];
  }
  get talking(): boolean {
    return this.lineLeft > 0 || this.queue.length > 0;
  }
  /** Where whoever speaks is waiting to be fetched; null when they are aboard, ashore or at the harbour's radio. */
  waiting(who: Speaker): Spot | null {
    for (const h of this.holds) if ((h.people as readonly string[]).includes(who)) return h;
    // Edda stays with her light once it burns.
    return who === 'edda' && this.route === 'light' ? LIGHT_LANDING : null;
  }
  /** The place to steer for, nearest first when there are several. */
  target(boat: Spot): Hold | null {
    let best: Hold | null = null;
    for (const h of this.holds) if (h.known && (!best || DISTANCE(h, boat) < DISTANCE(best, boat))) best = h;
    return best;
  }

  begin(): void {
    this.reset();
    this.enter('ida');
    this.checkpoint();
  }

  resume(c: Checkpoint): void {
    this.reset();
    this.saved = [...c.saved];
    this.aboard = [...c.aboard];
    this.otherShip = [...c.otherShip];
    this.elapsed = c.elapsed;
    this.route = c.route;
    const stage = RESUME.includes(c.stage) ? c.stage : 'ida';
    // The lamp went out on the way home and only the first route brings it back.
    this.lampOn = stage === 'ida' || stage === 'home' || (this.route === 'light' && (stage === 'adrift' || stage === 'return'));
    this.emit({ type: 'lamp', on: this.lampOn });
    this.enter(stage);
  }

  /** Back to the title: nobody waiting, nothing on its way. */
  rest(): void {
    this.reset();
    this.stage = 'title';
  }

  private reset(): void {
    this.holds = [];
    this.saved = [];
    this.aboard = [];
    this.otherShip = [];
    this.elapsed = 0;
    this.repair = 0;
    this.route = null;
    this.active = null;
    this.rogueIn = null;
    this.rogues = 0;
    this.lanternsAt = -1;
    this.lampOn = true;
    this.said.clear();
    this.hush();
  }

  /** Go on to the next line, or let the radio fall silent. */
  skip(): void {
    this.lineLeft = 0;
  }

  /** Drop whatever is being said. */
  hush(): void {
    this.queue.length = 0;
    this.lineLeft = 0;
  }

  say(set: LineSet, again = false): void {
    if (!again && this.said.has(set)) return;
    this.said.add(set);
    this.queue.push(...LINES[set]);
  }

  choose(route: Ending): void {
    if (this.stage !== 'choice') return;
    this.route = route;
    this.say(route === 'light' ? 'chooseLight' : 'chooseTrawler');
    this.enter(route === 'light' ? 'light' : 'wreck');
  }

  private checkpoint(): void {
    this.emit({
      type: 'checkpoint',
      data: { stage: this.stage, saved: [...this.saved], aboard: [...this.aboard], otherShip: [...this.otherShip], elapsed: this.elapsed, route: this.route },
    });
  }

  private hold(h: Partial<Hold> & Spot & Pick<Hold, 'people' | 'label'>): Hold {
    const made: Hold = { kind: 'pickup', radius: 11, seconds: 2.4, progress: 0, vx: 0, vz: 0, known: true, ...h };
    this.holds.push(made);
    return made;
  }

  private enter(stage: Stage): void {
    this.stage = stage;
    this.stageTime = 0;
    this.holds = [];
    this.active = null;
    this.rogueIn = null;
    switch (stage) {
      case 'ida':
        this.say('launch');
        this.hold({ ...IDA_START, people: ['ida'], label: 'Ida', vx: 0.12, vz: -0.08 });
        break;
      case 'teeth':
        this.hold({ ...TEETH_LANDING, people: ['liv', 'nils', 'jonas'], label: 'The Teeth', radius: 13 });
        break;
      case 'home':
        this.hold({ ...DROP_OFF, kind: 'drop', people: [], label: 'Jetty', radius: 14, seconds: 2.2 });
        break;
      case 'choice':
        this.say('ashore');
        break;
      case 'light':
        this.hold({ ...LIGHT_LANDING, kind: 'repair', people: [], label: 'Skarv Light', radius: 15, seconds: 8 });
        break;
      case 'adrift':
        this.say('adrift');
        this.hold({ x: 176, z: -520, people: ['pia'], label: 'Pia', known: false, cold: 150, coldMax: 150, vx: 0.32, vz: -0.18, radius: 10 });
        this.hold({ x: 60, z: -590, people: ['emeka'], label: 'Emeka', known: false, cold: 185, coldMax: 185, vx: 0.28, vz: -0.1, radius: 10 });
        this.hold({ x: 208, z: -420, people: ['tor'], label: 'Tor', known: false, cold: 215, coldMax: 215, vx: 0.3, vz: -0.2, radius: 10 });
        break;
      case 'wreck':
        this.hold({ ...TRAWLER_SIDE, people: ['pia', 'emeka', 'tor'], label: 'Solveig', radius: 13, seconds: 4 });
        break;
      case 'edda':
        this.hold({ ...LIGHT_LANDING, people: ['edda'], label: 'Edda', radius: 14, seconds: 3 });
        break;
      case 'return':
        this.hold({ ...DROP_OFF, kind: 'drop', people: [], label: 'Jetty', radius: 14, seconds: 2.4 });
        this.say(this.route === 'light' ? 'returnLight' : 'eddaAboard');
        break;
    }
    this.emit({ type: 'stage', stage });
    this.emit({ type: 'objective', text: this.objective });
  }

  update(dt: number, boat: StoryBoat): void {
    this.talk(dt);
    if (this.stage === 'title' || this.stage === 'end') return;
    this.stageTime += dt;
    if (this.stage === 'choice') {
      if (!this.talking && this.stageTime < 1e6) {
        this.stageTime = 1e6;
        this.emit({ type: 'choice' });
      }
      return;
    }
    this.elapsed += dt;
    this.beats(boat);
    this.runHolds(dt, boat);
    this.edgeWait = Math.max(0, this.edgeWait - dt);
    if (Math.hypot(boat.x, boat.z + 20) > PATROL_RADIUS && this.edgeWait === 0) {
      this.edgeWait = 25;
      this.say('edge', true);
      this.emit({ type: 'edge' });
    }
  }

  private talk(dt: number): void {
    if (this.lineLeft > 0) {
      this.lineLeft -= dt;
      return;
    }
    const line = this.queue.shift();
    if (!line) return;
    const seconds = lineSeconds(line.text);
    this.lineLeft = seconds + 0.25;
    this.emit({ type: 'line', line, seconds });
  }

  /** Things that happen on the way. */
  private beats(boat: StoryBoat): void {
    const near = (p: Spot, r: number): boolean => DISTANCE(p, boat) < r;
    switch (this.stage) {
      case 'ida':
        if (near(this.holds[0] ?? IDA_START, 120)) this.say('idaSeen');
        break;
      case 'teeth':
        if (this.stageTime > 14 && boat.speed > 7 && !this.said.has('dolphins') && !this.talking) {
          this.say('dolphins');
          this.emit({ type: 'dolphins' });
        }
        if (near(TEETH_LANDING, 190)) this.say('teethSeen');
        break;
      case 'home':
        if (this.lampOn && this.stageTime > 11) {
          this.lampOn = false;
          this.emit({ type: 'strike' });
          this.emit({ type: 'lamp', on: false });
          this.say('dark');
        }
        break;
      case 'light':
        if (near(LIGHT_LANDING, 170)) this.say('lightSeen');
        break;
      case 'wreck': {
        if (near(TRAWLER_SIDE, 230) && !this.said.has('wreckSeen')) {
          this.say('wreckSeen');
          this.emit({ type: 'flare', x: TRAWLER.x, z: TRAWLER.z });
        }
        break;
      }
      case 'edda':
        if (near(LIGHT_LANDING, 170)) this.say('eddaSeen');
        break;
      case 'return':
        if (this.route === 'lanterns') {
          if (this.lanternsAt < 0 && !this.talking && this.stageTime > 12) {
            this.lanternsAt = this.stageTime;
            this.emit({ type: 'lanterns' });
            this.say('lanterns');
          }
        }
        break;
    }
  }

  /** The three big ones: a warning, then the set, while the boat is alongside the wreck. */
  private rogueSet(dt: number, h: Hold): void {
    const taken = 3 - h.people.length;
    if (this.rogueIn === null) {
      if (this.rogues < taken && this.rogues < 2) {
        this.rogues++;
        this.rogueIn = 8;
        this.queue.unshift(...LINES.rogue);
        this.lineLeft = 0;
        this.emit({ type: 'rogue', phase: 'warn' });
      }
      return;
    }
    const before = this.rogueIn;
    this.rogueIn -= dt;
    if (before > 0 && this.rogueIn <= 0) this.emit({ type: 'rogue', phase: 'hit' });
    if (this.rogueIn < -9) {
      this.rogueIn = null;
      this.say('rogueGone', true);
      this.emit({ type: 'rogue', phase: 'gone' });
    }
  }

  private runHolds(dt: number, boat: StoryBoat): void {
    this.active = null;
    for (const h of [...this.holds]) {
      h.x += h.vx * dt;
      h.z += h.vz * dt;
      if (h.cold !== undefined) {
        // The cold waits for you a little once you are close.
        h.cold -= dt * (DISTANCE(h, boat) < 60 ? 0.35 : 1);
        if (!h.known && DISTANCE(h, boat) < 95) h.known = true;
        if (h.cold <= 0) {
          const id = h.people[0];
          this.otherShip.push(id);
          this.holds.splice(this.holds.indexOf(h), 1);
          this.emit({ type: 'picked', id });
          this.say('picked', true);
          if (!this.holds.length) this.finishStage();
          continue;
        }
      }
      if (this.stage === 'wreck') this.rogueSet(dt, h);
      const inside = DISTANCE(h, boat) < h.radius && !(this.rogueIn !== null && this.stage === 'wreck');
      const steady = inside && Math.abs(boat.speed) < HOLD_SPEED;
      if (inside) this.active = h;
      h.progress = Math.max(0, h.progress + (steady ? dt / h.seconds : -dt * 0.18));
      if (h.kind === 'repair') this.repair = Math.min(1, h.progress);
      if (h.progress < 1) continue;
      h.progress = 0;
      if (h.kind === 'pickup') {
        const id = h.people.shift()!;
        this.aboard.push(id);
        this.emit({ type: 'boarded', id, from: h });
        if (h.people.length) continue;
        this.holds.splice(this.holds.indexOf(h), 1);
        this.active = null;
        if (this.stage === 'adrift') this.say(`${id}Aboard` as LineSet);
        if (!this.holds.length) this.finishStage();
      } else {
        this.holds.splice(this.holds.indexOf(h), 1);
        this.finishStage();
      }
      return;
    }
  }

  private finishStage(): void {
    switch (this.stage) {
      case 'ida':
        this.say('idaAboard');
        this.enter('teeth');
        break;
      case 'teeth':
        this.say('teethAboard');
        this.enter('home');
        this.checkpoint();
        break;
      case 'home':
        this.land();
        this.enter('choice');
        this.checkpoint();
        break;
      case 'light':
        this.repair = 1;
        this.lampOn = true;
        this.saved.push('edda');
        this.emit({ type: 'lamp', on: true });
        this.say('lightOn');
        this.enter('adrift');
        this.checkpoint();
        break;
      case 'adrift':
        this.say('adriftDone');
        this.enter('return');
        this.checkpoint();
        break;
      case 'wreck':
        this.emit({ type: 'wreckSinks' });
        this.say('wreckGone');
        this.enter('edda');
        this.checkpoint();
        break;
      case 'edda':
        this.enter('return');
        this.checkpoint();
        break;
      case 'return': {
        this.land();
        const ending = this.route ?? 'light';
        this.enter('end');
        this.hush();
        this.emit({ type: 'end', ending });
        break;
      }
    }
  }

  private land(): void {
    const ids = this.aboard.splice(0);
    this.saved.push(...ids);
    this.emit({ type: 'ashore', ids });
  }

  /** The beam crossed this bearing from the light: anyone under it is seen. */
  reveal(at: (h: Hold) => boolean): void {
    for (const h of this.holds) if (!h.known && at(h)) h.known = true;
  }
}
