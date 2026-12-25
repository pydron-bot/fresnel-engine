/** What happens only in Northpass: the elk, a hiker who took the wrong fork, smoke below the lookout, and a train. */
import type { SidewalkPed, WildlifeAnimal } from '../../../src/kits/urban/index';
import { LOGGING_LINE, along } from '../parkLayout';
import { FIREFIGHTER, RANGER, tourist } from './outfits';
import type { Script, Spot, Stage } from './stage';
import { between, type CurbsideEvent } from './types';

/** The herd comes down off the hill and over the road, one behind the other, and won't be hurried. */
function* elkCrossing(s: Stage, at: Spot, herd: WildlifeAnimal[]): Script {
  const { hooks } = s;
  s.intensity = 0.2;
  s.finally(() => { for (const e of herd) { e.mode = 'walk'; e.timer = 6; hooks.beast(e.kind, 0, 0, e); } });
  s.hint('Elk on the road. Let them over');
  s.close(at.edge);
  const from = s.rand() < 0.5 ? 1 : -1;
  const rank = herd.map((e, i) => ({ e, out: 13 + i * 7, along: (i % 2 ? 1 : -1) * i * 1.3, pause: 0 }));
  const ranger = s.person(s.off(at, from * 5.4, -20), RANGER);
  let bolted = false, waited = 0;
  yield* s.until(() => {
    for (const r of rank) {
      if (r.pause > 0) r.pause -= s.dt;
      // Halfway over it is the thing to do to stop and look at you.
      else if (Math.abs(r.out) < 1.2 && s.rand() < s.dt * 0.25 && !bolted) r.pause = 3;
      else r.out -= s.dt * (bolted ? 8 : 1.5);
      const p = s.off(at, from * r.out, r.along);
      Object.assign(r.e, { x: p.x, z: p.z, heading: Math.atan2(-from * -Math.cos(at.yaw), -from * Math.sin(at.yaw)), mode: r.pause > 0 ? 'graze' : bolted ? 'flee' : 'walk', timer: 1, frozeOnce: true });
      if (!bolted && r.pause <= 0 && s.every(0.9, r.along)) hooks.sound('step_loose', p.x, p.z, 0.6, 0.7);
    }
    if (ranger && s.go(ranger, s.off(at, from * 4.6, -13).x, s.off(at, from * 4.6, -13).z, 1.6, 0.5) <= 0.5) { s.face(ranger, at); if (s.every(2.2)) s.model(ranger)?.hail(0.9); }
    if (!bolted && (s.heard('horn', at, 45) || s.heard('shot', at, 90) || s.heard('blast', at, 120))) { bolted = true; s.panic(at.x, at.z, 12); }
    if (s.near(at, 42) && s.world.pace < 2) waited += s.dt;
    return rank.every((r) => r.out < -15);
  }, 60);
  if (!bolted && waited > 5) { hooks.pay(150, 'You waited for the elk'); hooks.sting('pass'); if (ranger) { hooks.remember(ranger, 25); s.model(ranger)?.cheer(1.6); } }
  hooks.gossip([bolted ? 'Some fool leaned on the horn at the elk by {area} {when}. The ELK, now.' : 'The whole herd crossed by {area} {when}. Nobody was in a hurry. It was lovely.'], at.x, at.z);
  yield* s.wait(1.5);
}

/** Lost since the last fork, with a map of somewhere else. Walk them back to the road. */
function* lostHiker(s: Stage, at: Spot, who: SidewalkPed, home: { x: number; z: number }): Script {
  const { hooks } = s;
  s.intensity = 0.15;
  s.x = who.x;
  s.z = who.z;
  hooks.scanner(`Ranger station: a hiker overdue near ${hooks.areaAt(at.x, at.z)}. They can hear the road. Leave the car and look for the red jacket.`);
  const found = yield* s.until(() => {
    if (!s.up(who)) return true;
    if (s.every(4.5)) { s.model(who)?.hail(1.2); if (s.near(who, 60)) hooks.sound('scream', who.x, who.z, 0.35, 1.25); }
    if (s.near(who, 14)) s.face(who, { x: s.deps.playerX, z: s.deps.playerZ });
    return !s.deps.playerInCar && s.near(who, 3);
  }, 110);
  if (!found || !s.up(who)) return;
  s.say('Hiker', 'Oh, thank you. This map is of Wales.', 4);
  hooks.toast('Walk them back to the road');
  s.guide(home);
  const safe = yield* s.until(() => {
    s.x = who.x;
    s.z = who.z;
    // They follow, and stop when you do.
    if (!s.near(who, 2.4)) s.go(who, s.deps.playerX, s.deps.playerZ, 3.4, 2.2);
    else s.face(who, { x: s.deps.playerX, z: s.deps.playerZ });
    return !s.up(who) || Math.hypot(who.x - home.x, who.z - home.z) < 9;
  }, 90);
  s.guide(null);
  if (!safe || !s.up(who)) return;
  s.model(who)?.cheer(2.2);
  s.say('Hiker', 'A road! With a line down the middle and everything.', 4);
  hooks.pay(350, 'You found the hiker');
  hooks.sting('pass');
  hooks.remember(who, 60);
  hooks.gossip(['They found that hiker by {area} {when}. Two hundred yards from the road, with a map of Wales.'], home.x, home.z);
  yield* s.wait(3);
}

/** Winifred sees it before anyone: a camp nobody put out, and the dry grass round it. */
function* lookoutSmoke(s: Stage, at: Spot, fire: { x: number; z: number }): Script {
  const { hooks } = s;
  s.intensity = 0.55;
  s.x = fire.x;
  s.z = fire.z;
  hooks.scanner(`Lookout to anyone with wheels: smoke by ${hooks.areaAt(at.x, at.z)}. It isn’t chimney smoke. I know all the chimneys.`);
  let size = 0.9, beaten = 0, hosed = false;
  const crew: SidewalkPed[] = [];
  let truck: ReturnType<Stage['send']> = null;
  s.hint('Get out and stamp it out, or bring a fire engine', 34);
  const out = yield* s.until(() => {
    size = Math.min(3, size + s.dt * 0.02);
    s.fire(fire.x, s.groundAt(fire.x, fire.z), fire.z, size);
    if (size > 1.6) s.fire(fire.x + 1.6, s.groundAt(fire.x, fire.z), fire.z - 1.1, size * 0.6);
    // The column that gives it away for a mile round.
    if (s.every(0.35)) s.smoke(fire.x, 5 + s.rand() * 3, fire.z, 3 + size, 0x8d8a86);
    if (!s.deps.playerInCar && s.near(fire, 3.4)) {
      beaten += s.dt;
      if (s.every(0.45)) { s.dust(fire.x, fire.z, 0.7, 6, 0x6a5a48); hooks.sound('step_loose', fire.x, fire.z, 1.2, 0.8); }
      size = Math.max(0.3, size - s.dt * 0.35);
      if (s.near(fire, 1.1) && s.every(0.8)) hooks.hurt(5);
    }
    if (!truck && s.clock > 34) truck = s.send('firetruck', at, 7);
    if (truck?.call?.onScene && !crew.length) { s.hold(truck); const f = s.out(truck, fire, FIREFIGHTER); if (f) crew.push(f); }
    for (const f of crew) if (s.go(f, fire.x + 4.5, fire.z + 1, 2.2, 0.8) <= 0.8) { s.face(f, fire); s.hose(f, fire); hosed = true; size = Math.max(0.2, size - s.dt * 0.3); }
    return size <= 0.32;
  }, 100);
  if (!out) return;
  for (let i = 0; i < 5; i++) s.smoke(fire.x + s.between(-1, 1), 0.6, fire.z + s.between(-1, 1), 1.6, 0xd8d8d8);
  if (beaten > 2) {
    s.say('Winifred', hosed ? 'And it’s out. Good hands, all of you.' : 'It’s out. I’m putting you in the logbook. In PEN.', 4);
    hooks.pay(500, 'You put the fire out');
    hooks.sting('pass');
  }
  hooks.gossip([beaten > 2 ? 'Somebody stamped out a fire by {area} {when}. With their SHOES.' : 'There was smoke by {area} {when}. Winifred had it called in before it was hot.'], fire.x, fire.z);
  if (truck && crew[0]) yield* s.until(() => s.board(crew[0], truck!, 2), 12);
}

/** The 11:40 to Eagle Creek. The line closed in 1961. */
function* nightTrain(s: Stage): Script {
  const { hooks } = s;
  s.marked = false;
  s.intensity = 0.3;
  const way = [...along(LOGGING_LINE, 1)], from = way[0];
  s.x = from.x;
  s.z = from.z;
  hooks.sound('airhorn', from.x, from.z, 1.2, 0.42);
  yield* s.wait(1.6);
  hooks.sound('airhorn', from.x, from.z, 1.5, 0.4);
  hooks.toast('A whistle, from the old trestle');
  let run = 0;
  yield* s.until(() => {
    run += s.dt * 9;
    const p = way[Math.min(way.length - 1, Math.floor(run))];
    s.x = p.x;
    s.z = p.z;
    // Nothing but its lamp and its breath.
    const y = s.groundAt(p.x, p.z) + 2.3;
    s.show('ball', p.x, y, p.z, p.rot, 0xfff2c4, 0.5, 0.5, 0.5);
    if (s.every(0.1)) s.deps.particles.emit({ x: p.x + Math.sin(p.rot) * 1.4, y, z: p.z + Math.cos(p.rot) * 1.4, vx: Math.sin(p.rot) * 9, vy: 0, vz: Math.cos(p.rot) * 9, life: 0.7, sizeStart: 0.8, sizeEnd: 2.8, colorStart: 0xffe9a8, colorEnd: 0x8a6a30, additive: true, gravity: 0 });
    if (s.every(0.3)) s.smoke(p.x, y + 1.6, p.z, 2.2, 0xc9d2d8);
    hooks.loop('night-train', 'truck_idle', p.x, p.z, 1.3, 0.55);
    if (s.every(0.5)) hooks.sound('knock', p.x, p.z, 0.9, 0.55);
    s.shakeFor(p, 30, 0.16);
    return run >= way.length - 1;
  }, 60);
  hooks.gossip(['Did you hear the whistle {when}? There’s been no train at Eagle Creek since 1961.', 'My nan rode the 11:40 to Eagle Creek. She says it was always late.'], s.x, s.z);
  yield* s.wait(1);
}

const lineNear = (x: number, z: number): boolean => LOGGING_LINE.some(([a, b]) => Math.hypot(a - x, b - z) < 240);

export const PARK_EVENTS: readonly CurbsideEvent[] = [
  {
    id: 'elk-crossing', title: 'The elk cross the road', size: 'big', group: 'animals', cooldown: 700, rules: { limit: 75, blocks: true },
    when: (w) => (between(w.deps.hour, 5, 21) ? 1.6 : 0.4),
    run(s) {
      const at = s.spot({ min: 45, max: 100, length: 26 });
      if (!at) return null;
      const herd: WildlifeAnimal[] = [];
      for (let i = 0; i < 4; i++) { const p = s.off(at, 40, i * 3), e = s.hooks.beast('elk', p.x, p.z); if (e) herd.push(e); }
      if (herd.length > 1) return elkCrossing(s, at, herd);
      for (const e of herd) s.hooks.beast('elk', 0, 0, e);
      return null;
    },
  },
  {
    id: 'lost-hiker', title: 'A lost hiker', size: 'big', group: 'people', cooldown: 1200, rules: { limit: 210, leave: 260, blocks: true },
    when: (w) => (between(w.deps.hour, 8, 21) ? 1.3 : 0),
    run(s) {
      const at = s.spot({ min: 45, max: 110 });
      if (!at) return null;
      const side = s.rand() < 0.5 ? 1 : -1, p = s.off(at, side * s.between(30, 46), s.between(-12, 12)), clear = s.deps.collide?.(p.x, p.z) ?? p;
      if (s.deps.graph.nearestLane(clear.x, clear.z, 16) || (s.deps.shore?.(clear.x, clear.z) ?? 9) < 4 || !(s.deps.clearWalk?.(clear.x, clear.z, s.off(at, side * 8).x, s.off(at, side * 8).z) ?? true)) return null;
      const who = s.person(clear, { ...tourist(0), shirt: 0xc8362c });
      return who ? lostHiker(s, at, who, s.off(at, side * 6)) : null;
    },
  },
  {
    id: 'lookout-smoke', title: 'Smoke, seen from the lookout', size: 'big', group: 'fire', cooldown: 1500, rules: { limit: 130, leave: 300 },
    when: (w) => (w.raining < 0.1 && between(w.deps.hour, 9, 22) ? 1.4 : 0),
    run(s) {
      const at = s.spot({ min: 55, max: 120 });
      if (!at) return null;
      const fire = s.off(at, (s.rand() < 0.5 ? 1 : -1) * 12);
      return (s.deps.shore?.(fire.x, fire.z) ?? 9) < 3 || s.deps.graph.nearestLane(fire.x, fire.z, 5) ? null : lookoutSmoke(s, at, fire);
    },
  },
  {
    id: 'night-train', title: 'The 11:40 to Eagle Creek', size: 'big', group: 'weather', cooldown: 3600, rules: { limit: 80, leave: 420 },
    when: (w) => ((w.deps.hour >= 23.2 || w.deps.hour < 3) && lineNear(w.deps.playerX, w.deps.playerZ) ? 2.5 : 0),
    run: (s) => nightTrain(s),
  },
];
