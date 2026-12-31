import {
  AngerMeter,
  checkSightCone,
  createDriverPersonality,
  DEFAULT_BRAVERY_PROFILES,
  evaluateDecisionRules,
  isScenarioActiveAt,
  PedTaskChainRunner,
  resolveCarjackReaction,
  ScenarioPointManager,
  selectAttentionTarget,
  ShockEventBus,
  shouldDespawnAbandonedDriver,
  shouldDespawnFleeingPed,
  shouldFilmCrash,
  shouldStopForFlashyCarPhoto,
  type DecisionRuleTable,
  type PendingShockReaction,
  type ScenarioPoint,
  type PedTaskKind,
} from '../../../src/ai/pedestrianAI';

type Point = { x: number; z: number };
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const step = (kind: PedTaskKind, duration: number) => ({ kind, duration });
const watch = [step('stare', 1.8), step('comment', 1)];
const film = [step('phoneOut', 0.7), step('filmPhone', 3)];
const rules: DecisionRuleTable = {
  honk: [
    { maxDist: 4, chain: [step('stare', 1), step('moveAway', 1.3)] },
    { maxDist: 18, chain: watch },
  ],
  crash: [
    { maxDist: 5, bravery: ['weak'], chain: [step('cower', 0.6), step('flee', 13)] },
    { maxDist: 5, chain: [step('hurryOff', 1.3), step('stare', 2)] },
    { maxDist: 21, chain: watch },
  ],
  bump: [
    { maxDist: 1, chain: [step('moveAway', 0.6), step('comment', 1.6)] },
    { maxDist: 6, chain: watch },
  ],
  carAlarm: [{ maxDist: 12, chain: [step('stare', 2)] }],
};
const traits = ['calm', 'tough', 'weak', 'worker'] as const;
const actions: Partial<Record<PedTaskKind, string>> = {
  stare: 'looking',
  comment: 'gesturing',
  phoneOut: 'phone out',
  filmPhone: 'recording',
  hurryOff: 'hurrying',
  cower: 'ducking',
  moveAway: 'stepping back',
  flee: 'running away',
};
export class Walker {
  yaw = 0;
  speed = 0;
  rain = false;
  wander = 0;
  away = 0;
  age = 10;
  signal = '';
  focus: 'beingHassled' | 'flashyCar' | 'crash' = 'crash';
  decision = '';
  activity = 'walking';
  arrived = false;
  point: ScenarioPoint | null = null;
  target: Point = { x: 0, z: 0 };
  readonly chain = new PedTaskChainRunner();
  readonly anger = new AngerMeter();
  get nature() {
    return traits[this.id % 4];
  }
  get profile() {
    return DEFAULT_BRAVERY_PROFILES[this.nature];
  }
  constructor(
    readonly id: number,
    public x: number,
    public z: number,
    public dir: number,
  ) {
    this.yaw = dir * Math.PI * 0.5;
  }
  get thought() {
    return this.age < 4 ? [this.signal, this.decision, this.activity].join(' · ') : this.activity;
  }
}
export const crate = { x: -1.4, z: -1.7 };
const stops = Array.from({ length: 10 }, (_, id) => ({
  id,
  x: ((id % 5) - 2) * 4.2,
  z: id < 5 ? -4.1 : 3.5,
  yaw: id < 5 ? 0 : Math.PI,
  startHour: id < 5 ? (id % 2 ? 17 : 6) : 7,
  endHour: id < 5 ? 4 : 19,
  allowInRain: id < 5,
  activity: id % 2 ? ('chat' as const) : ('phone' as const),
}));
export class Street {
  thinking = true;
  readonly people: Walker[] = [];
  readonly player = { x: 0, z: 1.7, yaw: Math.PI, speed: 0 };
  goal: Point = { ...this.player };
  private approach: Walker | null = null;
  private seed = 27;
  private rand = () => (this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0) / 4294967296;
  readonly places = new ScenarioPointManager(stops);
  readonly bus = new ShockEventBus(
    78,
    Object.fromEntries(
      ['honk', 'bump', 'crash', 'carAlarm'].map((k) => [
        k,
        {
          propagationSpeed: 5,
          delayMin: 0.06,
          delayMax: 0.24,
        },
      ]),
    ),
  );
  readonly car = {
    x: -19,
    z: 0.1,
    profile: createDriverPersonality('sport', this.rand),
    state: 'away' as 'away' | 'arriving' | 'parked' | 'leaving',
    vacant: false,
  };
  readonly driver = new Walker(25, 0, 0, 1);
  private rainSlots = 0;
  private rainDelay = 0;
  rain = false;
  hour = 15;
  drop = -1;
  time = 0;
  lastBump = -1;
  message = 'Tap the pavement to walk';
  wave: { x: number; z: number; age: number; kind: string } | null = null;
  constructor() {
    for (let i = 0; i < 24; i++) {
      const row = Math.floor(i / 6);
      const w = new Walker(
        i,
        ((i % 6) - 2.5) * 3.35 + ((row % 2) - 0.5) * 1.25,
        [-3.55, -1.9, 1.9, 3.45][row],
        row % 2 ? 1 : -1,
      );
      w.wander = 1 + this.rand() * 8;
      this.people.push(w);
    }
  }
  walk(x: number, z: number) {
    this.approach = null;
    this.goal = { x: clamp(x, -10, 10), z: clamp(z, -4, 4) };
  }
  bump() {
    const choices = this.people.filter((w) => !w.away);
    if (!choices.length) return;
    this.approach = choices.reduce((a, b) => (distance(this.player, a) < distance(this.player, b) ? a : b));
    this.message = 'Walking towards a neighbour';
  }
  private emit(kind: 'honk' | 'crash' | 'bump' | 'carAlarm', at: Point) {
    if (!this.thinking) return;
    this.bus.rebuildIndex(this.people);
    this.bus.emit(kind, at.x, at.z, {
      isPlayerSource: true,
      seenRange: kind === 'carAlarm' ? 13 : undefined,
      heardRange: kind === 'carAlarm' ? 0 : undefined,
    });
    this.wave = { x: at.x, z: at.z, age: 0, kind };
  }
  honk() {
    this.emit('honk', this.player);
    this.message = 'Horn · watch who turns first';
  }
  park() {
    const car = this.car;
    if (car.state === 'away') {
      car.state = 'arriving';
      car.x = -17;
      car.vacant = false;
      this.message = 'A coupe pulls in';
    } else if (car.state === 'parked') {
      car.state = 'leaving';
      this.message = 'The coupe leaves';
    }
  }
  door() {
    if (this.car.state !== 'parked' || this.car.vacant) return;
    const refuses =
      resolveCarjackReaction(DEFAULT_BRAVERY_PROFILES.tough, false, 'none', this.rand) === 'refuse';
    this.message = refuses ? 'The driver keeps the doors locked' : 'The driver gives up the seat';
    if (!refuses) {
      this.car.vacant = true;
      this.driver.x = this.car.x;
      this.driver.z = 1.4;
      this.driver.speed = 1.6;
    } else this.car.state = 'leaving';
  }
  get driverVisible() {
    return this.driver.speed > 0;
  }
  fall() {
    this.drop = 0;
    this.message = 'Watch the crate by the kerb';
  }
  setRain(on: boolean) {
    this.rain = on;
    this.rainSlots = 0;
    this.rainDelay = 0;
    if (!on) for (const w of this.people) w.rain = false;
    this.message = on ? 'Rain · watch for shelter' : 'The pavement starts to dry';
  }
  private release(w: Walker) {
    if (w.point) this.places.releaseByPed(w.id);
    w.point = null;
    w.arrived = false;
    w.wander = 2 + this.rand() * 8;
  }
  private react(event: PendingShockReaction) {
    const w = this.people[event.pedId],
      e = event.event;
    let chain = evaluateDecisionRules(event, w.nature, false, rules, this.rand);
    if (chain[0].kind === 'ignore' || w.away > 0) return;
    this.release(w);
    w.age = 0;
    w.target = e;
    w.focus = e.kind === 'bump' ? 'beingHassled' : e.kind === 'carAlarm' ? 'flashyCar' : 'crash';
    const what = { honk: 'horn', bump: 'bump', crash: 'crate', carAlarm: 'coupe' }[
      e.kind as 'honk' | 'bump' | 'crash' | 'carAlarm'
    ];
    w.signal = (event.seen && event.heard ? 'Saw & heard ' : event.seen ? 'Saw ' : 'Heard ') + what;
    w.decision = 'look closer';
    if ((e.kind === 'bump' && event.dist < 1) || (e.kind === 'honk' && event.dist < 3)) {
      w.anger.provoke(w.id, e.kind, w.profile, this.rand);
      w.decision = w.anger.level >= 0.5 ? 'fed up' : 'annoyed';
    } else if (e.kind === 'carAlarm' && shouldStopForFlashyCarPhoto(event.dist, this.rand)) {
      w.decision = 'take photo';
      chain = film;
    } else if (e.kind === 'crash' && shouldFilmCrash(event.seen && chain === watch, this.rand)) {
      w.decision = 'film this';
      chain = film;
    } else if (['cower', 'hurryOff'].includes(chain[0].kind)) w.decision = 'get clear';
    w.chain.start(chain);
  }
  private drive(dt: number) {
    const c = this.car;
    if (c.state === 'arriving' || c.state === 'leaving') {
      c.x += dt * c.profile.speedScale * (c.state === 'arriving' ? clamp((1 - c.x) * 2, 2, 9) : 8);
      if (c.state === 'arriving' && c.x >= 1) {
        c.x = 1;
        c.state = 'parked';
        this.emit('carAlarm', c);
        this.message = 'Parked · who noticed the paint?';
      } else if (c.x > 18) c.state = 'away';
    }
    if (this.driverVisible) {
      const p = this.driver;
      p.x += dt * p.speed;
      if (p.x > 13 && (shouldDespawnAbandonedDriver(distance(p, this.player), this.rand()) || p.x > 24))
        p.speed = 0;
    }
  }
  tick(dt: number) {
    this.time += dt;
    if (this.wave) this.wave.age += dt;
    if (this.drop >= 0) {
      const before = this.drop;
      this.drop += dt;
      if (before < 0.8 && this.drop >= 0.8) {
        this.emit('crash', crate);
        this.message = 'Impact · look for phones and startled walkers';
      }
      if (this.drop > 7) this.drop = -1;
    }
    this.drive(dt);
    const me = this.player,
      goal = this.approach ?? this.goal;
    const dist = distance(goal, me);
    me.speed = Math.min(3.6, dist / Math.max(0.001, dt));
    if (dist > 0.01) {
      me.yaw = Math.atan2(goal.x - me.x, goal.z - me.z);
      me.x += Math.sin(me.yaw) * me.speed * dt;
      me.z += Math.cos(me.yaw) * me.speed * dt;
    }
    if (this.time - this.lastBump > 1.4 && (this.approach || me.speed > 0.01)) {
      const hit = this.people.find((w) => distance(me, w) < 0.74);
      if (hit) {
        this.lastBump = this.time;
        this.emit('bump', me);
        this.message = 'Bump · give them some space';
        this.walk(me.x, me.z);
      }
    }
    if (!this.thinking) {
      this.avoidCar(me);
      return;
    }
    for (const event of this.bus.tick(dt)) this.react(event);
    this.rainSlots += this.places.consumeRainSwitchAllowance(dt, +this.rain);
    this.rainDelay -= dt;
    for (const w of this.people) {
      if (this.rain && this.rainSlots && this.rainDelay <= 0 && !w.rain) {
        w.rain = true;
        this.rainSlots--;
        this.rainDelay = 0.2;
        this.release(w);
      }
      this.updateWalker(w, dt);
      // The market stays passable while somebody stops for a picture.
      this.avoid(w, me, 0.68);
      for (let j = 0; j < w.id; j++) this.avoid(w, this.people[j], 0.54);
      if (this.drop >= 0.8) this.avoid(w, crate, 0.61);
      this.avoidCar(w);
    }
    this.avoidCar(me);
  }
  private avoid(w: Walker, p: Point, r: number) {
    const dx = w.x - p.x,
      dz = w.z - p.z;
    if (Math.abs(dx) >= r || Math.abs(dz) >= r) return;
    const d = Math.hypot(dx, dz);
    if (d >= r) return;
    w.x += d ? ((r - d) * dx) / d : r;
    w.z = clamp(w.z + (d ? ((r - d) * dz) / d : 0), -4.35, 4.35);
  }
  private avoidCar(w: Point) {
    if (this.car.state !== 'away' && Math.abs(this.car.x - w.x) < 2.48 && Math.abs(w.z - this.car.z) < 1.26) {
      w.z = this.car.z + Math.sign(w.z - this.car.z || 1) * 1.26;
    }
  }
  private updateWalker(w: Walker, dt: number) {
    w.age += dt;
    w.wander -= dt;
    const anger = w.anger.tick(w.id, dt, distance(w, this.player), false, w.profile, this.rand);
    if (anger && anger.kind !== 'wonArgument' && w.chain.idle) {
      this.release(w);
      w.age = 0;
      w.signal = 'Too close';
      w.decision = 'need space';
      w.target = { ...this.player };
      w.chain.start([step('moveAway', 1), step('comment', 1)]);
    }
    const task = w.chain.tick(dt);
    if (w.point && (!isScenarioActiveAt(w.point, this.hour, +w.rain) || w.wander < 0)) this.release(w);
    if (!task && !w.point && w.wander <= 0) {
      const point = this.places.findFree(w.x, w.z, w.rain ? 12 : 3.6, this.hour, +w.rain);
      if (point && this.places.claim(point.id, w.id)) {
        w.point = point;
        w.wander = 7 + this.rand() * 9;
      } else w.wander = 1 + this.rand() * 4;
    }
    let speed = 0;
    if (task) {
      const turning = task === 'stare' || task === 'comment';
      const select =
        turning &&
        selectAttentionTarget(w.x, w.z, w.yaw, [
          { x: this.player.x, z: this.player.z, y: 1.5, activity: 'walk' },
          {
            x: w.target.x,
            z: w.target.z,
            y: 1,
            activity: w.focus,
          },
        ]);
      const at = select || w.target;
      w.yaw = Math.atan2(at.x - w.x, at.z - w.z);
      if (task === 'moveAway' || task === 'hurryOff' || task === 'flee') {
        if (task === 'flee') {
          w.yaw = (Math.sign(w.x - crate.x || 1) * Math.PI) / 2;
          w.away += dt;
        } else w.yaw += Math.PI;
        speed = task === 'flee' ? 3.5 : 1.6;
      }
      w.activity = actions[task] ?? 'waiting';
    } else if (w.point) {
      const p = w.point;
      w.arrived = distance(p, w) < 0.12;
      w.yaw = w.arrived ? p.yaw : Math.atan2(p.x - w.x, p.z - w.z);
      w.activity = w.arrived
        ? p.activity === 'phone'
          ? 'checking phone'
          : 'chatting'
        : w.rain
          ? 'finding cover'
          : 'meeting up';
      speed = w.arrived ? 0 : 1.3;
    } else {
      w.yaw = w.dir * Math.PI * 0.5;
      speed = (w.rain ? 1.9 : 1.05) + (w.id % 4) * 0.13;
      w.activity = w.rain
        ? 'rain dash'
        : checkSightCone(w.x, w.z, w.yaw, this.player.x, this.player.z, 4).seen
          ? 'sees you'
          : 'walking';
      if (Math.abs(w.x) > 11 && w.x * w.dir > 0) w.dir *= -1;
    }
    w.speed = speed;
    w.x += Math.sin(w.yaw) * dt * speed;
    w.z = clamp(w.z + Math.cos(w.yaw) * dt * speed, -4.25, 4.25);
    if (w.away && shouldDespawnFleeingPed(w.away, distance(w, this.player), Math.abs(w.x) < 14)) {
      w.chain.clear();
      w.away = 0;
      w.x = 13 * w.dir;
      w.dir *= -1;
      w.z = -2;
    }
  }
}
