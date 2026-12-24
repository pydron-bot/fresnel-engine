/** The weather, the sea, the mountain and the night: what only some places have. */
import type { SidewalkPed, TrafficAgent } from '../../../src/kits/urban/index';
import { gapTo, pointAhead, straightOn } from '../laneTrack';
import { CREW, DOCKER, GUARD, LIFEGUARD, OFFICER, RANGER, ROBBER, WORKER } from './outfits';
import { barricade } from './mishaps';
import type { Thing } from './props';
import type { EventWorld, Script, Spot, Stage } from './stage';
import { between, type CurbsideEvent } from './types';

function* ghostCar(s: Stage, at: Spot, car: TrafficAgent): Script {
  const { hooks } = s;
  s.marked = false;
  s.intensity = 0.4;
  let fog = 0, want = 1, seen = 0;
  s.finally(() => hooks.fog(0));
  s.also(() => { fog += Math.sign(want - fog) * Math.min(Math.abs(want - fog), s.dt / 7); hooks.fog(fog); });
  hooks.toast('Fog’s coming in');
  yield* s.until(() => fog > 0.8, 12);
  // It comes towards you down the middle of the road without lights or a driver, and it stops for nothing.
  s.x = car.x;
  s.z = car.z;
  car.occupied = false;
  const back = s.deps.graph.reverseOf(at.edge);
  if (back && !s.lost(car) && s.along(at, { x: s.deps.playerX, z: s.deps.playerZ }) < 0) s.deps.traffic.standOnLane(car, back, 1 - at.t, 0.2);
  let met = false;
  yield* s.until(() => {
    const d = s.world.far(car.x, car.z);
    s.drive(car, 7.5, 0.2);
    s.x = car.x;
    s.z = car.z;
    if (d < 45) seen += s.dt;
    if (s.every(0.12)) s.smoke(car.x - Math.sin(car.yaw) * 2, 0.4, car.z - Math.cos(car.yaw) * 2, 1.2, 0xb9c4cc);
    if (s.every(3.1)) hooks.sound('eng_idle', car.x, car.z, 0.5, 0.55);
    // At arm's length it isn't there any more.
    if (d < 9) { met = true; return true; }
    return s.lost(car) || s.rammed(car) || (seen > 9 && s.world.hidden(car.x, car.z));
  }, 40);
  if (s.lost(car)) {
    // Somebody got in and drove it off. So there is somebody in it now.
    want = 0;
    yield* s.until(() => fog <= 0.02, 10);
    return;
  }
  s.deps.particles.burst({ x: car.x, y: s.groundAt(car.x, car.z) + 1, z: car.z, count: 34, speedMax: 3, upBias: 0.6, gravity: 0, lifeMin: 1, lifeMax: 2.6, sizeStart: 1.2, sizeEnd: 3.4, colorStart: 0xc9d3da, colorEnd: 0x9fabb5, additive: false });
  hooks.sound('wind', car.x, car.z, 1.2, 0.7);
  const { x, z } = car;
  s.away(car);
  if (met) hooks.toast('There was nobody in it');
  yield* s.wait(6);
  // Where it stood, there's something left.
  if (met || seen > 3) s.loot('bag', { x, z }, 333, 'Wet, and forty years old');
  hooks.gossip(['That car came through {area} again {when}. No lights. Nobody driving.', 'My uncle saw it too, by {area}. In the fog. He won’t talk about it.'], x, z);
  yield* s.wait(12);
  want = 0;
  yield* s.until(() => fog <= 0.02, 10);
}

function* meteors(s: Stage): Script {
  const { hooks, deps } = s;
  s.intensity = 0.3;
  s.marked = false;
  hooks.toast('Look up');
  hooks.scanner('Nothing to report. Except the sky. Have a look at the sky.');
  const radiant = s.rand() * 6.28;
  const gazers = new Map<SidewalkPed, number>();
  let said = 0, big = s.between(26, 38), fallen = false, wished = 0;
  for (let t = 0; t < 62; t += s.dt) {
    s.x = deps.playerX;
    s.z = deps.playerZ;
    const rate = Math.sin(Math.min(1, t / 62) * Math.PI);
    if (s.rand() < s.dt * (0.3 + rate * 2.6)) {
      // One streaks away from the same point in the sky as all the others.
      const a = radiant + s.between(-1.4, 1.4), h = s.between(120, 190), d = s.between(60, 170), fast = s.between(90, 150);
      const x = s.x + Math.sin(a) * d, z = s.z + Math.cos(a) * d, y = s.groundAt(s.x, s.z) + h;
      const bright = s.rand();
      for (let i = 0; i < 9; i++) s.deps.particles.emit({ x: x - Math.sin(a) * i * 2.1, y: y + i * 0.9, z: z - Math.cos(a) * i * 2.1, vx: Math.sin(a) * fast, vy: -fast * 0.42, vz: Math.cos(a) * fast, gravity: 0, drag: 0.6, life: 0.5 + bright * 0.6 - i * 0.03, sizeStart: (1.5 + bright * 1.4) * (1 - i * 0.09), sizeEnd: 0.1, colorStart: i < 3 ? 0xffffff : 0xbfe4ff, colorEnd: bright > 0.7 ? 0x7dffb0 : 0x6aa8ff, additive: true });
    }
    // Everybody stops and looks, for a while, one after another.
    if (gazers.size < 14 && s.every(0.8)) for (const p of s.bystanders(1, { x: s.x, z: s.z }, 45)) {
      gazers.set(p, s.clock + s.between(12, 25));
      if (said < 2 && s.near(p, 18)) { said++; s.say('Someone', s.pick(['Did you see that one?', 'Quick, make a wish.', 'There! And there!']), 3); }
    }
    for (const [p, until] of gazers) {
      if (s.clock > until || p.mode !== 'walk') { gazers.delete(p); s.dismiss(p); continue; }
      s.face(p, { x: p.x + Math.sin(radiant), z: p.z + Math.cos(radiant) });
      if (p.id % 3 === 0) s.film(p);
      else if (s.every(6, p.id * 1.3)) s.model(p)?.hail(1.6);
    }
    if (!fallen && t > big) {
      const spot = s.spot({ min: 45, max: 95 });
      if (!spot) { big += 3; } else {
        fallen = true;
        const hit = s.off(spot, s.between(-1.4, 1.4));
        for (let k = 0; k < 1.3; k += s.dt) {
          const left = 1 - k / 1.3, y = s.groundAt(hit.x, hit.z) + left * 150;
          const x = hit.x - Math.sin(radiant) * left * 130, z = hit.z - Math.cos(radiant) * left * 130;
          s.deps.particles.emit({ x, y, z, vx: 0, vy: 0, vz: 0, gravity: 0, life: 0.9, sizeStart: 3.4, sizeEnd: 0.3, colorStart: 0xffffff, colorEnd: 0xff9a3c, additive: true });
          s.deps.flashes.flash(x, y, z, 0xffd9a0, 6, 90, 0.1);
          yield;
        }
        hooks.sound('explosion', hit.x, hit.z, 0.9, 0.8);
        s.shakeFor(hit, 110, 0.6);
        s.dust(hit.x, hit.z, 2, 20, 0x8a7a68);
        s.panic(hit.x, hit.z, 18);
        s.x = hit.x; s.z = hit.z;
        for (let i = 0; i < 6; i++) { const a = i * 1.05; const r = s.put('rock', hit.x + Math.sin(a) * 1.3, hit.z + Math.cos(a) * 1.3, a, 0x4a4540); r.w = r.h = r.l = s.between(0.3, 0.6); }
        const stone = s.loot('rock', hit, 1200, 'A piece of the sky', () => { hooks.sting('pass'); wished = 1; });
        stone.color = 0x2a2322;
        stone.w = stone.l = 0.7; stone.h = 0.6;
        let hot = 1;
        s.also(() => { if (stone.gone) return false; hot = Math.max(0, hot - s.dt / 40); if (s.every(0.2)) s.smoke(stone.x, stone.y + 0.4, stone.z, 0.5 + hot * 0.6, 0x9a958f); if (hot > 0.3 && s.every(0.3)) s.deps.particles.emit({ x: stone.x, y: stone.y + 0.4, z: stone.z, vx: 0, vy: 0.4, vz: 0, gravity: 0, life: 0.6, sizeStart: 1.3 * hot, sizeEnd: 0.3, colorStart: 0xff7a2a, colorEnd: 0xb81f0a, additive: true }); });
        s.tell('That one came down');
        s.marked = true;
        yield* s.until(() => stone.gone, 45);
        break;
      }
    }
    yield;
  }
  hooks.gossip(['Did you see the sky {when}? It was raining stars.', wished ? 'Somebody picked up a meteorite by {area}. Still warm.' : 'One of them came down by {area}, I’m sure of it.'], s.x, s.z);
}

/** The quay's crane: an arm out of the sky with a load on it. */
function* craneDrop(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.55;
  const g = s.groundAt(at.x, at.z);
  const paint = s.pick([0xb5452c, 0x2c6f8a, 0x3f7a4a, 0xd1a02c]);
  const load = s.put('container', at.x, at.z, at.yaw + Math.PI / 2, paint, 17);
  const spreader = s.put('spreader', at.x, at.z, load.yaw, 0xffffff, 19.8);
  const signal = s.person(s.off(at, 6.2, -5), DOCKER);
  const below = s.off(at, -11);
  let swing = 0;
  const away = s.off(at, 14);
  s.hint('There’s a container swinging over the road', 80);
  const ropes = (): void => {
    for (const k of [-1, 1]) s.show('box', spreader.x + Math.sin(load.yaw) * k * 2.4, spreader.y + 9, spreader.z + Math.cos(load.yaw) * k * 2.4, load.yaw, 0x22252a, 0.06, 18, 0.06);
  };
  let snapped = false;
  const goes = s.between(9, 13);
  yield* s.until(() => {
    const k = Math.min(1, s.clock / 9), e = k * k * (3 - 2 * k);
    swing = Math.sin(s.clock * 1.25) * (0.05 + k * 0.1);
    const x = away.x + (at.x - away.x) * e, z = away.z + (at.z - away.z) * e;
    Object.assign(spreader, { x, z, y: g + 19.8 });
    Object.assign(load, { x: x + Math.cos(at.yaw) * swing * 18, z: z - Math.sin(at.yaw) * swing * 18, y: g + 17 - e * 4, roll: swing * 0.8 });
    spreader.x = load.x; spreader.z = load.z; spreader.y = load.y + 2.8; spreader.roll = load.roll;
    ropes();
    if (signal) { s.face(signal, load); if (s.every(1.2)) s.model(signal)?.hail(0.9); }
    if (s.clock > goes - 3 && !snapped) {
      if (s.every(0.5)) { hooks.sound('knock', load.x, load.z, 1.4, 0.5); hooks.sparks(load.x, load.y + 2.8, load.z, 1); }
      if (s.near(load, 26) && s.every(3)) s.say('Docker', 'From under! Get out from UNDER!', 3);
      if (s.every(1)) s.panic(at.x, at.z, 17);
    }
    return s.clock > goes;
  }, 16);
  snapped = true;
  hooks.sound('airhorn', at.x, at.z);
  let v = 0;
  yield* s.until(() => { v += 12 * s.dt; load.y -= v * s.dt; load.roll += s.dt * 0.12; spreader.y += s.dt * 3; ropes(); return load.y <= g; }, 4);
  load.y = g;
  load.roll = 0.035;
  hooks.sound('crash_heavy', at.x, at.z, 1.5, 0.75);
  hooks.sound('explosion', at.x, at.z, 0.6, 1.4);
  s.shakeFor(at, 80, 1);
  s.dust(at.x, at.z, 3, 26);
  s.solid('load', { x: load.x, z: load.z, yaw: load.yaw }, 2.5, 6.1, 2.6);
  for (const a of s.deps.traffic.agents) if (!a.away && !a.sceneLocked && Math.hypot(a.x - load.x, a.z - load.z) < 4) { s.deps.traffic.wake(a); s.deps.traffic.damageAgent(a, a.maxHp * 0.8, 9, false); }
  if (s.near(load, 3.6)) hooks.hurt(s.deps.playerInCar ? 25 : 80);
  s.close(at.edge);
  s.intensity = 0.35;
  s.panic(at.x, at.z, 24);
  // Burst open at one end: it is full of something.
  const what = s.pick([['crate', 'Televisions', 180], ['crate', 'Trainers', 120], ['duck', 'Four thousand rubber ducks', 5]] as const);
  s.tell(`${what[1]}, all over the road`);
  const crew = [signal, s.person(s.off(at, 7, 9), DOCKER), s.person(s.off(at, 7, -11), DOCKER)].filter((p) => p !== null);
  const goods: Thing[] = [];
  for (let i = 0; i < (what[0] === 'duck' ? 9 : 6); i++) {
    const p = s.off({ x: load.x, z: load.z, yaw: load.yaw }, s.between(-1, 1), 3.4 + s.rand());
    const t = s.loot(what[0], p, what[2], what[1], () => { hooks.heat(0.25, 'Helped yourself'); });
    if (what[0] === 'duck') t.color = 0xf6cf2e;
    else t.w = t.h = t.l = 0.6;
    s.throw(t, Math.sin(load.yaw) * s.between(1, 6) + s.between(-2, 2), s.between(2, 5), Math.cos(load.yaw) * s.between(1, 6) + s.between(-2, 2), 0);
    goods.push(t);
  }
  barricade(s, at, 17);
  barricade(s, at, -17);
  s.onlookers(5, below, 4);
  hooks.gossip([`A container came off the crane by {area} {when}. ${what[1]}, everywhere.`], at.x, at.z);
  // They pick up what nobody else does.
  yield* s.until(() => {
    crew.forEach((c, i) => {
      const left = goods.filter((t) => !t.gone);
      const t = left[i % Math.max(1, left.length)];
      if (!t) return;
      if (s.go(c, t.x, t.z, 1.8, 0.9) <= 0.9 && s.clock > goes + 9) t.gone = true;
    });
    return goods.every((t) => t.gone) && s.clock > goes + 25;
  }, 55);
  // Up it goes again.
  s.soft('load');
  load.roll = 0;
  yield* s.until(() => {
    if (spreader.y > load.y + 2.85) { spreader.y -= s.dt * 5; if (spreader.y <= load.y + 2.85) hooks.sound('knock', load.x, load.z, 1.4, 0.6); }
    else { load.y += s.dt * 2.6; spreader.y = load.y + 2.8; }
    ropes();
    return load.y > g + 34;
  }, 30);
  load.gone = spreader.gone = true;
}

function* smugglers(s: Stage, at: Spot, van: TrafficAgent, buyer: TrafficAgent): Script {
  const { hooks } = s;
  s.intensity = 0.45;
  s.marked = false;
  const mid = s.off(at, 5.6, 5);
  const men = [s.person(s.off(at, 5.2, 3.4), ROBBER), s.person(s.off(at, 6.4, 3.6), DOCKER), s.person(s.off(at, 5.4, 7), ROBBER), s.person(s.off(at, 6.6, 7.2), CREW)].filter((p) => p !== null);
  if (men.length < 2) return;
  for (const m of men) { m.suspect = true; m.temper = 'armed'; }
  men.forEach((m, i) => { if (i % 2 === 0) s.model(m)?.hold('pistol'); });
  s.finally(() => { for (const m of men) s.model(m)?.hold(null); });
  const crates = [0, 1, 2, 3].map((i) => { const p = s.off(at, 5.2 + (i % 2) * 0.95, 4.8 + Math.floor(i / 2) * 0.95); const c = s.put('crate', p.x, p.z, at.yaw); c.w = c.h = c.l = 0.8; return c; });
  const purse = s.off(at, 7, 5.6);
  const bag = s.put('bag', purse.x, purse.z);
  let noticed = false, found = false;
  const deal = s.between(38, 52);
  yield* s.until(() => {
    men.forEach((m, i) => { if (m.mode === 'walk') s.face(m, i < 2 ? crates[3] : crates[0]); });
    const d = s.world.far(mid.x, mid.z);
    if (!found && d < 34) { found = true; s.marked = true; hooks.toast('A night delivery. You weren’t meant to see it'); }
    if (d < 11 || s.rammed(van) || s.rammed(buyer) || s.heard('shot', mid, 60) || s.heard('horn', mid, 24) || men.some((m) => m.mode === 'down')) noticed = true;
    return noticed || s.clock > deal;
  }, 60);
  if (noticed) {
    s.intensity = 1;
    s.say('Smuggler', 'Who’s that? GET RID OF THEM!', 3);
    men.forEach((m) => { if (m.mode === 'walk') { s.model(m)?.hold('pistol'); s.deps.crowd.provoke(m, s.deps.playerX, s.deps.playerZ); } });
    let got = 0;
    const alive = (): SidewalkPed[] => men.filter((m) => m.mode !== 'down');
    yield* s.until(() => {
      if (!bag.gone && s.near(bag, s.deps.playerInCar ? 3 : 1.8)) { bag.gone = true; got++; hooks.pay(1500, 'Their money'); hooks.sound('cash', bag.x, bag.z); }
      for (const c of crates) if (!c.gone && s.near(c, s.deps.playerInCar ? 3 : 1.6)) { c.gone = true; got++; hooks.pay(220, 'Contraband'); }
      return (alive().length === 0 && got >= 5) || !s.near(mid, 75);
    }, 60);
    if (alive().length === 0) { hooks.sting('pass'); hooks.pay(600, 'You broke up the handover'); }
    hooks.scanner(`Shots on the quay near ${hooks.areaAt(mid.x, mid.z)}. Looks like a handover that went wrong.`);
    hooks.gossip(['Shots on the quay {when}. Nobody saw anything, of course.', 'Something happened by {area} {when}. The customs men were very pleased.'], mid.x, mid.z);
    for (const c of [van, buyer]) if (!s.lost(c)) { c.occupied = true; }
    return;
  }
  // The other way to profit: let them, and follow the money.
  yield* s.until(() => men.map((m, i) => s.board(m, i < 2 ? van : buyer, 1.9)).every(Boolean), 12);
  for (const c of crates) c.gone = true;
  bag.gone = true;
  s.free(van, 14);
  s.free(buyer, 15);
  if (!found) return;
  hooks.toast('One of them has the cash. Stop the van');
  const before = van.damage.lastPlayerHit;
  yield* s.until(() => { s.x = van.x; s.z = van.z; return s.lost(van) || (van.damage.lastPlayerHit !== before && van.hp < van.maxHp * 0.6); }, 45);
  if (van.damage.lastPlayerHit !== before) { s.loot('bag', s.off(van, 2, -3), 1500, 'Their money', () => hooks.sting('pass')); yield* s.wait(14); }
}

/** Some water in front of the player to look at, `out` m from the shore. */
function seaBeyond(w: EventWorld, out: number, min: number, max: number): { x: number; z: number } | null {
  const shore = w.deps.shore;
  if (!shore) return null;
  const facing = Math.atan2(w.headX, w.headZ);
  for (let r = min; r <= max; r += 14) for (let i = 0; i < 16; i++) {
    const a = facing + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.392;
    const x = w.deps.playerX + Math.sin(a) * r, z = w.deps.playerZ + Math.cos(a) * r;
    const d = shore(x, z);
    if (d < -out && d > -out - 60) return { x, z };
  }
  return null;
}

function* waterspout(s: Stage, from: { x: number; z: number }): Script {
  const { hooks } = s;
  s.intensity = 0.6;
  s.x = from.x;
  s.z = from.z;
  const w = s.water('spout', from.x, from.z, 0.5);
  w.strength = 6;
  const drift = s.rand() * 6.28;
  let dir = drift, near = 0;
  hooks.toast('Waterspout, out at sea');
  hooks.scanner('Coast guard: waterspout off the shore. Off the beach, please, and out of the water.');
  s.panic(s.deps.playerX, s.deps.playerZ, 0);
  const runners = new Set<SidewalkPed>();
  for (let t = 0; t < 58; t += s.dt) {
    const k = Math.min(1, t / 9) * Math.min(1, (58 - t) / 8);
    w.size = 2 + k * 9;
    w.strength = 8 + k * 88;
    dir += Math.sin(s.clock * 0.31) * 0.5 * s.dt;
    // It wanders along the coast and towards it, and turns back where the water ends.
    const x = w.x + Math.sin(dir) * 5.5 * s.dt, z = w.z + Math.cos(dir) * 5.5 * s.dt;
    const d = s.deps.shore!(x, z);
    if (d > -7) dir += 1.7 * s.dt * 3;
    else { w.x = x; w.z = z; }
    if (d < -80) dir = Math.atan2(s.deps.playerX - w.x, s.deps.playerZ - w.z);
    s.x = w.x;
    s.z = w.z;
    hooks.loop('event-spout', 'wind', w.x, w.z, 2 * k, 0.7);
    if (s.every(0.05)) { const a = s.rand() * 6.28; s.deps.particles.emit({ x: w.x + Math.sin(a) * 3.4, y: w.y + 0.4, z: w.z + Math.cos(a) * 3.4, vx: Math.cos(a) * 7, vy: 3.4 * k, vz: -Math.sin(a) * 7, gravity: -3, drag: 0.8, life: 1.1, sizeStart: 2.2, sizeEnd: 6, colorStart: 0xf0f6f8, colorEnd: 0xb9cad2, additive: false, alpha: 0.9 }); }
    // Whoever is on the sand runs inland.
    for (const p of s.deps.crowd.pedestrians) if (!runners.has(p) && p.mode === 'walk' && !p.sceneLocked && Math.hypot(p.x - w.x, p.z - w.z) < 60) { runners.add(p); s.deps.crowd.scare(p, w.x, w.z, 7); }
    near = 1 - s.world.far(w.x, w.z) / 26;
    if (near > 0) { hooks.shake(near * 0.3); hooks.drag(1 - near * 0.4); if (near > 0.72 && s.every(0.5)) hooks.hurt(12); }
    yield;
  }
  w.gone = true;
  // It drops what it picked up.
  const beach = s.deps.graph.nearestLane(w.x, w.z, 200);
  if (beach) {
    const p = s.deps.graph.lanePosition(beach.edge, beach.t, 0);
    s.x = p.x;
    s.z = p.z;
    if (s.near(p, 180)) {
      hooks.toast('It’s raining fish. And somebody’s cool box');
      for (let i = 0; i < 9; i++) { const f = s.put('bag', p.x + s.between(-8, 8), p.z + s.between(-8, 8), s.rand() * 6, 0x9fb6c4, 24 + i * 5); f.w = 0.35; f.h = 0.2; f.l = 0.8; s.throw(f, 0, 0, 0, 0.02); }
      yield* s.wait(4);
      s.loot('crate', p, 260, 'Out of the sky');
      yield* s.wait(16);
    }
  }
  hooks.gossip(['A waterspout, off {area}, {when}. It rained FISH.', 'Did you see that thing out at sea? I’m not swimming this week.'], s.x, s.z);
}

function* sharkSighting(s: Stage, out: { x: number; z: number }): Script {
  const { hooks } = s;
  s.intensity = 0.45;
  s.x = out.x;
  s.z = out.z;
  s.finally(() => hooks.shark(null));
  // Where somebody stands to look at that water.
  let bx = out.x, bz = out.z;
  for (let i = 0; i < 60 && s.deps.shore!(bx, bz) < 3; i++) {
    const e = 2, gx = s.deps.shore!(bx + e, bz) - s.deps.shore!(bx - e, bz), gz = s.deps.shore!(bx, bz + e) - s.deps.shore!(bx, bz - e), n = Math.hypot(gx, gz) || 1;
    bx += (gx / n) * 1.6;
    bz += (gz / n) * 1.6;
  }
  const guard = s.person({ x: bx, z: bz }, LIFEGUARD);
  hooks.toast('A fin, off the beach');
  hooks.scanner('Shark off the beach. Everybody out of the water. Not a drill.');
  let a = s.rand() * 6.28, paid = false, swam = 0;
  const watching = s.onlookers(7, { x: bx, z: bz }, 3.5);
  for (let t = 0; t < 52; t += s.dt) {
    a += s.dt * 0.32;
    const r = 13 + Math.sin(s.clock * 0.3) * 6;
    const x = out.x + Math.sin(a) * r, z = out.z + Math.cos(a) * r;
    hooks.shark({ x, z, heading: a + Math.PI / 2 });
    s.x = x;
    s.z = z;
    if (guard) { s.face(guard, { x, z }); if (s.every(1.6)) s.model(guard)?.hail(0.9); if (s.every(5)) hooks.sound('airhorn', guard.x, guard.z, 0.7, 1.4); }
    for (const p of watching) if (p.mode === 'walk' && s.every(4, p.id)) s.model(p)?.hail(0.8);
    const sw = s.deps.swimmer;
    if (sw && (s.deps.offshore ?? 0) > 2) {
      swam += s.dt;
      if (guard && swam > 1 && s.every(6)) s.say('Lifeguard', 'OUT! Are you mad? GET OUT OF THE WATER!', 3);
      if (Math.hypot(sw.x - x, sw.z - z) < 4 && !paid) {
        // Close enough to touch: it lets go of what it has caught, and of nothing else if they are quick.
        paid = true;
        hooks.hurt(35);
        hooks.pay(500, 'You swam with it and came back');
        for (const p of guard ? [guard] : watching) hooks.remember(p, 20);
      }
    }
    yield;
  }
  hooks.gossip([paid ? 'Some lunatic swam with the shark off {area}. SWAM with it.' : 'There was a shark off {area} {when}. Six metres. At least.'], bx, bz);
}

function* bearAtBin(s: Stage, at: Spot): Script {
  const { hooks } = s;
  const bin = s.off(at, 6.6);
  const bear = hooks.beast('bear', bin.x, bin.z);
  if (!bear) return;
  s.intensity = 0.4;
  s.finally(() => { bear.mode = 'walk'; bear.timer = 8; bear.goalX = bear.x + 30; bear.goalZ = bear.z + 20; hooks.beast('bear', 0, 0, bear); });
  const drum = s.put('barrel', bin.x, bin.z, 0, 0x4a5a4c);
  const facing = Math.atan2(at.x - bin.x, at.z - bin.z);
  s.hint('A bear’s in the bins. A horn would do it');
  const ranger = s.person(s.off(at, 5, -17), RANGER);
  const watchers = s.onlookers(3, s.off(at, 5, 15), 1.6);
  let tipped = false, scared = false, angry = 0, roared = false;
  yield* s.until(() => {
    // Busy with the bin until somebody makes it stop: it isn't afraid of a car on its own.
    if (!scared) {
      bear.x = bin.x + Math.sin(facing) * 1.4;
      bear.z = bin.z + Math.cos(facing) * 1.4;
      bear.heading = facing + Math.PI + Math.sin(s.clock * 1.6) * 0.14;
      bear.mode = 'graze';
      bear.timer = 1;
      bear.frozeOnce = true;
      if (!tipped && s.clock > 5) { tipped = true; drum.roll = Math.PI / 2; drum.y += 0.29; drum.yaw = facing + 1; hooks.sound('knock', bin.x, bin.z, 1.4, 0.6); for (let i = 0; i < 6; i++) { const b = s.put(i % 2 ? 'bag' : 'box', bin.x + s.between(-1.6, 1.6), bin.z + s.between(-1.6, 1.6), s.rand() * 6, s.pick([0x2c3230, 0xd8cfb8, 0xb5452c])); b.w = b.h = b.l = i % 2 ? 0.7 : 0.25; } }
      if (s.every(1.3)) { hooks.sound('knock', bin.x, bin.z, 0.6, 0.8 + s.rand() * 0.4); s.dust(bin.x, bin.z, 0.3, 3); }
      const close = s.world.far(bear.x, bear.z);
      // On foot, too near: it turns round and says so. Then it means it.
      if (!s.deps.playerInCar && close < 8) {
        angry += s.dt;
        bear.heading = Math.atan2(s.deps.playerX - bear.x, s.deps.playerZ - bear.z);
        if (!roared) { roared = true; hooks.sound('truck_idle', bear.x, bear.z, 1, 0.5); hooks.toast('It has seen you. Back away'); }
        if (angry > 1.8 && close < 3.4 && s.every(1.1)) { hooks.hurt(28); hooks.shake(0.5); hooks.sound('punch', bear.x, bear.z); }
      } else if (roared && close > 11) roared = false;
      if (s.heard('horn', bear, 34) || s.heard('shot', bear, 60) || s.heard('blast', bear, 90) || (ranger && s.clock > 46)) scared = true;
    }
    if (ranger) {
      const post = s.off(at, 5, -8);
      if (s.go(ranger, post.x, post.z, 1.8, 0.5) <= 0.5) { s.face(ranger, bear); if (s.every(1.9)) s.model(ranger)?.hail(1); }
    }
    return scared;
  }, 60);
  if (!scared) return;
  const mine = s.heard('horn', bear, 40);
  bear.mode = 'flee';
  bear.timer = 6;
  const n = Math.hypot(bear.x - at.x, bear.z - at.z) || 1;
  bear.awayX = (bear.x - at.x) / n;
  bear.awayZ = (bear.z - at.z) / n;
  hooks.sound('scream', at.x, at.z, 0.3, 0.6);
  if (mine) { hooks.pay(200, 'You saw the bear off'); hooks.sting('pass'); if (ranger) { hooks.remember(ranger, 35); s.model(ranger)?.cheer(2.4); } for (const w of watchers) hooks.remember(w, 10); }
  hooks.gossip([mine ? 'Somebody saw the bear off by {area} {when}. With a car horn!' : 'That bear had every bin in {area} over {when}.'], at.x, at.z);
  yield* s.wait(5.5);
}

/** Stones, or snow, off the hill and over the road. How the road is cleared is the same. */
function* slide(s: Stage, at: Spot, snow: boolean): Script {
  const { hooks } = s;
  s.intensity = snow ? 0.7 : 0.55;
  const uphill = s.groundAt(s.off(at, 16).x, s.off(at, 16).z) >= s.groundAt(s.off(at, -16).x, s.off(at, -16).z) ? 1 : -1;
  const kind = snow ? 'heap' : 'rock';
  let down = 0;
  if (snow) {
    // There's a siren for it, and time to get clear.
    s.hint('Avalanche warning. Stay off the bend ahead', 80);
    hooks.scanner(`Avalanche warning at ${hooks.areaAt(at.x, at.z)}. Listen for the siren, keep off the road.`);
    const flag = s.person(s.off(at, 4.6, -24), RANGER);
    s.panic(at.x, at.z, 40);
    yield* s.until(() => { hooks.loop('event-siren', 'siren_fire', at.x, at.z, 1.3, 0.6); if (flag) { s.face(flag, { x: s.deps.playerX, z: s.deps.playerZ }); if (s.every(1)) s.model(flag)?.hail(0.8); } return s.clock > 11 || s.heard('blast', at, 120) || s.heard('shot', at, 70); }, 14);
  } else {
    for (let t = 0; t < 2.2; t += s.dt) { if (s.every(0.3)) { const p = s.off(at, uphill * 7, s.between(-7, 7)); s.dust(p.x, p.z, 0.5, 3); hooks.sound('knock', p.x, p.z, 0.8, 0.6); } yield; }
  }
  s.close(at.edge);
  hooks.sound(snow ? 'thunder' : 'crash_heavy', at.x, at.z, 1.5, 0.7);
  const n = snow ? 17 : 19;
  const pile: Thing[] = [];
  s.shakeFor(at, 90, snow ? 0.9 : 0.6);
  for (let i = 0; i < n; i++) {
    const from = s.off(at, uphill * s.between(13, 19), s.between(-8, 8));
    const t = s.put(kind, from.x, from.z, s.rand() * 6.28, snow ? 0xf4f8fb : s.pick([0x8a8378, 0x74706a, 0x9a8f7e]), snow ? 2.5 : 5);
    const big = snow ? s.between(0.9, 1.5) : s.between(0.6, 1.7);
    t.w = t.l = big;
    t.h = snow ? big * 0.75 : big;
    const v = uphill * s.between(6.5, 12.5);
    s.throw(t, Math.cos(at.yaw) * v, snow ? 0.5 : 2, -Math.sin(at.yaw) * v, snow ? 0 : -0.1);
    pile.push(t);
    down++;
    if (i % 2 === 0) {
      s.deps.particles.burst({ x: from.x, y: s.groundAt(from.x, from.z) + 1, z: from.z, count: snow ? 12 : 6, speedMin: 2, speedMax: 8, gravity: -2, drag: 0.8, lifeMin: 1, lifeMax: 2.8, sizeStart: 0.8, sizeEnd: snow ? 4.6 : 2.4, colorStart: snow ? 0xffffff : 0x9a8f7e, colorEnd: snow ? 0xdfe8ee : 0x8a8276, additive: false });
      for (const a of s.deps.traffic.agents) if (!a.away && !a.sceneLocked && Math.hypot(a.x - at.x, a.z - at.z) < 7) { s.deps.traffic.wake(a); a.sim.vx += Math.cos(at.yaw) * uphill * 3; a.sim.vz -= Math.sin(at.yaw) * uphill * 3; }
      if (s.near(at, 9) && s.every(0.3)) { hooks.hurt(snow ? 6 : 11); hooks.drag(0.2); }
    }
    if (i % 3 === 0) hooks.sound(snow ? 'thunder' : 'crash_mid', at.x, at.z, 0.9, 0.6 + s.rand() * 0.4);
    yield* s.wait(0.13);
  }
  yield* s.wait(2);
  s.solid('pile', at, 9, 5, 1.6);
  s.tell(snow ? 'The road’s under snow' : 'The road’s blocked');
  hooks.gossip([snow ? 'Half the mountain came down on the road by {area} {when}.' : 'Rocks on the road by {area} again {when}. One day it’ll be a car.'], at.x, at.z);
  barricade(s, at, 15);
  barricade(s, at, -15);
  s.intensity = 0.3;
  // The plough for snow, a truck and two with shovels for stone. The player can be quicker: through it hard, or blown up.
  const digger = s.car(snow ? ['snowplough', 'garbage_truck', 'pickup'] : ['pickup', 'garbage_truck', 'van'], { edge: at.edge, t: Math.max(0.03, at.t - 40 / at.edge.length) }, 1.6);
  const men = [s.person(s.off(at, 3, -11), WORKER), s.person(s.off(at, -3, -11), WORKER)].filter((p) => p !== null);
  if (digger) digger.hazards = true;
  let cleared = 0, mine = 0;
  yield* s.until(() => {
    if (digger && !s.lost(digger)) {
      const left = -s.along(at, digger);
      s.drive(digger, left > 9 ? 6 : 0, 1.6);
      if (s.every(1.7) && left < 12) hooks.sound('truck_run', digger.x, digger.z, 0.7);
    }
    men.forEach((m, i) => {
      const t = pile.find((p) => !p.gone);
      if (!t) return;
      const to = s.off(at, i ? -2.4 : 2.4, -4);
      if (s.go(m, to.x, to.z, 1.9, 0.6) <= 0.6) { s.face(m, at); if (s.every(1.4, i * 0.7)) { s.model(m)?.hail(0.5); s.dust(to.x, to.z, 0.35, 4, snow ? 0xffffff : 0x8a8276); } }
    });
    if (s.heard('blast', at, 14) && s.every(0.4)) { mine += 5; cleared = Math.min(n, cleared + 5); s.dust(at.x, at.z, 2.4, 24, snow ? 0xffffff : 0x8a8276); }
    else if (s.every(2.1)) cleared++;
    for (let i = 0; i < Math.min(n, cleared); i++) { const t = pile[i]; if (t.gone) continue; t.h *= Math.exp(-s.dt * 2); t.w = t.l = t.l * Math.exp(-s.dt); if (t.h < 0.08) t.gone = true; }
    return pile.every((p) => p.gone);
  }, 75);
  s.soft('pile');
  if (mine > 5) { hooks.pay(400, 'You cleared the road'); hooks.sting('pass'); for (const m of men) hooks.remember(m, 20); }
  if (digger) yield* s.until(() => men.map((m) => s.board(m, digger)).every(Boolean), 10);
}

/** Somebody leaves without something. What the player does about it, they remember. */
function* wallet(s: Stage, who: SidewalkPed): Script {
  const { hooks } = s;
  s.marked = false;
  s.intensity = 0.1;
  const inside = 40 + Math.round(s.rand() * 30) * 10;
  const purse = s.put('bag', who.x, who.z, s.rand() * 6, 0x6b4226);
  purse.w = purse.h = purse.l = 0.36;
  s.x = who.x;
  s.z = who.z;
  const seen = yield* s.until(() => {
    s.go(who, who.x + Math.sin(who.yaw) * 5, who.z + Math.cos(who.yaw) * 5, 1.3, 0.1);
    return s.quit(who) || !s.near(purse, 60) || (!s.deps.playerInCar && s.near(purse, 1.6));
  }, 45);
  if (!seen || !s.near(purse, 1.6)) return;
  purse.gone = true;
  hooks.sound('pickup', purse.x, purse.z);
  hooks.toast(`A wallet with $${inside}. Its owner is just ahead`);
  s.marked = true;
  let given = false;
  yield* s.until(() => {
    s.x = who.x;
    s.z = who.z;
    s.go(who, who.x + Math.sin(who.yaw) * 5, who.z + Math.cos(who.yaw) * 5, 1.1, 0.1);
    if (s.near(who, 2.1) && who.mode === 'walk') given = true;
    return given || s.quit(who) || !s.near(who, 45);
  }, 40);
  if (given) {
    s.face(who, { x: s.deps.playerX, z: s.deps.playerZ });
    s.model(who)?.cheer(2);
    s.say('Stranger', 'My wallet! You could have kept it. Here.', 4);
    hooks.pay(Math.round(inside * 0.4), 'An honest person');
    hooks.remember(who, 45);
    hooks.gossip(['Someone gave a wallet back by {area}. With the money IN it.'], who.x, who.z);
    yield* s.wait(3);
  } else {
    hooks.pay(inside, 'Finders, keepers');
    hooks.remember(who, -40);
  }
}

function* parcelThief(s: Stage, at: Spot, thief: SidewalkPed, owner: SidewalkPed): Script {
  const { hooks } = s;
  s.intensity = 0.25;
  const box = s.put('crate', thief.x, thief.z);
  box.w = box.h = box.l = 0.5;
  thief.suspect = true;
  thief.yaw = at.yaw + (s.world.ahead(at.x + Math.sin(at.yaw) * 20, at.z + Math.cos(at.yaw) * 20) > 0 ? Math.PI : 0);
  s.say('Shopkeeper', 'Stop him! That’s not his!', 3);
  hooks.sound('scream', owner.x, owner.z, 0.6, 1.1);
  let dropped = false;
  yield* s.until(() => {
    if (owner.mode === 'walk') { if (s.clock < 5) s.go(owner, thief.x, thief.z, 2.6, 1); else { s.face(owner, thief); if (s.every(2)) s.model(owner)?.hail(0.9); } }
    if (thief.mode === 'walk') {
      s.go(thief, thief.x + Math.sin(thief.yaw) * 5, thief.z + Math.cos(thief.yaw) * 5, 3.9, 0.1);
      if (thief.speed < 1.4 && s.every(0.5)) thief.yaw += s.rand() < 0.5 ? 1.3 : -1.3;
      Object.assign(box, { x: thief.x + Math.sin(thief.yaw) * 0.4, z: thief.z + Math.cos(thief.yaw) * 0.4, y: s.groundAt(thief.x, thief.z) + 0.9, yaw: thief.yaw });
      s.x = thief.x;
      s.z = thief.z;
    }
    // Knocked down, shot at, or simply caught up with.
    dropped = s.quit(thief) || (!s.deps.playerInCar && s.near(thief, 1.5));
    return dropped || !s.near(thief, 90);
  }, 40);
  if (!dropped) { box.gone = true; hooks.gossip(['They robbed the shop by {area} {when}, and everybody just stood there.'], owner.x, owner.z); return; }
  box.y = s.groundAt(box.x, box.z);
  if (thief.mode === 'walk') s.deps.crowd.scare(thief, s.deps.playerX, s.deps.playerZ, 9);
  hooks.toast('He dropped it. Yours to give back, or not');
  const took = yield* s.until(() => s.near(box, s.deps.playerInCar ? 2.8 : 1.6), 25);
  if (!took) return;
  box.gone = true;
  hooks.sound('pickup', box.x, box.z);
  s.x = owner.x;
  s.z = owner.z;
  const back = yield* s.until(() => { if (owner.mode === 'walk') s.face(owner, { x: s.deps.playerX, z: s.deps.playerZ }); return owner.mode === 'down' || s.near(owner, s.deps.playerInCar ? 6 : 2.6); }, 28);
  if (back && owner.mode !== 'down') { hooks.pay(180, 'You brought it back'); hooks.sting('pass'); hooks.remember(owner, 50); s.model(owner)?.cheer(2.4); hooks.gossip(['Someone ran a thief down by {area} {when} and gave it all back.'], owner.x, owner.z); yield* s.wait(2.5); }
  else { hooks.pay(320, 'You kept it'); hooks.remember(owner, -45); }
}

function* pileUp(s: Stage, at: Spot, cars: TrafficAgent[]): Script {
  const { hooks } = s;
  s.intensity = 0.45;
  // One brakes; the ones behind were looking at something else.
  let hit = 0;
  yield* s.until(() => {
    let moving = false;
    cars.forEach((c, i) => {
      if (i === 0) { s.drive(c, s.clock > 2.4 ? 0 : 11); moving ||= c.speed > 0.2; return; }
      const gap = gapTo(s.deps.graph, c, cars[i - 1], 60, straightOn) - (c.sim.body?.reach ?? 2.4) - (cars[i - 1].sim.body?.reach ?? 2.4);
      if (hit < i && gap < 0.5) {
        hit = i;
        const at2 = s.off(c, 0, c.sim.body?.reach ?? 2.4);
        hooks.sound(i === 1 ? 'crash_mid' : 'crash_heavy', at2.x, at2.z);
        hooks.sparks(at2.x, 0.7, at2.z, 1.3);
        s.shakeFor(at2, 26, 0.3);
        s.deps.traffic.damageAgent(c, c.maxHp * 0.22, 7, false);
        s.deps.traffic.damageAgent(cars[i - 1], cars[i - 1].maxHp * 0.16, 5, false);
        c.speed = 0;
      }
      if (hit < i) s.drive(c, gap < 6 ? 6 : 12);
      else c.speed = 0;
      moving ||= c.speed > 0.2;
    });
    return !moving && s.clock > 3;
  }, 14);
  for (const c of cars) c.hazards = true;
  const drivers = cars.map((c) => s.out(c, s.off(c, 5))).filter((p) => p !== null);
  const kerb = s.off({ ...at, x: cars[0].x, z: cars[0].z }, 5.6, -4);
  hooks.scanner(`${cars.length} cars into the back of one another, ${hooks.areaAt(at.x, at.z)}. Nobody hurt, everybody shouting.`);
  s.x = kerb.x;
  s.z = kerb.z;
  // They stand on the pavement and blame each other. Then the police come and blame them all.
  let blamed = false;
  const cop = s.send('police', cars[0], 9, false);
  const officer: SidewalkPed[] = [];
  yield* s.until(() => {
    drivers.forEach((d, i) => {
      const a = (i / drivers.length) * 6.28;
      if (s.go(d, kerb.x + Math.sin(a) * 1.1, kerb.z + Math.cos(a) * 1.1, 1.7, 0.4) > 0.4) return;
      s.face(d, officer[0] ?? drivers[(i + 1 + Math.floor(s.clock / 3)) % drivers.length]);
      if (s.every(2.3, i * 0.8)) s.model(d)?.hail(0.6);
    });
    if (!blamed && !s.deps.playerInCar && s.stopped(kerb, 3)) { blamed = true; s.say('Driver', 'You saw it! Tell him he braked for NOTHING!', 4); hooks.pay(40, 'A witness, for hire'); hooks.remember(drivers[drivers.length - 1], 15); }
    if (cop && officer.length === 0 && cop.call?.onScene) { s.hold(cop); const o = s.out(cop, kerb, OFFICER); if (o) officer.push(o); }
    if (officer[0] && s.go(officer[0], kerb.x, kerb.z + 2, 1.7, 0.6) <= 0.6) { s.face(officer[0], kerb); return s.clock > 34; }
    return false;
  }, 48);
  if (cop && officer[0]) yield* s.until(() => s.board(officer[0], cop, 1.8), 12);
  yield* s.until(() => drivers.map((d, i) => s.board(d, cars[Math.min(i, cars.length - 1)], 1.9)).every(Boolean), 14);
  hooks.gossip([`${cars.length} cars, one after the other, by {area} {when}. All looking at their phones.`], at.x, at.z);
}

const waterHere = (w: EventWorld): boolean => w.deps.shore !== undefined && w.deps.shore(w.deps.playerX, w.deps.playerZ) < 90;

export const WILD: readonly CurbsideEvent[] = [
  {
    id: 'ghost-car', title: 'Fog bank and a car with nobody in it', size: 'big', group: 'weather', cooldown: 3000, rules: { limit: 110, leave: 380 },
    when: (w) => (w.deps.night > 0.7 && w.deps.playerInCar && w.raining < 0.2 ? (between(w.deps.hour, 1, 5) ? 1.4 : 0.5) : 0),
    run(s) {
      const at = s.spot({ min: 60, max: 105, length: 24 });
      const car = at && s.car(['wagon', 'muscle', 'sedan'], at, 0.2, 0x3a4148);
      return at && car ? ghostCar(s, at, car) : null;
    },
  },
  {
    id: 'meteor-shower', title: 'Meteor shower', size: 'big', group: 'weather', cooldown: 2400, rules: { limit: 140, leave: 400 },
    when: (w) => (w.deps.night > 0.8 && w.raining < 0.05 && !(w.deps.snow && w.deps.snow > 0.6) ? 0.9 : 0),
    run: (s) => { s.x = s.deps.playerX; s.z = s.deps.playerZ; return meteors(s); },
  },
  {
    id: 'crane-drop', title: 'A crane drops a container', size: 'big', group: 'road', rules: { limit: 150, blocks: true },
    // Only where there are docks.
    when: (w) => (w.life.docks ? 1.5 : 0),
    run(s) {
      const at = s.spot({ min: 45, max: 110, length: 24, ok: (x, z) => (s.deps.places ?? []).some((p) => p.kind === 'dock' && Math.hypot(p.x - x, p.z - z) < 130) }) ?? s.spot({ min: 45, max: 95, length: 24, ok: (x, z) => (s.deps.shore?.(x, z) ?? 99) < 80 });
      return at ? craneDrop(s, at) : null;
    },
  },
  {
    id: 'smugglers', title: 'Smugglers on the quay', size: 'big', group: 'crime', rules: { limit: 170 },
    when: (w) => (w.life.docks && w.deps.night > 0.5 && (w.deps.wanted ?? 0) === 0 ? 1.4 : 0),
    run(s) {
      const at = s.spot({ min: 45, max: 100, length: 30, ok: (x, z) => (s.deps.shore?.(x, z) ?? 99) < 120 });
      const van = at && s.car(['van', 'pickup'], at, 3.4, 0x2a3038);
      const ahead = van && pointAhead(s.deps.graph, van.edge, van.t, 11);
      const buyer = ahead && s.car(['limo', 'sedan', 'muscle', 'wagon'], ahead, 3.4, 0x121316);
      return at && van && buyer ? smugglers(s, at, van, buyer) : null;
    },
  },
  {
    id: 'waterspout', title: 'Waterspout off the shore', size: 'big', group: 'weather', cooldown: 2400, rules: { limit: 110, leave: 420 },
    when: (w) => (w.life.beachwear && w.deps.night < 0.6 && waterHere(w) ? 0.9 : 0),
    run(s) {
      const at = seaBeyond(s.world, 22, 60, 170);
      return at ? waterspout(s, at) : null;
    },
  },
  {
    id: 'shark-sighting', title: 'Shark off the beach', size: 'big', group: 'animals', rules: { limit: 80, leave: 260 },
    when: (w) => (w.hooks.hasShark() && between(w.deps.hour, 8, 19) && waterHere(w) ? 1.2 : 0),
    run(s) {
      const at = seaBeyond(s.world, 12, 35, 130);
      return at ? sharkSighting(s, at) : null;
    },
  },
  {
    id: 'bear-bin', title: 'A bear in the bins', size: 'big', group: 'animals', rules: { limit: 90 },
    when: (w) => (w.life.wild ? 1.3 : 0),
    run(s) {
      const at = s.spot({ min: 40, max: 85 });
      return at ? bearAtBin(s, at) : null;
    },
  },
  {
    id: 'avalanche', title: 'Avalanche warning, and then the avalanche', size: 'big', group: 'road', rules: { limit: 130, blocks: true },
    when: (w) => (w.life.wild && (w.deps.snow ?? 0) > 0.35 ? 1.8 : 0),
    run(s) {
      const at = s.spot({ min: 55, max: 115, length: 30 });
      return at ? slide(s, at, true) : null;
    },
  },
  {
    id: 'rockslide', title: 'Rockslide', size: 'big', group: 'road', rules: { limit: 120, blocks: true },
    when: (w) => (w.life.wild ? 1.1 + w.raining : 0),
    run(s) {
      const at = s.spot({ min: 55, max: 110, length: 30 });
      return at ? slide(s, at, false) : null;
    },
  },
  {
    id: 'pile-up', title: 'Pile-up', size: 'big', group: 'road', rules: { limit: 100, blocks: true },
    when: (w) => 0.6 + w.raining * 0.9 + (w.deps.snow ?? 0) * 0.8,
    run(s) {
      const at = s.spot({ min: 55, max: 105, length: 28 });
      if (!at) return null;
      const cars = [0, -13, -27].filter((on) => at.t + on / at.edge.length > 0.02).map((on) => s.car(['sedan', 'compact', 'taxi', 'pickup', 'van', 'sports', 'muscle'], { edge: at.edge, t: at.t + on / at.edge.length })).filter((c) => c !== null);
      return cars.length >= 2 ? pileUp(s, at, cars) : null;
    },
  },
  {
    id: 'lost-wallet', title: 'A dropped wallet', size: 'small', group: 'people', rules: { limit: 95, leave: 130 },
    // At the wheel nobody would see it fall.
    when: (w) => (w.deps.playerInCar && w.pace > 3 ? 0 : 1.2),
    run(s) {
      const near = s.deps.crowd.pedestrians.filter((p) => !p.sceneLocked && p.mode === 'walk' && p.gangId === null && p.citizenId >= 0 && s.near(p, 24) && !s.near(p, 6) && s.world.ahead(p.x, p.z) > 0.3);
      if (near.length === 0) return null;
      const who = s.pick(near);
      s.bystanders(1, who, 0.1);
      s.x = who.x;
      s.z = who.z;
      return s.has(who) ? wallet(s, who) : null;
    },
  },
  {
    id: 'shop-thief', title: 'Stop, thief', size: 'small', group: 'people', rules: { limit: 100, leave: 150 },
    when: (w) => (between(w.deps.hour, 8, 22) && (w.deps.wanted ?? 0) === 0 ? 0.8 : 0),
    run(s) {
      const at = s.spot({ min: 30, max: 60 });
      const thief = at && s.person(s.off(at, 6, 2), { ...ROBBER, skin: 0xc68c62 }), owner = thief && s.person(s.off(at, 7, -3), GUARD);
      if (!thief || !owner) return null;
      s.dress(owner, { shirt: 0xf2f0e6, pants: 0x2f3a46, shoes: 0x1a1a1a, hair: 0x4a3a2a, skin: 0xd9a074, accent: 0x3f7a4a });
      return parcelThief(s, at, thief, owner);
    },
  },
];
