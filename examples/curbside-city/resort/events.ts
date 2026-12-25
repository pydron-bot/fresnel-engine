/** What happens only on Palmera: a yacht with nobody aboard, a night of supercars, a band on the beach, a bad evening for the casino, and a valet with the wrong keys. */
import type { SidewalkPed, TrafficAgent } from '../../../src/kits/urban/index';
import { BUSKER, CREW, GROOM, GUARD, OFFICER, ROBBER, STAR, dancer, tourist } from '../events/outfits';
import type { EventWorld, Script, Spot, Stage } from '../events/stage';
import { between, type CurbsideEvent } from '../events/types';
import { COURT, STAGE } from './layout';

type At = { x: number; z: number };
const off = (w: EventWorld, at: At): number => Math.hypot(w.deps.playerX - at.x, w.deps.playerZ - at.z);

/** Water a boat can drift along with somebody ashore to see it: from, to, and where its owner runs beside it. */
const REACHES: readonly { from: At; to: At; ashore: number }[] = [
  { from: { x: 290, z: 40 }, to: { x: 269.4, z: 196 }, ashore: 261 },
  { from: { x: 290, z: 236 }, to: { x: 269.4, z: 72 }, ashore: 261 },
  { from: { x: 286, z: -30 }, to: { x: 269.4, z: 40 }, ashore: 261 },
];
const middle = (r: (typeof REACHES)[number]): At => ({ x: r.ashore, z: (r.from.z + r.to.z) / 2 });

function* adrift(s: Stage, reach: (typeof REACHES)[number]): Script {
  const { hooks } = s, { from, to } = reach, long = Math.hypot(to.x - from.x, to.z - from.z), way = Math.atan2(to.x - from.x, to.z - from.z);
  s.intensity = 0.4;
  const boat = s.put('yacht', from.x, from.z, way + 0.5);
  s.x = reach.ashore; s.z = from.z;
  const owner = s.person({ x: reach.ashore, z: from.z + Math.sign(to.z - from.z) * 6 }, tourist(0));
  s.hint('There’s nobody on that yacht');
  hooks.scanner(`Yacht adrift off ${hooks.areaAt(reach.ashore, from.z)}. Nobody aboard. Owner is ashore, and loud.`);
  let gone = 0, held = 0, told = false, aground = false;
  const line = (): At => ({ x: reach.ashore, z: boat.z });
  const caught = yield* s.until(() => {
    // It comes in on the tide, turning, until somebody takes its weight.
    gone += s.dt * (held > 0 ? 0.5 : 2.05);
    const u = Math.min(1, gone / long);
    boat.x = from.x + (to.x - from.x) * u;
    boat.z = from.z + (to.z - from.z) * u;
    boat.yaw = way + Math.sin(s.clock * 0.16) * 0.5 * (1 - u);
    boat.roll = Math.sin(s.clock * 0.8) * 0.05;
    boat.y = Math.sin(s.clock * 0.7) * 0.08;
    s.x = reach.ashore; s.z = boat.z;
    if (owner && s.up(owner)) {
      s.go(owner, reach.ashore, boat.z + Math.sign(to.z - from.z) * 3, 2.7, 1);
      if (s.every(3.1)) s.model(owner)?.hail(1);
      if (!told && s.near(owner, 20)) { told = true; s.say('Owner', 'I only got off for an ice cream! Take the line! Anyone!', 4); s.tell('Stand by the bow on the quay to take its line'); }
    }
    // On foot at the edge, abreast of it, for long enough to get a turn round a bollard.
    const by = !s.deps.playerInCar && Math.abs(s.deps.playerZ - boat.z) < 7 && Math.abs(s.deps.playerX - reach.ashore) < 7 && boat.x - reach.ashore < 21;
    held = by ? held + s.dt : Math.max(0, held - s.dt * 2);
    if (by) for (let i = 1; i < 6; i++) s.show('box', s.deps.playerX + ((boat.x - 1.4 - s.deps.playerX) * i) / 6, 0.9 + Math.sin((i / 6) * Math.PI) * -0.4, s.deps.playerZ + ((boat.z - s.deps.playerZ) * i) / 6, 0, 0xe8dcb8, 0.32, 0.05, 0.05);
    aground = u >= 1;
    return held > 3.2 || aground;
  }, 110);
  const edge = line();
  if (caught && !aground) {
    hooks.sound('knock', boat.x, boat.z, 0.8, 0.7);
    if (owner && s.up(owner)) { s.model(owner)?.cheer(3); s.say('Owner', 'You’re a sailor! I’m not. I sell mattresses.', 4); }
    hooks.pay(650, 'You caught a yacht');
    hooks.sting('pass');
    if (owner) hooks.remember(owner, 50);
    hooks.gossip(['A yacht got loose by {area} {when}. Somebody just took the rope and held on.'], edge.x, edge.z);
  } else {
    hooks.sound('crash_mid', boat.x, boat.z);
    s.shakeFor(edge, 34, 0.4);
    for (let i = 0; i < 4; i++) hooks.sparks(boat.x - 2, 1.4, boat.z + i - 2, 1);
    s.dust(reach.ashore + 2, boat.z, 1.2, 14, 0xe8e2d4);
    if (owner && s.up(owner)) s.say('Owner', 'That’s the paint. That’s all the paint.', 4);
    hooks.gossip(['Somebody parked a yacht in the quay wall by {area} {when}. It’s still there. So’s the wall.'], edge.x, edge.z);
    s.onlookers(4, { x: reach.ashore - 2, z: boat.z }, 2.4);
  }
  yield* s.until(() => { boat.roll = Math.sin(s.clock * 0.8) * 0.03; if (!aground && !s.near(edge, 60)) return true; return false; }, 9);
}

const PAINTS = [0xffb300, 0xe33b3b, 0x24c1c9, 0xffffff, 0x8a3ffc, 0x14161c];

function* supercars(s: Stage, at: Spot, cars: TrafficAgent[]): Script {
  const { hooks, deps } = s;
  s.intensity = 0.4;
  const crowd = s.onlookers(8, s.off(at, 6.6), 2.6), host = s.person(s.off(at, 6.2, 6), STAR);
  s.hint('Every sports car on the Parade is parked in one place');
  hooks.gossip(['The supercars are out by {area}. Nobody goes anywhere, they just stand next to them.'], at.x, at.z);
  let hello = false, invited = false, burnt = 0, last = -9;
  const fine = (): boolean => ['sports', 'muscle', 'limo'].includes(deps.playerCarArch ?? '');
  yield* s.until(() => {
    cars.forEach((c, i) => {
      if (s.lost(c)) return;
      if (s.every(4.6, i * 1.3)) { hooks.sound('eng_high', c.x, c.z, 0.6, 0.8 + i * 0.13); s.smoke(c.x - Math.sin(c.yaw) * 2.3, 0.35, c.z - Math.cos(c.yaw) * 2.3, 0.5, 0xc9cdd2); }
    });
    if (s.every(2.3)) { const p = crowd[Math.floor(s.rand() * crowd.length)]; if (p && s.up(p)) s.film(p); }
    if (host && s.up(host)) s.face(host, { x: deps.playerX, z: deps.playerZ });
    if (!hello && s.near(at, 24)) {
      hello = true;
      s.say('Host', deps.playerInCar ? (fine() ? 'Now THAT is a car. Park it where people can see it!' : 'Darling, the car wash is on Coral Avenue.') : 'Look, don’t lean. He counts the fingerprints.', 4);
    }
    if (deps.playerInCar && fine() && !invited && s.stopped(at, 16)) { invited = true; hooks.pay(150, 'Best in show, they say'); for (const p of crowd) s.model(p)?.cheer(2.4); s.say('Host', 'Now make it cry. Wheels, darling. WHEELS.', 4); }
    // A slide or a spin among them, and the street goes up.
    if (invited && deps.playerInCar && s.near(at, 32) && s.world.pace > 8 && s.clock - last > 3) { last = s.clock; burnt++; for (const p of crowd) s.model(p)?.cheer(2); hooks.pay(60, 'The crowd likes it'); }
    if (cars.some((c) => s.rammed(c))) { s.say('Host', 'That was one of four in the world! Three!', 4); hooks.heat(0.8, 'Hit a car worth more than the street'); return true; }
    return burnt >= 4 || s.heard('shot', at, 45) || s.heard('blast', at, 60);
  }, 95);
  // They leave as they do everything: loudly, and one at a time.
  for (const c of cars) {
    if (s.lost(c)) continue;
    hooks.sound('eng_high', c.x, c.z, 1, 1.15);
    s.smoke(c.x - Math.sin(c.yaw) * 2.2, 0.4, c.z - Math.cos(c.yaw) * 2.2, 1, 0xd8dade);
    s.free(c, 20, 25);
    yield* s.wait(1.5);
  }
  yield* s.wait(6);
}

function* concert(s: Stage): Script {
  const { hooks } = s, c = Math.cos(STAGE.rot), n = Math.sin(STAGE.rot);
  // In the stage's own metres: x across it, z out to the crowd.
  const on = (x: number, z: number): At => ({ x: STAGE.x + x * c + z * n, z: STAGE.z - x * n + z * c });
  s.x = STAGE.x; s.z = STAGE.z;
  s.intensity = 0.45;
  const band = [[0, 1.4], [-2.6, 0.2], [2.6, 0.2]].map(([x, z], i) => s.person(on(x, z), [STAR, BUSKER, CREW][i])).filter((p) => p !== null);
  if (!band.length) return;
  const guitar = s.put('guitar', STAGE.x, STAGE.z);
  for (const x of [-6.6, 6.6]) { const p = on(x, 6.4); s.put('speaker', p.x, p.z, STAGE.rot); s.solid(`stack${x}`, { ...p, yaw: STAGE.rot }, 1.2, 1.1, 2.1); }
  const crowd: SidewalkPed[] = [];
  for (let i = 0; i < 12; i++) { const p = s.person(on((i % 4) * 2.3 - 3.5 + (i % 3) * 0.4, 10.5 + Math.floor(i / 4) * 2.2), i % 3 ? dancer(i) : tourist(i)); if (p) crowd.push(p); }
  s.hint('There’s a band on the beach');
  hooks.gossip(['There’s a band on the sand by {area} tonight. You can hear it from the pier.'], STAGE.x, STAGE.z);
  const HUES = [[1, 0.3, 0.6], [0.3, 0.9, 1], [1, 0.8, 0.3]] as const;
  let song = 0, joined = 0, called = false;
  const stop = yield* s.until(() => {
    const beat = s.clock * 4.2;
    hooks.loop('event-concert', 'bar_music', STAGE.x, STAGE.z, 1.9, 1.08 + (Math.floor(s.clock / 26) % 2) * 0.06);
    band.forEach((p, i) => {
      if (p.mode !== 'walk') return;
      const to = on([0, -2.6, 2.6][i], [1.4, 0.2, 0.2][i]);
      s.go(p, to.x, to.z, 1.6, 0.3);
      p.yaw = STAGE.rot + Math.sin(beat * 0.5 + i) * 0.3;
      if (i === 0 && s.every(6)) s.model(p)?.cheer(1.4);
    });
    const g = band[1] ?? band[0], h = s.off(g, 0.05, 0.24);
    Object.assign(guitar, { x: h.x, z: h.z, y: s.groundAt(h.x, h.z) + 1.02, yaw: g.yaw, roll: 1.15 });
    crowd.forEach((p, i) => {
      if (p.mode !== 'walk') return;
      s.face(p, STAGE);
      p.yaw += Math.sin(beat + i * 1.3) * 0.4;
      if (s.every(5.2, i * 0.4)) s.model(p)?.cheer(1.6);
    });
    if (s.every(1.7)) { const [r, gr, b] = HUES[song++ % 3], x = on(((song * 5) % 13) - 6, -1); s.deps.flashes.flash(x.x, s.groundAt(x.x, x.z) + 5, x.z, (Math.round(r * 255) << 16) | (Math.round(gr * 255) << 8) | Math.round(b * 255), 3, 16, 0.5); }
    s.intensity = 0.45 + Math.min(0.25, joined * 0.02);
    if (!s.deps.playerInCar && s.near(on(0, 13), 9)) { joined += s.dt; if (!called && joined > 6) { called = true; s.say('Singer', 'You at the front! What’s your name? Never mind, we’re loud!', 4); hooks.pay(40, 'You were in the front row'); } }
    return s.heard('shot', STAGE, 60) || s.heard('blast', STAGE, 80) || band.every((p) => s.quit(p, 9));
  }, 100);
  if (stop) { s.panic(STAGE.x, STAGE.z, 34, true); hooks.gossip(['Shots at the beach concert {when}. They got the drummer’s good side, though. He’s fine. He’s unbearable.'], STAGE.x, STAGE.z); yield* s.wait(5); return; }
  // The last song.
  for (let i = 0; i < 9; i++) {
    hooks.loop('event-concert', 'bar_music', STAGE.x, STAGE.z, 1.9, 1.16);
    const [r, g, b] = HUES[i % 3], x = on((i % 5) * 5 - 10, -14);
    hooks.firework(x.x, 24 + (i % 3) * 7, x.z, r, g, b);
    for (const p of [...band, ...crowd]) if (p.mode === 'walk') s.model(p)?.cheer(1.2);
    yield* s.wait(0.7);
  }
  if (called) s.say('Singer', 'Thank you, Palmera! Mind the lifeguard!', 4);
  yield* s.wait(4);
}

function* casino(s: Stage, car: TrafficAgent): Script {
  const { hooks } = s, door = { x: -50.5, z: 0 };
  s.x = door.x; s.z = door.z;
  s.intensity = 0.75;
  const crew = [0, 1, 2].map((i) => s.person({ x: door.x, z: i * 1.5 - 1.5 }, ROBBER)).filter((p) => p !== null), guard = s.person({ x: door.x + 0.6, z: 4.5 }, GUARD), host = s.person({ x: door.x + 0.4, z: -5 }, GROOM);
  if (crew.length < 2) return;
  for (const r of crew) { r.suspect = true; r.temper = 'armed'; s.model(r)?.hold('smg'); }
  s.finally(() => { for (const r of crew) s.model(r)?.hold(null); });
  car.hazards = true;
  hooks.scanner(`Robbery at the casino, ${hooks.areaAt(door.x, door.z)}. Three armed, one car waiting.`);
  s.hint('That’s not how people usually leave the casino');
  s.panic(door.x, door.z, 30);
  if (host) s.say('Croupier', 'They took the big table! Not the money. The TABLE! And the money.', 4);
  // Out across the court with a bag each, dropping notes.
  const bags = crew.map((r) => s.put('bag', r.x, r.z, 0.4));
  const provoked = (): boolean => crew.some((r) => r.mode === 'down' || s.heard('shot', r, 36)) || s.rammed(car);
  let shot = false, taken = 0;
  const take = (): void => { for (const [i, b] of bags.entries()) if (!b.gone && !crew.some((r, k) => k === i && s.up(r) && !shot) && s.near(b, s.deps.playerInCar ? 3 : 1.8)) { b.gone = true; taken++; hooks.pay(900, 'The house’s money'); hooks.heat(1.2, 'Kept the casino’s money'); } };
  yield* s.until(() => {
    hooks.loop('event-alarm', 'alarm', door.x, door.z);
    if (guard) { guard.cower = 1; s.face(guard, crew[0]); }
    if (host && s.every(2.4)) s.model(host)?.hail(1);
    shot = shot || provoked();
    let there = 0;
    crew.forEach((r, i) => {
      const left = s.go(r, car.x + 2.2, car.z + (i - 1) * 1.6, 3.3, 1.3);
      if (!shot) Object.assign(bags[i], { x: r.x + Math.sin(r.yaw) * 0.35, z: r.z + Math.cos(r.yaw) * 0.35, y: s.groundAt(r.x, r.z) + 0.55 });
      if (left <= 1.3) there++;
    });
    if (s.every(0.5)) { const b = bags[Math.floor(s.rand() * bags.length)], note = s.put('box', b.x, b.z, s.rand() * 6, 0x6fae7a, 0.5); note.w = 0.16; note.h = 0.01; note.l = 0.08; s.throw(note, s.between(-1.4, 1.4), 1.6, s.between(-1.4, 1.4), 0.01); }
    take();
    return shot || there >= crew.length || s.lost(car);
  }, 24);
  if (shot || s.lost(car)) {
    for (const b of bags) if (!b.gone) b.y = s.groundAt(b.x, b.z);
    s.intensity = 1;
    for (const r of crew) if (s.up(r)) s.deps.crowd.provoke(r, s.deps.playerX, s.deps.playerZ);
    const standing = (): SidewalkPed[] => crew.filter((r) => s.up(r) || r.mode === 'shoot' || r.mode === 'fight');
    yield* s.until(() => { take(); hooks.loop('event-alarm', 'alarm', door.x, door.z); return standing().length === 0 || !s.near(door, 80); }, 50);
    if (standing().length === 0 && taken === 0) { hooks.pay(1500, 'The house thanks you'); hooks.sting('pass'); if (host && s.up(host)) s.say('Croupier', 'On the house. Tonight only. Drinks not included.', 4); if (guard) hooks.remember(guard, 40); }
    hooks.gossip([taken ? 'Somebody robbed the people robbing the casino {when}. I respect it.' : 'Three with guns came out of the casino {when} and met the wrong person.'], door.x, door.z);
    const cop = s.send('police', door);
    if (cop) yield* s.until(() => { take(); return cop.call?.onScene === true || s.lost(cop); }, 30);
    if (cop && !s.lost(cop)) s.out(cop, door, OFFICER);
    yield* s.until(() => { take(); return false; }, 6);
    return;
  }
  for (const b of bags) b.gone = true;
  yield* s.until(() => crew.map((r) => s.board(r, car, 3.8)).every(Boolean), 9);
  if (guard) guard.cower = 0;
  if (s.lost(car)) return;
  car.occupied = true;
  car.hazards = false;
  hooks.gossip(['They hit the casino {when}. Walked out the front door. The valet held it.'], door.x, door.z);
  s.free(car, 21, 60);
  const cops = [s.send('police', car, 0), s.send('police', car, 0)].filter((c) => c !== null), before = car.damage.lastPlayerHit;
  let told = false, from = s.clock;
  yield* s.until(() => {
    s.x = car.x; s.z = car.z;
    if (s.every(4)) for (const c of cops) if (!s.lost(c) && c.call && !c.call.follow) s.deps.traffic.redirect(c, car.x, car.z);
    if (s.every(0.8)) s.panic(car.x, car.z, 8);
    if (!told && car.damage.lastPlayerHit !== before) { told = true; from = Math.max(from, s.clock - 25); s.tell('That slowed them down. Stop the car'); }
    return s.lost(car) || car.hp < car.maxHp * 0.55 || s.clock - from > 50;
  }, 100);
  if (car.damage.lastPlayerHit !== before && (car.wrecked || car.hp < car.maxHp * 0.55)) {
    s.hold(car);
    car.hazards = true;
    for (let i = 0; i < 3; i++) s.loot('bag', s.off(car, 1.6 + i * 0.6, -1.5 - i), 500, 'Straight from the big table', () => hooks.heat(0.8, 'Kept the casino’s money'));
    hooks.pay(900, 'You stopped the getaway');
    hooks.sting('pass');
    yield* s.wait(16);
  }
}

function* wrongKeys(s: Stage, at: Spot, car: TrafficAgent): Script {
  const { hooks } = s;
  s.intensity = 0.2;
  const guest = s.person(s.off(at, 6.4, 6), tourist(1)), valet = s.person(s.off(car, 2), GROOM);
  if (!guest || !valet) return;
  const cones = [9, 11, 13].map((on) => { const p = s.off(at, 4.3, on); return s.put('cone', p.x, p.z); });
  yield* s.until(() => s.board(valet, car) || s.quit(valet), 7);
  if (s.quit(valet) || s.lost(car)) return;
  car.occupied = true;
  hooks.sound('eng_high', car.x, car.z, 0.9, 1.1);
  s.smoke(car.x - Math.sin(car.yaw) * 2.2, 0.4, car.z - Math.cos(car.yaw) * 2.2, 0.9, 0xd8dade);
  let hit = false;
  yield* s.until(() => {
    const on = s.along(at, car);
    s.drive(car, on < 10 ? 12 : Math.max(0, car.speed - s.dt * 11), on < 4 ? 2.6 : 4.2);
    s.plough(car);
    if (on > 7.6 && !hit) { hit = true; hooks.sound('crash_mid', car.x, car.z, 0.7); for (const c of cones) s.throw(c, s.between(-3, 3) + Math.sin(at.yaw) * 5, s.between(2, 5), s.between(-3, 3) + Math.cos(at.yaw) * 5, 0.1); s.shakeFor(at, 26, 0.2); }
    s.face(guest, car);
    return s.lost(car) || (hit && car.speed < 0.4);
  }, 14);
  if (s.lost(car)) return;
  car.hazards = true;
  car.occupied = false;
  const back = s.out(car, guest, GROOM);
  yield* s.until(() => { if (back) s.face(back, guest); s.face(guest, back ?? car); if (s.every(2)) s.model(guest)?.hail(0.8); return s.clock > 14; }, 5);
  s.say('Guest', s.pick(['That is not my car.', 'I came on the bus.', 'Mine’s the blue one. It was the blue one.']), 4);
  yield* s.wait(3.5);
  s.say('Valet', s.pick(['Sir, tonight it is.', 'Then nobody saw this.', 'You’ll want a different ticket, then.']), 4);
  hooks.gossip(['The valet by {area} brought me somebody else’s sports car {when}. I very nearly tipped him.'], at.x, at.z);
  yield* s.wait(6);
}

/** The Parade and the avenues behind it: where a car is looked at. */
const inTown = (x: number, z: number): boolean => x < 60 && x > -215 && Math.abs(z) < 420;

export const PALMERA_EVENTS: readonly CurbsideEvent[] = [
  {
    id: 'yacht-adrift', title: 'A yacht with nobody aboard', size: 'big', group: 'mishap', rules: { limit: 150, leave: 260 },
    when: (w) => (REACHES.some((r) => off(w, middle(r)) < 190) && w.raining < 0.7 ? 2.6 : 0),
    run(s) {
      const open = REACHES.filter((r) => Math.hypot(s.deps.playerX - r.from.x, s.deps.playerZ - r.from.z) > 38 && Math.hypot(s.deps.playerX - middle(r).x, s.deps.playerZ - middle(r).z) < 190);
      return open.length ? adrift(s, s.pick(open)) : null;
    },
  },
  {
    id: 'supercar-meet', title: 'Every sports car on the Parade', size: 'big', group: 'show', rules: { limit: 130 },
    when: (w) => (between(w.deps.hour, 17, 3) && w.raining < 0.3 && inTown(w.deps.playerX, w.deps.playerZ) ? (w.weekday > 4 ? 1.7 : 0.9) : 0),
    run(s) {
      const at = s.spot({ min: 48, max: 105, length: 26, ok: (x, z, e) => e.length > 48 && inTown(x, z) });
      if (!at) return null;
      const cars = [12, 6, 0, -6, -12].map((on, i) => { const t = at.t + on / at.edge.length; return t > 0.04 && t < 0.96 ? s.car(['sports', 'muscle'], { edge: at.edge, t }, 4.7, PAINTS[i]) : null; }).filter((c) => c !== null);
      return cars.length >= 2 ? supercars(s, at, cars) : null;
    },
  },
  {
    id: 'beach-concert', title: 'A band on the beach', size: 'big', group: 'show', rules: { limit: 140, leave: 260 },
    when: (w) => (between(w.deps.hour, 17.5, 1) && w.raining < 0.2 && off(w, STAGE) < 230 && off(w, STAGE) > 40 ? 2.4 : 0),
    run: (s) => concert(s),
  },
  {
    id: 'casino-robbery', title: 'The casino is robbed', size: 'big', group: 'crime', rules: { limit: 220, leave: 320 },
    when: (w) => (between(w.deps.hour, 18, 5) && (w.deps.wanted ?? 0) === 0 && off(w, COURT) < 210 && off(w, COURT) > 45 ? 2.4 : 0),
    run(s) {
      // The getaway waits on the avenue at the court's edge.
      const e = s.deps.graph.edges.map((edge) => { const a = s.deps.graph.lanePosition(edge, 0.5, 0); return { edge, d: Math.hypot(a.x + 88, a.z) }; }).filter((q) => q.edge.length > 20 && q.edge.style !== 'causeway').sort((a, b) => a.d - b.d)[0];
      const car = e && e.d < 60 ? s.car(['sports', 'muscle', 'sedan'], { edge: e.edge, t: 0.5 }, 3.4, 0x14161c) : null;
      return car ? casino(s, car) : null;
    },
  },
  {
    id: 'wrong-keys', title: 'The valet and somebody else’s car', size: 'small', group: 'people', rules: { limit: 60, leave: 130 },
    when: (w) => (between(w.deps.hour, 11, 2) && inTown(w.deps.playerX, w.deps.playerZ) ? 0.9 : 0),
    run(s) {
      const at = s.spot({ min: 34, max: 80, length: 26, ok: (x, z) => inTown(x, z) });
      const car = at && s.car(['sports', 'muscle', 'limo'], { edge: at.edge, t: Math.max(0.04, at.t - 9 / at.edge.length) }, 2.6);
      return at && car ? wrongKeys(s, at, car) : null;
    },
  },
];
