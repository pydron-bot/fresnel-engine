/** Trouble with the law: robberies, chases, races, and people who need to be somewhere else quickly. */
import type { SidewalkPed, TrafficAgent } from '../../../src/kits/urban/index';
import { pointAhead } from '../laneTrack';
import { GUARD, OFFICER, ROBBER } from './outfits';
import type { Script, Spot, Stage } from './stage';
import { between, type CurbsideEvent } from './types';

/** Deep, as the sky takes most of the colour out of a roof. */
const ARMOURED = 0x0f4a34;
const quiet = (stars: number | undefined): boolean => (stars ?? 0) === 0;

/** Officers get out of `car` and take whoever is left to it. True when all of them are aboard. */
function* arrests(s: Stage, car: TrafficAgent, who: SidewalkPed[]): Script {
  const cops = [s.out(car, who[0] ?? car, OFFICER), s.out(car, who[0] ?? car, OFFICER, 1.4)].filter((p) => p !== null);
  yield* s.until(() => {
    let there = 0;
    cops.forEach((c, i) => {
      const w = who[i % Math.max(1, who.length)];
      if (!w || s.go(c, w.x, w.z, 3.4, 1.2) <= 1.2) there++;
      if (w) s.face(c, w);
    });
    return there >= cops.length;
  }, 12);
  for (const w of who) if (w.mode === 'down') { w.mode = 'walk'; w.ko = w.injured = false; w.hp = 100; w.timer = 0; }
  yield* s.until(() => [...who, ...cops].map((p) => s.board(p, car, 1.7)).every(Boolean), 16);
}

function* heist(s: Stage, at: Spot, van: TrafficAgent, getaway: TrafficAgent): Script {
  const { hooks } = s;
  s.intensity = 0.75;
  /** Where it stood: the van itself may be driven off. */
  const here = { x: van.x, z: van.z, yaw: van.yaw };
  const back = s.off(van, 0, -(van.sim.body?.reach ?? 2.6) - 0.9);
  const guards = [s.person(s.off(van, 2.2, 1.4), GUARD), s.person(s.off(van, 2.3, -0.6), GUARD)].filter((p) => p !== null);
  const robbers = [s.person(back, ROBBER), s.person(s.off(van, 1.6, -4.4), ROBBER), s.person(s.off(getaway, 1.9, 1), ROBBER)].filter((p) => p !== null);
  for (const r of robbers) { r.suspect = true; r.temper = 'armed'; s.model(r)?.hold('smg'); }
  s.finally(() => { for (const r of robbers) s.model(r)?.hold(null); });
  van.hazards = true;
  hooks.loop('event-alarm', 'alarm', here.x, here.z);
  s.panic(here.x, here.z, 26);
  hooks.scanner(`Armoured van stopped near ${hooks.areaAt(here.x, here.z)}. Three armed.`);
  const bags = [s.put('bag', back.x, back.z, 0.4)];
  let taken = 0, played = false, loaded = 0, gone = false;
  // Never mind the bags: the player gets in at the wheel, with all of it in the back.
  s.also(() => {
    if (!s.taken(van)) return;
    gone = true;
    // Bags already taken aren't in it any more, and one lying by the door goes in with the rest.
    for (const b of bags) if (s.near(b, 6)) b.gone = true;
    hooks.pay(2600 - Math.min(taken, 1) * 1200, 'An armoured van, and what was in it');
    hooks.heat(2, 'Stole an armoured van');
    return false;
  });
  const provoked = (): boolean => gone || robbers.some((r) => r.mode === 'down' || s.heard('shot', r, 40)) || s.rammed(getaway) || s.taken(getaway) || (s.near(here, 9) && s.world.pace < 9);
  const standing = (): SidewalkPed[] => robbers.filter((r) => s.up(r) || r.mode === 'shoot' || r.mode === 'fight');
  const takeBag = (): void => {
    for (const b of bags) {
      if (b.gone || !s.near(b, s.deps.playerInCar ? 3 : 1.8)) continue;
      b.gone = true;
      taken++;
      hooks.pay(1200, 'Somebody else’s robbery');
      hooks.heat(1.6, 'Took money from the van');
    }
  };
  // They carry the bags from the van to the car, one after another.
  for (let trip = 0; trip < 3 && !played; trip++) {
    const r = robbers[trip % 2];
    if (!r) break;
    if (trip > 0) bags.push(s.put('bag', back.x, back.z, trip));
    const bag = bags[bags.length - 1];
    yield* s.until(() => {
      hooks.loop('event-alarm', 'alarm', here.x, here.z);
      guards.forEach((g) => { g.cower = 1; s.face(g, here); s.model(g)?.hail(0.3); });
      s.face(robbers[2] ?? r, { x: s.deps.playerX, z: s.deps.playerZ });
      takeBag();
      if (provoked()) played = true;
      if (played || bag.gone) return true;
      const left = s.go(r, getaway.x - Math.sin(getaway.yaw) * 2.6, getaway.z - Math.cos(getaway.yaw) * 2.6, 2.7, 1);
      bag.x = r.x + Math.sin(r.yaw) * 0.35;
      bag.z = r.z + Math.cos(r.yaw) * 0.35;
      bag.y = s.groundAt(bag.x, bag.z) + 0.55;
      if (left > 1) return false;
      bag.gone = true;
      loaded++;
      return true;
    }, 14);
    if (!played) yield* s.until(() => { hooks.loop('event-alarm', 'alarm', here.x, here.z); return s.go(r, back.x, back.z, 3.4, 0.8) <= 0.8 || provoked(); }, 8);
  }
  if (played) {
    // Somebody is in the way: they drop what they have and shoot.
    for (const b of bags) if (!b.gone) b.y = s.groundAt(b.x, b.z);
    s.intensity = 1;
    for (const r of standing()) s.deps.crowd.provoke(r, s.deps.playerX, s.deps.playerZ);
    const won = yield* s.until(() => {
      takeBag();
      hooks.loop('event-alarm', 'alarm', here.x, here.z);
      return standing().length === 0 || !s.near(here, 70);
    }, 55);
    if (won && standing().length === 0) {
      if (taken === 0 && !gone) {
        hooks.pay(900, 'You stopped the robbery');
        hooks.sting('pass');
        for (const g of guards) hooks.remember(g, 40);
      }
      hooks.gossip([taken || gone ? 'The van robbery by {area}? The robbers lost it to another robber.' : 'Somebody took on three gunmen by {area} {when}. On their own.'], here.x, here.z);
      const cops = s.send('police', here);
      if (cops) {
        yield* s.until(() => { takeBag(); return cops.call?.onScene === true || s.lost(cops); }, 40);
        if (!s.lost(cops) && cops.call) yield* arrests(s, cops, robbers.filter((r) => s.near(r, 200) && Math.hypot(r.x - here.x, r.z - here.z) < 45));
      }
      return;
    }
  }
  if (gone) hooks.gossip(['Three men stopped an armoured van by {area} {when}, and somebody else drove off in it.'], here.x, here.z);
  // Away, with whatever they have, and a police car after them.
  yield* s.until(() => standing().map((r) => s.board(r, getaway, 3.8)).every(Boolean), 9);
  for (const g of guards) g.cower = 0;
  if (gone || s.lost(getaway)) return;
  getaway.occupied = true;
  hooks.gossip(['They cleaned out an armoured van by {area} {when}. Broad daylight.', 'Three with guns, one van, by {area} {when}. Gone in a minute.'], here.x, here.z);
  s.free(getaway, 20, 60);
  const cop = s.send('police', getaway, 0);
  const before = getaway.damage.lastPlayerHit;
  const from = s.clock;
  let told = false;
  yield* s.until(() => {
    s.x = getaway.x;
    s.z = getaway.z;
    if (cop && !s.lost(cop) && Math.floor(s.clock / 4) !== Math.floor((s.clock - s.dt) / 4) && cop.call && !cop.call.follow) s.deps.traffic.redirect(cop, getaway.x, getaway.z);
    if (!told && getaway.damage.lastPlayerHit !== before) {
      told = true;
      s.tell('That slowed them down. Stop the car');
    }
    return s.lost(getaway) || getaway.hp < getaway.maxHp * 0.55 || s.clock - from > 50;
  }, 60);
  if (getaway.damage.lastPlayerHit !== before && (getaway.wrecked || getaway.hp < getaway.maxHp * 0.55)) {
    s.hold(getaway);
    getaway.hazards = true;
    for (let i = 0; i < loaded; i++) s.loot('bag', s.off(getaway, 1.6 + i * 0.6, -1.5 - i), 400, 'From the getaway car', () => hooks.heat(0.8, 'Kept the money'));
    hooks.pay(700, 'You stopped the getaway');
    hooks.sting('pass');
    yield* s.wait(16);
  }
}

function* chase(s: Stage, suspect: TrafficAgent, cop: TrafficAgent): Script {
  const { hooks, deps } = s;
  s.intensity = 0.8;
  s.free(suspect, 21, 80);
  suspect.speed = 18;
  cop.emergency = true;
  deps.traffic.pursue(cop, suspect, 12);
  cop.maxSpeed = 24;
  cop.speed = 18;
  hooks.scanner(`In pursuit near ${hooks.areaAt(suspect.x, suspect.z)}. Grey car, not stopping.`);
  const before = suspect.damage.lastPlayerHit;
  const out = s.between(24, 38);
  let spun = false;
  yield* s.until(() => {
    s.x = suspect.x;
    s.z = suspect.z;
    if (s.every(0.6)) s.panic(suspect.x, suspect.z, 9);
    if (suspect.loose) spun = true;
    return s.lost(suspect) || s.lost(cop) || suspect.hp < suspect.maxHp * 0.6 || (spun && suspect.speed < 2) || s.clock > out;
  }, 60);
  const byPlayer = suspect.damage.lastPlayerHit !== before;
  if (s.lost(suspect)) {
    if (byPlayer && suspect.wrecked) hooks.pay(300, 'You ended the chase');
    return;
  }
  // The game is up: out of the car and running, two of them, two ways.
  s.hold(suspect);
  suspect.hazards = true;
  suspect.occupied = false;
  const runners = [s.out(suspect, s.off(suspect, 6), ROBBER), s.out(suspect, s.off(suspect, -6), ROBBER)].filter((p) => p !== null);
  runners.forEach((r, i) => { r.suspect = true; r.yaw = suspect.yaw + (i ? 1.9 : -1.9); });
  if (byPlayer) { hooks.pay(300, 'You ended the chase'); hooks.sting('pass'); }
  else s.tell('They’re running. One of them has the money');
  let bag = false;
  const caught = new Set<SidewalkPed>();
  yield* s.until(() => {
    runners.forEach((r, i) => {
      if (caught.has(r)) return;
      if (r.mode === 'down') {
        caught.add(r);
        if (i === 0 && !bag && r.speed < 6) {
          bag = true;
          s.loot('bag', r, 250, 'Dropped by a runner');
        }
        if (s.near(r, 8)) hooks.pay(120, 'You caught one of them');
        return;
      }
      const speed = s.clock < out + 9 ? 4.9 : 3.6;
      if (s.go(r, r.x + Math.sin(r.yaw) * 5, r.z + Math.cos(r.yaw) * 5, speed, 0.1) !== Infinity && r.speed < speed * 0.4) r.yaw += s.rand() < 0.5 ? 1.2 : -1.2;
    });
    return caught.size === runners.length || runners.every((r) => caught.has(r) || !s.near(r, 80));
  }, 24);
  if (!s.lost(cop) && caught.size > 0 && cop.call) {
    s.deps.traffic.redirect(cop, runners[0].x, runners[0].z, 6, 30);
    if (yield* s.until(() => s.lost(cop) || cop.speed < 0.5, 12)) if (!s.lost(cop)) {
      s.hold(cop);
      yield* arrests(s, cop, [...caught]);
    }
  }
  hooks.gossip(['They bailed out of a moving car by {area} {when}. Police everywhere.'], suspect.x, suspect.z);
}

function* joyride(s: Stage, car: TrafficAgent): Script {
  const { hooks } = s;
  s.intensity = 0.7;
  s.free(car, 22, 90);
  car.emergency = true;
  hooks.scanner(`All units: one of our cars has been taken near ${hooks.areaAt(car.x, car.z)}. That is not an officer driving.`);
  const before = car.damage.lastPlayerHit;
  const until = s.between(45, 65);
  yield* s.until(() => {
    s.x = car.x;
    s.z = car.z;
    if (!car.inTurn && !car.loose) car.laneOffset += (Math.sin(s.clock * 1.7) * 2.2 + 0.6 - car.laneOffset) * Math.min(1, s.dt * 1.6);
    if (s.every(6)) hooks.sound('horn', car.x, car.z);
    if (s.every(0.7)) s.panic(car.x, car.z, 8);
    return s.lost(car) || car.hp < car.maxHp * 0.6 || s.clock > until;
  }, 70);
  if (s.taken(car)) {
    hooks.toast('It was stolen already. Now it’s yours');
    return;
  }
  if (car.wrecked) return;
  const stopped = car.damage.lastPlayerHit !== before;
  s.hold(car);
  car.emergency = false;
  car.hazards = true;
  car.occupied = false;
  const who = s.out(car, s.off(car, 5));
  if (stopped) {
    hooks.pay(450, 'You got their car back');
    hooks.sting('pass');
  } else s.tell('He’s left it running. Finders, keepers');
  if (who) {
    who.suspect = true;
    who.yaw = car.yaw + Math.PI;
    yield* s.until(() => { s.go(who, who.x + Math.sin(who.yaw) * 5, who.z + Math.cos(who.yaw) * 5, 4.4, 0.1); return who.mode !== 'walk' || !s.near(who, 60); }, 14);
  }
  hooks.gossip(['Some kid took a police car round {area} {when}. Sirens on the whole way.'], car.x, car.z);
  yield* s.until(() => s.lost(car), 14);
}

function* lift(s: Stage, at: Spot, who: SidewalkPed): Script {
  const { hooks } = s;
  s.intensity = 0.35;
  who.suspect = true;
  const bag = s.put('bag', who.x, who.z);
  const asked = yield* s.until(() => {
    s.face(who, { x: s.deps.playerX, z: s.deps.playerZ });
    s.model(who)?.hail(0.4);
    const h = s.off({ ...who, yaw: who.yaw }, 0.35);
    bag.x = h.x; bag.z = h.z; bag.y = s.groundAt(h.x, h.z) + 0.5; bag.yaw = who.yaw;
    if (s.near(who, 24) && s.every(7, 3)) s.say('Stranger', 'You. With the car. I’ll pay you to drive and not talk.', 4);
    return s.quit(who) || (s.deps.playerInCar && s.stopped(who, 8));
  }, 55);
  if (!asked) return;
  if (s.quit(who)) {
    if (s.near(who, 30)) { bag.gone = true; s.loot('bag', who, 600, 'He won’t miss it'); hooks.heat(0.6, 'Mugging'); }
    yield* s.wait(12);
    return;
  }
  // Round to the door of the player's car.
  const aboard = yield* s.until(() => {
    if (!s.deps.playerInCar || !s.near(who, 16)) return true;
    const left = s.go(who, s.deps.playerX, s.deps.playerZ, 3.8, 2.1);
    bag.x = who.x; bag.z = who.z;
    return left <= 2.1;
  }, 9);
  if (!aboard || !s.deps.playerInCar || !s.near(who, 9)) return;
  bag.gone = true;
  s.vanish(who);
  hooks.sound('door', s.deps.playerX, s.deps.playerZ);
  // Somewhere well away, by a road.
  const { graph } = s.deps;
  let to: { x: number; z: number } | null = null;
  for (let i = 0; i < 60 && !to; i++) {
    const e = s.pick(graph.edges);
    const p = graph.lanePosition(e, 0.5, 2.6);
    const d = s.world.far(p.x, p.z);
    if (d > 190 && d < 420 && e.style !== 'causeway') to = p;
  }
  if (!to) return;
  const { x, z } = to;
  s.guide(to);
  hooks.sting('go');
  s.say('Stranger', `${hooks.areaAt(x, z)}. Quickly, and I never met you.`, 5);
  hooks.heat(1.2, 'Driving a wanted man');
  s.marked = false;
  s.intensity = 0.7;
  const limit = s.clock + 105;
  let warned = false;
  const there = yield* s.until(() => {
    s.x = s.deps.playerX;
    s.z = s.deps.playerZ;
    if (!warned && s.clock > limit - 30) { warned = true; s.say('Stranger', 'Half a minute. Then I walk, and you get nothing.', 4); }
    return !s.deps.playerInCar || s.clock > limit || s.stopped({ x, z }, 13);
  }, 110);
  if (!s.deps.playerInCar) { hooks.toast('Your passenger has gone'); hooks.sting('fail'); return; }
  const p = s.person(s.off({ x: s.deps.playerX, z: s.deps.playerZ, yaw: 0 }, 2.4), ROBBER);
  if (there && s.near({ x, z }, 13)) {
    const pay = 500 + Math.round(Math.max(0, limit - s.clock)) * 6;
    s.say('Stranger', 'You never saw me. Neither did your seats.', 4);
    hooks.pay(pay, 'For driving and not talking');
    hooks.sting('pass');
  } else { s.say('Stranger', 'Too slow. I’ll walk.', 4); hooks.sting('fail'); }
  if (p) {
    p.yaw = at.yaw + 1.6;
    yield* s.until(() => { s.go(p, p.x + Math.sin(p.yaw) * 5, p.z + Math.cos(p.yaw) * 5, 2.6, 0.1); return !s.near(p, 40); }, 12);
  }
}

function* streetRace(s: Stage, at: Spot, racers: TrafficAgent[]): Script {
  const { hooks, deps } = s;
  s.intensity = 0.4;
  const watching = s.onlookers(5, s.off(at, 6.2), 2.2);
  const joined = yield* s.until(() => {
    racers.forEach((r, i) => {
      if (s.every(1.9, i * 0.7)) { hooks.sound('eng_high', r.x, r.z, 0.7, 0.9 + i * 0.15); s.smoke(r.x - Math.sin(r.yaw) * 2.3, 0.4, r.z - Math.cos(r.yaw) * 2.3, 0.6, 0xc9cdd2); }
    });
    if (s.near(at, 30) && s.every(9, 4)) hooks.toast('Street race: stop beside them to join');
    return s.deps.playerInCar && s.stopped(at, 14);
  }, 50);
  // Where it ends: along the road they face, and on.
  const { graph, traffic } = deps;
  const route = [racers[0].edge];
  let long = (1 - racers[0].t) * route[0].length;
  while (long < 520 && route.length < 60) {
    const last = route[route.length - 1];
    const outs = (graph.outgoing.get(last.to) ?? []).filter((e) => e.to !== last.from && !route.includes(e) && e.style !== 'causeway');
    if (outs.length === 0) break;
    outs.sort((a, b) => (b.dx * last.dx + b.dz * last.dz) - (a.dx * last.dx + a.dz * last.dz));
    route.push(outs[0]);
    long += outs[0].length;
  }
  if (long < 180) return;
  const end = route[route.length - 1];
  const line = graph.lanePosition(end, 0.7, 0);
  let gate = null;
  if (joined) {
    s.guide(line);
    hooks.sting('go');
    gate = s.put('arch', line.x, line.z, Math.atan2(end.dx, end.dz));
    for (const n of ['3', '2', '1']) { hooks.toast(`Race for $600 · ${n}`); hooks.sound('horn', at.x, at.z, 0.6); yield* s.wait(1); }
    hooks.toast('Go');
  }
  s.intensity = joined ? 0.95 : 0.6;
  s.marked = !joined;
  for (const w of watching) s.model(w)?.cheer(3);
  racers.forEach((r, i) => {
    s.free(r, 19 + i * 0.8 + s.rand(), 0);
    r.speed = 4;
    r.call = { route: [...route], stopT: 0.7, x: line.x, z: line.z, onScene: false, age: 0, held: 0, pass: null, squeeze: 0, follow: null };
  });
  const home: ('you' | TrafficAgent)[] = [];
  let far = 0;
  yield* s.until(() => {
    if (joined) { s.x = deps.playerX; s.z = deps.playerZ; } else { s.x = racers[0].x; s.z = racers[0].z; }
    if (s.every(0.8)) for (const r of racers) s.panic(r.x, r.z, 7);
    for (const r of racers) {
      if (home.includes(r)) continue;
      // Past slow traffic, down the middle.
      if (r.call && r.speed < 9) r.call.squeeze = 1;
      if (Math.hypot(r.x - line.x, r.z - line.z) < 12) { home.push(r); traffic.endCall(r); }
    }
    if (joined && !home.includes('you') && s.near(line, 11)) home.push('you');
    far = joined && !deps.playerInCar ? far + s.dt : 0;
    return home.includes('you') || home.length + racers.filter((r) => s.lost(r)).length >= racers.length || far > 4;
  }, 80);
  if (gate) s.x = line.x, s.z = line.z;
  if (joined) {
    if (home[0] === 'you') { hooks.pay(600, 'You won the street race'); hooks.sting('pass'); hooks.firework(line.x, 16, line.z, 1, 0.7, 0.2); }
    else { hooks.toast(home.includes('you') ? 'Second. They’ll be back another night' : 'They were gone before you got there'); hooks.sting('fail'); }
    if (s.rand() < 0.5) hooks.heat(1, 'Street racing');
  }
  hooks.gossip(['Racing through {area} {when}. Someone’s going to get hurt.', 'Did you hear those engines by {area}? Faster than the law allows.'], at.x, at.z);
  for (const r of racers) if (!s.lost(r)) r.maxSpeed = 13;
  yield* s.wait(3);
}

export const CRIME: readonly CurbsideEvent[] = [
  {
    id: 'van-heist', title: 'Armoured van robbery', size: 'big', group: 'crime', rules: { limit: 200 },
    when: (w) => (quiet(w.deps.wanted) && !w.deps.mountain ? (between(w.deps.hour, 8, 20) ? 1 : 0.35) : 0),
    run(s) {
      const at = s.spot({ min: 48, max: 100, length: 26 });
      const van = at && s.car(['van'], at, 3.2, ARMOURED);
      const ahead = van && pointAhead(s.deps.graph, van.edge, van.t, 12);
      const getaway = ahead && s.car(['muscle', 'sedan', 'sports'], ahead, 3, 0x22262c);
      return at && van && getaway ? heist(s, at, van, getaway) : null;
    },
  },
  {
    id: 'car-chase', title: 'Car chase across your route', size: 'big', group: 'crime', cooldown: 900,
    when: (w) => (quiet(w.deps.wanted) ? 1.1 : 0),
    run(s) {
      const at = s.spot({ min: 55, max: 110, length: 20 });
      const suspect = at && s.car(['sports', 'muscle', 'sedan'], at, 2.6, 0x7b8288);
      const cop = suspect && s.car(['police', 'police_suv'], { edge: at.edge, t: Math.max(0.05, at.t - 0.2) });
      return suspect && cop ? chase(s, suspect, cop) : null;
    },
  },
  {
    id: 'stolen-police-car', title: 'Stolen police car', size: 'big', group: 'crime',
    when: (w) => (quiet(w.deps.wanted) ? 0.7 : 0),
    run(s) {
      const at = s.spot({ min: 55, max: 110, length: 20 });
      const car = at && s.car(['police', 'police_suv'], at);
      return car ? joyride(s, car) : null;
    },
  },
  {
    id: 'getaway-lift', title: 'Someone needs a driver', size: 'big', group: 'errand', rules: { limit: 230, leave: 260 },
    when: (w) => (quiet(w.deps.wanted) && w.deps.playerInCar ? 0.9 : 0),
    run(s) {
      const at = s.spot({ min: 48, max: 95 });
      const who = at && s.person(s.off(at, 5.4), ROBBER);
      return at && who ? lift(s, at, who) : null;
    },
  },
  {
    id: 'street-race', title: 'Street race, room for one more', size: 'big', group: 'errand', rules: { limit: 190, leave: 420 },
    when: (w) => (quiet(w.deps.wanted) && w.deps.playerInCar && between(w.deps.hour, 19, 5) ? 1.4 : 0),
    run(s) {
      const at = s.spot({ min: 50, max: 105, length: 30 });
      if (!at) return null;
      const second = pointAhead(s.deps.graph, at.edge, at.t, -6.5) ?? at;
      const racers = [s.car(['sports', 'muscle', 'compact'], at, 3.4), s.car(['muscle', 'sports', 'compact', 'sedan'], second.edge === at.edge && second.t > 0 ? second : { edge: at.edge, t: Math.max(0.02, at.t - 6.5 / at.edge.length) }, 0.4)].filter((r) => r !== null);
      return racers.length === 2 ? streetRace(s, at, racers) : null;
    },
  },
];
