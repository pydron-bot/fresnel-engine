/** Things that go wrong by themselves: brakes, pipes, wires, engines, weather. */
import type { SidewalkPed, TrafficAgent } from '../../../src/kits/urban/index';
import type { Thing } from './props';
import { FIREFIGHTER, OFFICER, PILOT, WORKER } from './outfits';
import type { Script, Spot, Stage } from './stage';
import { between, type CurbsideEvent } from './types';

/** Trestles and a sign across the road `on` m along from `at`, facing out. */
export function barricade(s: Stage, at: { x: number; z: number; yaw: number }, on: number): void {
  for (const x of [-3.4, -1.1, 1.2, 3.5]) {
    const p = s.off(at, x, on);
    s.put('trestle', p.x, p.z, at.yaw + (on > 0 ? 0 : Math.PI));
  }
  const p = s.off(at, 5.2, on * 1.04);
  s.put('sign', p.x, p.z, at.yaw + (on > 0 ? 0 : Math.PI));
}

/** The fire brigade comes, two of them put water on it until `out` says so, and they go. Returns whether they came. */
export function* fireBrigade(s: Stage, at: { x: number; z: number }, out: (share: number) => boolean): Generator<void, boolean, void> {
  const truck = s.send('firetruck', at, 9);
  if (!truck) return false;
  if (!(yield* s.until(() => truck.call?.onScene === true || s.lost(truck), 55)) || s.lost(truck)) return false;
  s.hold(truck);
  const crew = [s.out(truck, at, FIREFIGHTER), s.out(truck, at, FIREFIGHTER, 2)].filter((p) => p !== null);
  let wet = 0;
  yield* s.until(() => {
    crew.forEach((c, i) => {
      const a = Math.atan2(c.x - at.x, c.z - at.z) + (i ? 0.2 : -0.2);
      if (s.go(c, at.x + Math.sin(a) * 6, at.z + Math.cos(a) * 6, 3.2, 1) > 1) return;
      s.face(c, at);
      s.hose(c, at);
      wet += s.dt / 9;
    });
    return out(Math.min(1, wet)) || crew.length === 0;
  }, 45);
  yield* s.until(() => crew.map((c) => s.board(c, truck)).every(Boolean), 14);
  s.letGo(truck);
  return true;
}

function* runaway(s: Stage, truck: TrafficAgent): Script {
  const { hooks } = s;
  s.intensity = 0.85;
  const load: 'barrel' | 'crate' = s.rand() < 0.5 ? 'barrel' : 'crate';
  hooks.scanner(`Truck with no brakes, ${hooks.areaAt(truck.x, truck.z)}. Keep out of its way.`);
  let shed = 0, hits = 0, stopping = false, played = 0;
  let speed = 15;
  const run = s.between(8, 11);
  yield* s.until(() => {
    if (s.every(1.1)) hooks.sound('horn_truck', truck.x, truck.z);
    if (s.rammed(truck) && s.clock - played > 0.8) {
      played = s.clock;
      hits++;
      speed *= 0.62;
      hooks.sparks(truck.x, 0.8, truck.z, 1.4);
      if (hits === 1) hooks.toast('It’s slowing. Lean on it again');
    }
    if (hits >= 2 || s.clock > run) stopping = true;
    if (stopping) speed = Math.max(0, speed - s.dt * (hits >= 2 ? 6 : 3.4));
    else speed = Math.min(17, speed + s.dt * 0.9);
    const going = s.drive(truck, speed, 1.2 + Math.sin(s.clock * 2.4) * 0.8);
    truck.roll = Math.sin(s.clock * 3.1) * 0.05;
    s.plough(truck);
    s.x = truck.x;
    s.z = truck.z;
    if (s.every(0.5)) s.panic(truck.x + Math.sin(truck.yaw) * 10, truck.z + Math.cos(truck.yaw) * 10, 10);
    if (speed > 6 && s.every(0.8) && shed < 11) {
      shed++;
      const b = s.off(truck, s.between(-0.8, 0.8), -3);
      const colour = load === 'barrel' ? s.pick([0x2c6fae, 0xc2402d, 0xd8a62a]) : 0xffffff;
      const t = s.put(load, b.x, b.z, truck.yaw, colour, 1.9);
      const across = s.between(-2.4, 2.4);
      s.throw(t, Math.sin(truck.yaw) * speed * 0.7 - Math.cos(truck.yaw) * across, 1.8, Math.cos(truck.yaw) * speed * 0.7 + Math.sin(truck.yaw) * across, load === 'barrel' ? 0.29 : 0, load === 'barrel');
    }
    return (!going && speed < 3) || speed < 0.4 || s.lost(truck);
  }, 24);
  if (s.taken(truck)) return;
  truck.speed = 0;
  truck.roll = 0;
  hooks.sound(hits >= 2 ? 'skid' : 'crash_heavy', truck.x, truck.z);
  if (hits < 2) { s.dust(truck.x, truck.z, 1.6, 14); if (s.near(truck, 40)) hooks.shake(0.3); }
  truck.hazards = true;
  const driver = s.out(truck, s.off(truck, 6), WORKER);
  if (hits >= 2) {
    hooks.pay(500, 'You stopped a runaway truck');
    hooks.sting('pass');
    if (driver) { hooks.remember(driver, 50); s.model(driver)?.cheer(3); }
  }
  // What came off it is anybody's.
  const loose = s.deps.graph.nearestLane(truck.x, truck.z, 12);
  if (loose) for (let i = 0; i < 3; i++) s.loot('crate', s.off(truck, s.between(-3, 3), -6 - i * 4), 90, 'Off the back of a truck');
  hooks.gossip([`Truck lost its brakes by {area} {when}. ${load === 'barrel' ? 'Barrels' : 'Crates'} all down the road.`, 'No brakes, no driver to speak of. {area}, {when}.'], truck.x, truck.z);
  if (hits < 2 && s.rand() < 0.45) {
    // The tank has gone: everybody back.
    s.tell('It’s leaking. Get back');
    for (let t = 0; t < 7 && !s.lost(truck); t += s.dt) {
      s.fire(truck.x + Math.sin(truck.yaw) * 2, s.groundAt(truck.x, truck.z) + 0.9, truck.z + Math.cos(truck.yaw) * 2, 0.6 + t * 0.2);
      if (driver && driver.mode === 'walk' && t > 1) s.go(driver, driver.x - Math.cos(truck.yaw) * 6, driver.z + Math.sin(truck.yaw) * 6, 4.4);
      if (s.every(0.6)) s.panic(truck.x, truck.z, 22);
      yield;
    }
    if (!s.lost(truck)) {
      // Its own fire, so nobody is blamed; the town's services do the rest.
      truck.sceneLocked = false;
      s.deps.traffic.damageAgent(truck, truck.maxHp, 0, false);
      yield* s.wait(9);
    }
    return;
  }
  const watching = s.onlookers(5, truck, 7);
  yield* s.until(() => { if (driver) { s.face(driver, truck); if (s.every(2.2)) s.model(driver)?.hail(0.6); } return watching.length === 0; }, 22);
}

function* burstMain(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.4;
  s.marked = false;
  const hole = s.off(at, s.between(-1.6, 1.6));
  // The road lifts, then it comes up.
  for (let t = 0; t < 2.6; t += s.dt) {
    if (s.every(0.25)) s.dust(hole.x, hole.z, 0.5, 3, 0x7a7f84);
    yield;
  }
  s.marked = true;
  hooks.sound('explosion', hole.x, hole.z, 0.35, 1.5);
  hooks.sound('splash', hole.x, hole.z, 1.3);
  for (let i = 0; i < 6; i++) {
    const a = s.rand() * 6.28;
    const t = s.put('rock', hole.x, hole.z, a, 0x4a4d52, 0.4);
    t.w = t.h = t.l = 0.5 + s.rand() * 0.4;
    s.throw(t, Math.sin(a) * 3.2, 6 + s.rand() * 3, Math.cos(a) * 3.2);
  }
  s.panic(hole.x, hole.z, 14);
  const valve = s.off(at, 6, 9);
  const wheel = s.put('barrel', valve.x, valve.z, 0, 0xc62f2b);
  wheel.w = wheel.l = 0.7;
  wheel.h = 0.5;
  s.hint('A main has burst. There’s a red valve on the pavement');
  hooks.scanner(`Burst main, ${hooks.areaAt(at.x, at.z)}. The road’s under water.`);
  // Five pools that run together along the road.
  const pools = [0, 7, -7, 14, -14].map((on) => { const p = s.off(at, 0, on); return s.water('flood', p.x, p.z, 0.1); });
  const jet = s.water('spout', hole.x, hole.z, 1.5);
  let force = 1, open = 0, turned = 0, wet = false, crewIn = 34;
  let crew: SidewalkPed | null = null, van: TrafficAgent | null = null;
  const flow = (): void => {
    open += s.dt * force;
    pools.forEach((p, i) => { const want = Math.max(0, Math.min(8.5, (open - i * 3.2) * 0.55)); p.size += (want - p.size) * Math.min(1, s.dt); });
    // A column of it, thrown about by its own weight, and what comes back down.
    jet.strength = (4.6 + Math.sin(s.clock * 7) * 0.35 + Math.sin(s.clock * 17) * 0.2) * force * Math.min(1, open * 1.5);
    jet.size = force > 0.05 ? 1.5 : 0;
    if (force > 0.05 && s.every(0.03)) {
      const k = 5.5 + force * 5.5;
      s.deps.particles.emit({ x: hole.x, y: s.groundAt(hole.x, hole.z) + 0.2, z: hole.z, vx: s.between(-1.1, 1.1), vy: k + s.rand() * 2, vz: s.between(-1.1, 1.1), gravity: -9.8, drag: 0.25, life: 1.6, sizeStart: 0.5, sizeEnd: 1.7, colorStart: 0xe8f4fa, colorEnd: 0x86a3b4, additive: false, alpha: 0.8 });
    }
    if (force > 0.1) hooks.loop('event-main', 'hose', hole.x, hole.z, 1.5 * force, 0.7);
    const inIt = pools.find((p) => s.near(p, p.size * 0.9));
    if (inIt && s.deps.playerInCar && s.world.pace > 7) {
      hooks.drag(0.5);
      if (s.every(0.07)) s.deps.particles.burst({ x: s.deps.playerX, y: 0.3, z: s.deps.playerZ, count: 4, speedMax: 5, sizeStart: 0.25, sizeEnd: 0.8, colorStart: 0xcfe2ec, colorEnd: 0x9fb8c6, additive: false });
      if (!wet) hooks.sound('splash', s.deps.playerX, s.deps.playerZ);
    }
    wet = inIt !== undefined;
    for (const a of s.deps.traffic.agents) if (!a.away && a.speed > 5 && pools.some((p) => Math.hypot(a.x - p.x, a.z - p.z) < p.size)) a.speed *= Math.exp(-s.dt * 1.4);
  };
  s.also(() => { flow(); });
  yield* s.until(() => {
    crewIn -= s.dt;
    if (!s.deps.playerInCar && s.stopped(valve, 1.9)) {
      turned += s.dt;
      wheel.yaw += s.dt * 2.6;
      if (s.every(0.7)) hooks.sound('knock', valve.x, valve.z, 0.5, 0.7);
    } else if (crew) {
      if (s.go(crew, valve.x + 0.7, valve.z, 3, 0.5) <= 0.5) { s.face(crew, valve); turned += s.dt * 0.8; wheel.yaw += s.dt * 2; }
    } else if (crewIn < 0) {
      // The water company, eventually.
      crewIn = 1e9;
      van = s.car(['van', 'pickup'], { edge: at.edge, t: Math.min(0.92, at.t + 16 / at.edge.length) }, 5, 0x2c6fae);
      if (van) { van.hazards = true; crew = s.out(van, valve, WORKER); }
      crew ??= s.person(s.off(at, 6.4, 30), WORKER);
    }
    force = 1 - Math.min(1, turned / 4.5);
    return force <= 0;
  }, 95);
  const mine = !crew;
  force = 0;
  if (mine && turned > 4) { hooks.pay(350, 'You shut the main off'); hooks.sting('pass'); }
  hooks.gossip(['A main burst by {area} {when}. You could have sailed a boat down it.', mine ? 'Some passer-by shut the water off by {area}. Not the council.' : 'It took the council an age to shut the water off by {area}.'], at.x, at.z);
  yield* s.until(() => { for (const p of pools) p.size *= Math.exp(-s.dt * 0.25); if (crew && van) return s.board(crew, van) && pools[0].size < 1.5; return pools[0].size < 1.5; }, 18);
}

function* gasLeak(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.6;
  const cover = s.off(at, 6.8);
  s.close(at.edge);
  barricade(s, at, 19);
  barricade(s, at, -19);
  const police = s.car(['police', 'police_suv'], { edge: at.edge, t: Math.max(0.04, at.t - 23 / at.edge.length) }, 4.4);
  if (police) police.emergency = true;
  const ps = [s.person(s.off(at, 2.5, -17), OFFICER), s.person(s.off(at, -2.5, 17), OFFICER), s.person(s.off(at, 5, 3), WORKER)].filter((p) => p !== null);
  hooks.scanner(`Gas leak, ${hooks.areaAt(at.x, at.z)}. Everybody out of the street.`);
  s.hint('Gas. The street is being cleared');
  const boom = s.between(26, 38);
  let inside = false, warned = false;
  yield* s.until(() => {
    if (s.every(0.14)) s.deps.particles.emit({ x: cover.x, y: s.groundAt(cover.x, cover.z) + 0.1, z: cover.z, vx: s.between(-0.3, 0.3), vy: 1.6, vz: s.between(-0.3, 0.3), gravity: 0, life: 1.4, sizeStart: 0.25, sizeEnd: 1.3, colorStart: 0xd9dccf, colorEnd: 0xbfc4b4, additive: false, alpha: 0.4 });
    if (s.every(1.4)) s.panic(cover.x, cover.z, 22);
    ps.forEach((p, i) => {
      const post = i === 0 ? s.off(at, 2.5, -20.5) : i === 1 ? s.off(at, -2.5, 20.5) : s.off(at, 4, s.clock > boom - 12 ? 24 : 6);
      if (s.go(p, post.x, post.z, i === 2 ? 3.6 : 2.4, 0.6) > 0.6) return;
      s.face(p, { x: s.deps.playerX, z: s.deps.playerZ });
      if (s.every(1.7, i)) s.model(p)?.hail(0.7);
    });
    inside = s.near(cover, 13);
    if (inside && !warned) { warned = true; s.say('Officer', 'Get out of there! The whole street is full of gas!', 4); }
    return s.clock > boom || s.heard('shot', cover, 16) || s.heard('blast', cover, 26);
  }, 60);
  const lit = s.clock < boom - 1;
  // The front of the building, and a column of fire where the cover was.
  const face = s.off(at, 9.5);
  hooks.blast('rocket', face.x, face.z);
  s.shakeFor(face, 70, 0.9);
  s.intensity = 1;
  s.panic(cover.x, cover.z, 60, true);
  for (let i = 0; i < 9; i++) {
    const t = s.put('rock', cover.x, cover.z, s.rand() * 6, s.pick([0x8a5a44, 0x9a9488, 0x6f6a62]), 1.2);
    t.w = t.h = t.l = 0.35 + s.rand() * 0.6;
    const a = at.yaw + Math.PI / 2 + s.between(-1, 1);
    s.throw(t, Math.sin(a) * s.between(3, 9), s.between(5, 10), Math.cos(a) * s.between(3, 9), 0.05);
  }
  if (lit) hooks.heat(1.5, 'Blew up a street');
  hooks.gossip(['A gas main went up by {area} {when}. Took the front off a building.', 'They had the street cleared by {area}, thank goodness. Then: boom.'], at.x, at.z);
  let burn = 1;
  s.also(() => {
    if (burn <= 0.02) return false;
    s.fire(cover.x, s.groundAt(cover.x, cover.z), cover.z, 0.5 + burn * 2.4);
    if (s.near(cover, 1 + burn * 1.6) && !s.deps.playerInCar && s.every(0.4)) hooks.hurt(9);
  });
  const watching = s.onlookers(6, s.off(at, 0, 24), 3);
  if (!(yield* fireBrigade(s, cover, (share) => { burn = 1 - share; return share >= 1; }))) {
    for (let t = 0; t < 14; t += s.dt) { burn = 1 - t / 14; yield; }
  }
  burn = 0;
  for (const w of watching) s.dismiss(w);
}

function* powerCut(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.55;
  s.finally(() => hooks.power(0, 0, 0));
  // The box on the corner spits, and the lights go, a block at a time.
  const box = s.off(at, 6.4);
  const cabinet = s.put('box', box.x, box.z, at.yaw, 0x54645a, 0.65);
  cabinet.w = 0.8; cabinet.h = 1.3; cabinet.l = 1.2;
  hooks.sparks(box.x, 1.2, box.z, 2);
  hooks.sound('knock', box.x, box.z, 1.4, 0.6);
  yield* s.wait(0.8);
  const reach = s.between(170, 230);
  let r = 0, back = false;
  s.also(() => {
    r = back ? Math.max(0, r - s.dt * 42) : Math.min(reach, r + s.dt * 26);
    hooks.power(at.x, at.z, r);
    if (!back && s.every(0.9) && s.rand() < 0.5) hooks.sparks(box.x, 1.1, box.z, 1);
  });
  s.tell('The lights are going out', 200);
  hooks.scanner(`Power’s out round ${hooks.areaAt(at.x, at.z)}. Engineers are on their way.`);
  hooks.loop('event-alarm', 'alarm', box.x, box.z);
  for (const p of s.bystanders(5, at, 60)) { s.face(p, at); s.also(() => { s.film(p); return s.clock < 14; }); }
  yield* s.wait(8);
  // Not everybody waits for the engineers.
  const looters = [s.person(s.off(at, 7, -24), { shirt: 0x2a2f3a, pants: 0x20242c, hair: 0x15161a, skin: 0x8a5a3c, shoes: 0x111111 }), s.person(s.off(at, 7, -26), { shirt: 0x5a2f2a, pants: 0x20242c, hair: 0x15161a, skin: 0xc68c62, shoes: 0x111111 })].filter((p) => p !== null);
  const carried: Thing[] = looters.map((p) => { p.suspect = true; const t = s.put('crate', p.x, p.z); t.w = t.h = t.l = 0.55; return t; });
  const van = s.car(['van', 'pickup'], { edge: at.edge, t: Math.max(0.05, at.t - 0.12) }, 5, 0xf0b52a);
  const engineer = van && s.out(van, box, WORKER);
  if (van) van.hazards = true;
  let fixed = 0, helped = false;
  looters.forEach((p) => { p.yaw = at.yaw + Math.PI; });
  yield* s.until(() => {
    looters.forEach((p, i) => {
      const t = carried[i];
      if (t.gone) return;
      if (p.mode === 'down' || (p.mode === 'flee' && s.near(p, 5))) {
        t.gone = true;
        s.loot('crate', p, 160, 'Nobody’s, in the dark');
        if (s.near(p, 9)) hooks.toast('He dropped it');
        return;
      }
      s.go(p, p.x + Math.sin(p.yaw) * 5, p.z + Math.cos(p.yaw) * 5, 3, 0.1);
      if (p.speed < 1) p.yaw += 1.4;
      t.x = p.x + Math.sin(p.yaw) * 0.45; t.z = p.z + Math.cos(p.yaw) * 0.45; t.y = s.groundAt(t.x, t.z) + 0.85; t.yaw = p.yaw;
    });
    if (engineer && s.go(engineer, box.x + Math.cos(at.yaw) * 1.1, box.z - Math.sin(at.yaw) * 1.1, 1.8, 0.5) <= 0.5) { s.face(engineer, box); engineer.cower = 0; fixed += s.dt / 34; }
    // An extra pair of hands, or a push of the big switch.
    if (!s.deps.playerInCar && s.stopped(box, 2.2)) {
      if (!helped) { helped = true; hooks.toast('Hold the breaker in'); }
      fixed += s.dt / 6;
      if (s.every(0.6)) hooks.sparks(box.x, 1.1, box.z, 0.7);
    }
    return fixed >= 1;
  }, 80);
  back = true;
  hooks.sound('knock', box.x, box.z, 1.3, 0.8);
  if (helped && fixed >= 1) { hooks.pay(300, 'You got the lights back on'); hooks.sting('pass'); }
  hooks.gossip(['Every light went out round {area} {when}. You could see the stars.', 'No power round {area} {when}. Ate cold beans by torchlight.'], at.x, at.z);
  yield* s.until(() => r <= 0 && (!engineer || !van || s.board(engineer, van)), 16);
}

function* stormFire(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.7;
  const p = s.off(at, 7.2);
  // It strikes.
  s.deps.flashes.flash(p.x, s.groundAt(p.x, p.z) + 6, p.z, 0xcfe0ff, 9, 60, 0.35);
  for (let i = 0; i < 26; i++) s.deps.particles.emit({ x: p.x + Math.sin(i * 2.3) * 0.7 * (i / 26), y: s.groundAt(p.x, p.z) + i * 0.75, z: p.z + Math.cos(i * 1.7) * 0.7 * (i / 26), vx: 0, vy: 0, vz: 0, gravity: 0, life: 0.28, sizeStart: 1, sizeEnd: 0.2, colorStart: 0xffffff, colorEnd: 0x8fb4ff, additive: true });
  hooks.sound('thunder', p.x, p.z, 1.4);
  hooks.sound('explosion', p.x, p.z, 0.8, 1.3);
  s.shakeFor(p, 60, 0.6);
  hooks.power(p.x, p.z, 60);
  s.finally(() => hooks.power(0, 0, 0));
  s.panic(p.x, p.z, 26);
  s.hint('Lightning. Something’s on fire');
  hooks.scanner(`Lightning strike, ${hooks.areaAt(p.x, p.z)}. Fire on the pavement, power out on the block.`);
  let burn = 0.25;
  const spots = [p, s.off(at, 7.8, 2.4), s.off(at, 7.5, -2.2)];
  s.also(() => {
    if (burn < 0) return false;
    const rain = s.world.raining;
    spots.forEach((q, i) => { if (burn > i * 0.3) s.fire(q.x, s.groundAt(q.x, q.z), q.z, 0.5 + (burn - i * 0.3) * 2.2); });
    if (!s.deps.playerInCar && spots.some((q, i) => burn > i * 0.3 && s.near(q, 1.5)) && s.every(0.4)) hooks.hurt(8);
    burn = Math.min(1, burn + s.dt * (0.03 - rain * 0.012));
  });
  s.onlookers(5, p, 11);
  const came = yield* fireBrigade(s, p, (share) => { burn = Math.min(burn, 1 - share); return share >= 1; });
  if (!came) for (let t = 0; t < 20; t += s.dt) { burn = Math.min(burn, 1 - t / 20); yield; }
  burn = -1;
  hooks.gossip(['Lightning hit the pavement by {area} {when}! Went up like a torch.'], p.x, p.z);
}

function* helicopterDown(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.8;
  s.finally(() => hooks.heli(null));
  s.close(at.edge);
  const from = { x: at.x - Math.sin(at.yaw + 0.6) * 90, z: at.z - Math.cos(at.yaw + 0.6) * 90 };
  hooks.scanner('Air unit has lost its tail rotor. He’s putting it down in the road.');
  s.tell('That helicopter is coming down', 160);
  let yaw = at.yaw, y = 46;
  const fall = s.between(11, 14);
  yield* s.until(() => {
    const k = Math.min(1, s.clock / fall), e = k * k * (3 - 2 * k);
    yaw += s.dt * (0.4 + k * 3.4);
    y = 46 * (1 - e) + s.groundAt(at.x, at.z);
    const x = from.x + (at.x - from.x) * e + Math.sin(s.clock * 2) * 3 * (1 - k), z = from.z + (at.z - from.z) * e + Math.cos(s.clock * 1.7) * 3 * (1 - k);
    hooks.heli({ x, y, z, yaw, pitch: Math.sin(s.clock * 2.3) * 0.16 * (1 - k * 0.6), bank: Math.cos(s.clock * 1.9) * 0.2 * (1 - k * 0.6), rotor: 24 });
    hooks.loop('event-heli', 'heli', x, z, 1.4, 0.85 + Math.sin(s.clock * 5) * 0.08);
    if (s.every(0.07)) s.smoke(x - Math.sin(yaw) * 5, y + 2.2, z - Math.cos(yaw) * 5, 1.6, 0x2f2d2b);
    if (k > 0.55 && s.every(0.4)) { s.panic(at.x, at.z, 24); s.dust(at.x, at.z, 2, 5); }
    return k >= 1 || !hooks.heliFree();
  }, 20);
  // The police have only the one: with a chase on, it is up there after all.
  if (!hooks.heliFree()) return;
  hooks.sound('crash_heavy', at.x, at.z, 1.2);
  s.shakeFor(at, 60, 0.7);
  s.dust(at.x, at.z, 3, 22);
  s.solid('heli', { x: at.x, z: at.z, yaw }, 2.4, 6, 3);
  const g = s.groundAt(at.x, at.z);
  // Down on one skid, and its fuel running out under it.
  const spill = s.water('flood', at.x, at.z, 0.1);
  let rotor = 22, burn = 0.3;
  s.also(() => {
    if (!hooks.heliFree()) {
      hooks.heli(null);
      s.soft('heli');
      burn = 0;
      return false;
    }
    rotor = Math.max(0, rotor - s.dt * 1.8);
    hooks.heli({ x: at.x, y: g, z: at.z, yaw, pitch: 0.05, bank: 0.2, rotor });
    spill.size = Math.min(3.4, spill.size + s.dt * 0.4);
    if (burn > 0) s.fire(at.x - Math.sin(yaw) * 2, g + 1, at.z - Math.cos(yaw) * 2, 0.4 + burn * 1.4);
    if (burn > 0 && s.every(0.12)) s.smoke(at.x - Math.sin(yaw), g + 2.4, at.z - Math.cos(yaw), 2.2, 0x2f2d2b);
  });
  barricade(s, at, 15);
  barricade(s, at, -15);
  const crew = [s.person(s.off({ ...at, yaw }, 2.2), PILOT), s.person(s.off({ ...at, yaw }, -2.2), OFFICER)].filter((p) => p !== null);
  const safe = s.off(at, 6.4, 9);
  s.onlookers(6, at, 12);
  let helped = false;
  crew.forEach((c, i) => { if (i === 0) c.cower = 60; });
  // The pilot can't get up by himself. Whoever gets to him first is a hero; the ambulance is second.
  const medics = s.send('ambulance', at, 11);
  yield* s.until(() => {
    if (crew[1]) { if (s.go(crew[1], safe.x, safe.z, 2, 0.6) <= 0.6) s.face(crew[1], at); if (s.every(2)) s.model(crew[1])?.hail(0.8); }
    if (crew[0] && !s.deps.playerInCar && s.stopped(crew[0], 2)) helped = true;
    burn = Math.min(1, burn + s.dt * 0.012);
    return helped || medics?.call?.onScene === true || !crew[0];
  }, 40);
  if (crew[0]) {
    crew[0].cower = 0;
    if (helped) { hooks.pay(500, 'You pulled the pilot out'); hooks.sting('pass'); hooks.remember(crew[0], 60); }
    yield* s.until(() => s.go(crew[0], safe.x + 1, safe.z, helped ? 2.4 : 1.4, 0.6) <= 0.6 || s.quit(crew[0], 9), 14);
  }
  hooks.gossip(['The police helicopter came down in the road by {area} {when}! Everyone got out.', 'You should have seen it spin. Right down in the street by {area}.'], at.x, at.z);
  if (!(yield* fireBrigade(s, at, (share) => { burn = Math.min(burn, 1 - share); return share >= 1; }))) burn = 0;
  if (medics && !s.lost(medics)) { s.hold(medics); yield* s.until(() => crew.map((c) => s.board(c, medics, 1.6)).every(Boolean), 16); s.letGo(medics); }
  // A crew with a low loader works out of sight: it is gone when the player is.
  yield* s.until(() => s.world.hidden(at.x, at.z), 45);
}

function* planeDown(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.75;
  const g = s.groundAt(at.x, at.z);
  const plane = s.put('plane', at.x, at.z, at.yaw, 0xffffff, 60);
  const prop = s.put('propeller', at.x, at.z, at.yaw, 0xffffff, 60);
  s.close(at.edge);
  hooks.scanner(`Light aircraft with no engine over ${hooks.areaAt(at.x, at.z)}. It’s going to need the road.`);
  s.tell('A plane is landing on the road', 160);
  let on = -150, high = 34, speed = 31, spin = 9, bounced = false;
  const lay = (): void => {
    const p = s.off(at, 0.2, on);
    const ground = on > -50 ? s.groundAt(p.x, p.z) : g;
    plane.x = prop.x = p.x;
    plane.z = prop.z = p.z;
    plane.y = ground + high;
    plane.yaw = prop.yaw = at.yaw + (high < 0.1 ? Math.sin(on * 0.21) * 0.05 : 0);
    plane.pitch = high > 3 ? 0.09 : high > 0.05 ? -0.08 : 0;
    plane.roll = high > 1 ? Math.sin(s.clock * 1.3) * 0.11 : 0;
    const nose = 2.6;
    prop.x += Math.sin(plane.yaw) * nose;
    prop.z += Math.cos(plane.yaw) * nose;
    prop.y = plane.y + 1.35 - Math.sin(plane.pitch) * nose;
    prop.roll += spin * s.dt;
    s.x = plane.x;
    s.z = plane.z;
  };
  yield* s.until(() => {
    on += speed * s.dt;
    if (on < -32) high = Math.max(0.6, 34 * (1 - (on + 150) / 118));
    else {
      high = Math.max(0, high - s.dt * 1.6);
      if (high === 0) speed = Math.max(0, speed - s.dt * (on > 12 ? 11 : 6.5));
      if (high === 0 && !bounced) { bounced = true; hooks.sound('skid', plane.x, plane.z, 1.4); s.dust(plane.x, plane.z, 1.2, 10, 0x8a8a8a); s.shakeFor(plane, 40, 0.3); }
    }
    spin = Math.max(1.2, spin - s.dt * 0.4);
    lay();
    if (s.every(0.1)) s.smoke(prop.x, prop.y + 0.4, prop.z, 0.8, 0x55524e);
    if (high < 6) {
      if (s.every(0.25)) s.panic(plane.x + Math.sin(at.yaw) * 16, plane.z + Math.cos(at.yaw) * 16, 13);
      for (const a of s.deps.traffic.agents) {
        if (a.away || a.sceneLocked || Math.hypot(a.x - plane.x, a.z - plane.z) > 6) continue;
        s.deps.traffic.wake(a);
        a.sim.vx += Math.cos(at.yaw) * 5; a.sim.vz -= Math.sin(at.yaw) * 5;
        hooks.sound('crash_mid', a.x, a.z);
      }
      if (s.near(plane, 4) && speed > 6 && s.every(0.5)) hooks.hurt(22);
    }
    return speed <= 0;
  }, 26);
  s.solid('plane', { x: plane.x, z: plane.z, yaw: plane.yaw }, 1.3, 6.4, 2.6);
  s.solid('wing', { x: plane.x + Math.sin(plane.yaw) * 0.2, z: plane.z + Math.cos(plane.yaw) * 0.2, yaw: plane.yaw }, 3, 1.4, 2.4);
  hooks.gossip(['A little plane landed on the road by {area} {when}. The pilot asked for directions.', 'Engine out, and he still put it down by {area} without a scratch.'], plane.x, plane.z);
  const pilot = s.person(s.off(plane, 1.5, 0.4), PILOT);
  s.onlookers(6, plane, 9);
  if (!pilot) { yield* s.wait(25); return; }
  s.model(pilot)?.cheer(2);
  yield* s.wait(2.5);
  s.intensity = 0.3;
  const door = s.off(plane, 4.6, 2);
  let asked = false;
  const yes = yield* s.until(() => {
    if (s.go(pilot, door.x, door.z, 1.7, 0.5) <= 0.5) { s.face(pilot, { x: s.deps.playerX, z: s.deps.playerZ }); if (s.every(2.4)) s.model(pilot)?.hail(0.8); }
    if (!asked && s.near(pilot, 26)) { asked = true; s.say('Pilot', 'Out of fuel. Could you run me to a garage and back? There’s money in it.', 5); }
    return s.quit(pilot, 9) || (s.deps.playerInCar && s.stopped(pilot, 12));
  }, 45);
  if (!yes || s.quit(pilot, 9)) return;
  yield* s.until(() => !s.near(pilot, 18) || s.go(pilot, s.deps.playerX, s.deps.playerZ, 2.8, 2.2) <= 2.2, 8);
  if (!s.near(pilot, 12) || !s.deps.playerInCar) return;
  s.vanish(pilot);
  hooks.sound('door', s.deps.playerX, s.deps.playerZ);
  // There, and back again with a can.
  const { graph } = s.deps;
  let garage: { x: number; z: number } | null = null;
  for (let i = 0; i < 50 && !garage; i++) { const e = s.pick(graph.edges); const p = graph.lanePosition(e, 0.5, 2.6); const d = Math.hypot(p.x - plane.x, p.z - plane.z); if (d > 100 && d < 210) garage = p; }
  if (!garage) return;
  hooks.sting('go');
  s.guide(garage);
  s.marked = false;
  const there = yield* s.until(() => { s.x = s.deps.playerX; s.z = s.deps.playerZ; return !s.deps.playerInCar || s.stopped(garage, 14); }, 80);
  if (!there || !s.deps.playerInCar) return;
  s.say('Pilot', 'That’ll do. Back to her, before somebody tows her.', 4);
  hooks.sound('pickup', s.deps.playerX, s.deps.playerZ);
  s.guide(plane);
  if (!(yield* s.until(() => { s.x = s.deps.playerX; s.z = s.deps.playerZ; return !s.deps.playerInCar || s.stopped(plane, 16); }, 80)) || !s.deps.playerInCar) return;
  s.guide(null);
  hooks.pay(750, 'You got the pilot flying again');
  hooks.sting('pass');
  s.soft('plane');
  s.soft('wing');
  // Off again, the way it was pointing.
  speed = 0;
  on = s.along(at, plane);
  s.say('Pilot', 'Mind your heads!', 3);
  yield* s.until(() => {
    speed = Math.min(34, speed + s.dt * 6);
    spin = 26;
    on += speed * s.dt;
    if (speed > 24) high += s.dt * 6.5;
    lay();
    hooks.loop('event-plane', 'heli', plane.x, plane.z, 1, 1.5);
    if (speed < 26 && s.every(0.3)) s.panic(plane.x + Math.sin(at.yaw) * 14, plane.z + Math.cos(at.yaw) * 14, 9);
    return high > 48;
  }, 22);
  plane.gone = prop.gone = true;
}

function* breakdown(s: Stage, at: Spot, car: TrafficAgent): Script {
  const { hooks } = s;
  s.intensity = 0.15;
  car.hazards = true;
  const bonnet = s.off(car, 0, (car.sim.body?.reach ?? 2.3) - 0.5), front = s.off(car, 0.2, (car.sim.body?.reach ?? 2.3) + 0.8);
  const driver = s.person(s.off(car, 2, 1.5));
  s.hint('Somebody’s broken down. You could have a look at it', 40);
  let mended = 0, asked = false;
  const steam = (): void => { if (mended < 1 && s.every(0.07)) s.smoke(bonnet.x + s.between(-0.4, 0.4), s.groundAt(bonnet.x, bonnet.z) + 1.1, bonnet.z, 0.9, 0xdfe4e8); };
  const busy = (): boolean => {
    steam();
    if (driver?.mode === 'walk') {
      s.face(driver, { x: s.deps.playerX, z: s.deps.playerZ });
      if (s.near(driver, 40) && s.every(2.6)) s.model(driver)?.hail(1.1);
      if (!asked && s.near(driver, 9)) { asked = true; s.say('Driver', 'It just stopped! Do you know anything about engines?', 4); }
    }
    if (!s.deps.playerInCar && s.stopped(front, 2.6)) {
      mended += s.dt / 5;
      if (s.every(0.8)) { hooks.sound('knock', bonnet.x, bonnet.z, 0.5, 1.3); hooks.sparks(bonnet.x, s.groundAt(bonnet.x, bonnet.z) + 1, bonnet.z, 0.3); }
    }
    return mended >= 1 || s.lost(car) || s.rammed(car) || (driver !== null && s.quit(driver, 9));
  };
  yield* s.until(busy, 45);
  if (mended >= 1) {
    car.hazards = false;
    hooks.sound('eng_high', car.x, car.z, 0.5, 0.8);
    hooks.pay(120, 'You got it going again');
    hooks.sting('pass');
    if (driver) { hooks.remember(driver, 40); s.model(driver)?.cheer(1.6); }
    yield* s.wait(1.8);
    if (driver) yield* s.until(() => s.board(driver, car), 10);
    return;
  }
  if (s.lost(car) || (driver !== null && s.quit(driver, 9))) return;
  if (car.damage.lastPlayerHit > s.deps.simTime - 2) {
    s.say('Driver', 'That is not what I meant by a push!', 4);
    if (driver) hooks.remember(driver, -25);
  }
  // Nobody can help: it goes on a hook.
  const tow = s.send('tow_truck', car, 7, false);
  if (!tow) return;
  if (!(yield* s.until(() => { busy(); return s.lost(tow) || s.lost(car) || mended >= 1 || tow.call?.onScene === true; }, 55)) || s.lost(tow) || s.lost(car)) return;
  s.hold(tow);
  const man = s.out(tow, car, WORKER);
  if (man) {
    yield* s.until(() => { steam(); return s.go(man, front.x, front.z, 1.8, 0.7) <= 0.7; }, 10);
    s.face(man, car);
    yield* s.wait(4);
  }
  hooks.gossip(['A car died in the road by {area} {when}. An hour for a tow truck, apparently.'], at.x, at.z);
  yield* s.until(() => [man, driver].map((p) => p === null || s.board(p, tow, 1.9)).every(Boolean), 12);
  s.letGo(tow);
  car.hazards = false;
  yield* s.until(() => s.world.hidden(car.x, car.z), 30);
}

export const MISHAPS: readonly CurbsideEvent[] = [
  {
    id: 'breakdown', title: 'Broken-down car', size: 'small', group: 'road', rules: { limit: 170, leave: 170 },
    when: () => 0.9,
    run(s) {
      const at = s.spot({ min: 38, max: 80, length: 14 });
      const car = at && s.car(['compact', 'sedan', 'pickup', 'van'], at, 4.4);
      return car ? breakdown(s, at, car) : null;
    },
  },
  {
    id: 'runaway-truck', title: 'Runaway truck', size: 'big', group: 'road', rules: { limit: 90 },
    when: () => 1.1,
    run(s) {
      const at = s.spot({ min: 60, max: 125, length: 30 });
      const truck = at && s.car(['logging_truck', 'garbage_truck', 'bus', 'pickup', 'van'], { edge: at.edge, t: Math.min(at.t, 0.15) }, 1.6);
      return truck ? runaway(s, truck) : null;
    },
  },
  {
    id: 'burst-main', title: 'Burst water main', size: 'big', group: 'utilities', rules: { limit: 150 },
    when: (w) => (w.deps.mountain || (w.deps.snow ?? 0) > 0.2 ? 0 : 1),
    run(s) {
      const at = s.spot({ min: 40, max: 85, length: 24 });
      return at ? burstMain(s, at) : null;
    },
  },
  {
    id: 'gas-leak', title: 'Gas leak and evacuation', size: 'big', group: 'utilities', rules: { limit: 160, blocks: true },
    when: (w) => (w.deps.mountain ? 0 : 0.8),
    run(s) {
      const at = s.spot({ min: 55, max: 100, length: 34 });
      return at && at.edge.length > 30 ? gasLeak(s, at) : null;
    },
  },
  {
    id: 'power-cut', title: 'Power cut, block by block', size: 'big', group: 'utilities', rules: { limit: 165, leave: 320 },
    when: (w) => (w.deps.night > 0.6 ? (w.deps.mountain ? 0.5 : 1.3) : 0),
    run(s) {
      const at = s.spot({ min: 30, max: 75 });
      return at ? powerCut(s, at) : null;
    },
  },
  {
    id: 'storm-fire', title: 'Lightning starts a fire', size: 'big', group: 'weather', rules: { limit: 130 },
    when: (w) => (w.raining > 0.45 || w.lightning > 0 ? 2.2 : 0),
    run(s) {
      const at = s.spot({ min: 34, max: 75 });
      return at ? stormFire(s, at) : null;
    },
  },
  {
    id: 'helicopter-down', title: 'Police helicopter comes down', size: 'big', group: 'air', rules: { limit: 190, blocks: true }, cooldown: 2400,
    when: (w) => ((w.deps.wanted ?? 0) === 0 && w.hooks.heliFree() ? 0.6 : 0),
    run(s) {
      const at = s.spot({ min: 48, max: 95, length: 30 });
      return at && s.hooks.heliFree() ? helicopterDown(s, at) : null;
    },
  },
  {
    id: 'plane-down', title: 'Light aircraft lands on the road', size: 'big', group: 'air', rules: { limit: 300, leave: 330, blocks: true }, cooldown: 2400,
    when: (w) => (between(w.deps.hour, 7, 19) && w.raining < 0.4 ? (w.deps.mountain ? 1.1 : 0.6) : 0),
    run(s) {
      const at = s.spot({ min: 55, max: 130, length: 34 });
      return at ? planeDown(s, at) : null;
    },
  },
];
