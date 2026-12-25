/** People out in the street on purpose: a film crew, runners, a carnival, a wedding, a crowd that starts to dance. And animals that aren't. */
import type { SidewalkPed, TrafficAgent } from '../../../src/kits/urban/index';
import { gapTo, pointAhead, straightOn } from '../laneTrack';
import type { Thing } from './props';
import { barricade } from './mishaps';
import { BRIDE, BUSKER, CREW, DIRECTOR, GROOM, KEEPER, STAR, STEWARD, STUNT, dancer, runner, tourist } from './outfits';
import type { Script, Spot, Stage } from './stage';
import { between, type CurbsideEvent } from './types';

function* filmShoot(s: Stage, at: Spot, stunt: TrafficAgent): Script {
  const { hooks } = s;
  s.intensity = 0.45;
  s.close(at.edge);
  barricade(s, at, 26);
  barricade(s, at, -30);
  const set = s.off(at, 5.4, 3);
  const camera = s.put('camera', set.x, set.z, at.yaw + Math.PI / 2 + Math.PI);
  for (const on of [-3, 9]) { const p = s.off(at, 6.2, on); s.put('light', p.x, p.z, at.yaw + Math.PI / 2 + Math.PI); }
  const crew = [s.person(s.off(at, 6.6, 1.6), DIRECTOR), s.person(s.off(at, 6.1, 3), CREW), s.person(s.off(at, 6.4, 7.4), CREW)].filter((p) => p !== null);
  const director = crew[0];
  const driver = s.person(s.off(stunt, 2), STUNT);
  // What it is meant to go through.
  const boxes: Thing[] = [];
  for (let i = 0; i < 7; i++) { const p = s.off(at, -1.4 + (i % 3) * 1.05, 8 + Math.floor(i / 3) * 1.02); boxes.push(s.put('crate', p.x, p.z, at.yaw, 0xffffff, i === 6 ? 0.96 : 0)); }
  s.onlookers(5, s.off(at, 7.6, -8), 2.6);
  s.hint('They’re shooting a film here');
  let spoiled = 0;
  const onSet = (): boolean => s.near(at, 15) && s.deps.playerInCar;
  const ready = yield* s.until(() => {
    if (director) { s.face(director, stunt); if (s.every(2.6)) s.model(director)?.hail(0.9); }
    if (crew[1]) s.face(crew[1], at);
    if (onSet() && spoiled === 0) { spoiled = 1; s.say('Director', 'CUT! Who is that in my shot?', 4); hooks.sound('airhorn', set.x, set.z); }
    // The stuntman's lost his nerve, and there's the player with a car.
    return s.clock > 17 && (driver ? s.board(driver, stunt) : true);
  }, 34);
  if (!ready) return;
  s.say('Director', spoiled ? 'Again! And somebody move that car!' : 'And… action!', 3);
  hooks.sound('airhorn', set.x, set.z);
  s.intensity = 0.8;
  // Wrong this time: too fast, or alight.
  const alight = s.rand() < 0.6;
  let hitAt = -1;
  yield* s.until(() => {
    s.drive(stunt, hitAt < 0 ? 19 : Math.max(0, stunt.speed - s.dt * 12), hitAt < 0 ? 0 : 0.4);
    const a = s.along(at, stunt);
    if (crew[1]) s.face(crew[1], stunt);
    camera.yaw = Math.atan2(stunt.x - camera.x, stunt.z - camera.z);
    if (s.every(0.5)) s.panic(stunt.x + Math.sin(stunt.yaw) * 9, stunt.z + Math.cos(stunt.yaw) * 9, 6);
    s.plough(stunt);
    if (hitAt < 0 && a > 5.4) {
      hitAt = s.clock;
      hooks.sound('crash_heavy', stunt.x, stunt.z);
      s.shakeFor(at, 40, 0.4);
      s.dust(stunt.x, stunt.z, 1.4, 16, 0xb98a55);
      for (const b of boxes) s.throw(b, Math.sin(at.yaw) * s.between(4, 13) + s.between(-4, 4), s.between(3, 8), Math.cos(at.yaw) * s.between(4, 13) + s.between(-4, 4), 0);
    }
    if (hitAt >= 0 && alight) s.fire(stunt.x, s.groundAt(stunt.x, stunt.z) + 0.8, stunt.z, 1.2);
    return hitAt >= 0 && stunt.speed < 0.4;
  }, 18);
  stunt.hazards = true;
  const out = s.out(stunt, camera, STUNT);
  stunt.occupied = false;
  // Whenever this ends, nobody's car drives on with nobody in it.
  const manned = (): void => { if (!s.lost(stunt)) stunt.occupied = true; };
  s.finally(manned);
  if (alight && !s.lost(stunt)) {
    s.say('Director', 'That’s not in the script. RUN!', 3);
    for (const p of [...crew, out]) if (p) s.deps.crowd.scare(p, stunt.x, stunt.z, 6);
    s.panic(stunt.x, stunt.z, 26);
    for (let t = 0; t < 4.5 && !s.lost(stunt); t += s.dt) { s.fire(stunt.x, s.groundAt(stunt.x, stunt.z) + 0.7, stunt.z, 1.3 + t * 0.4); yield; }
    if (!s.lost(stunt)) { stunt.sceneLocked = false; s.deps.traffic.damageAgent(stunt, stunt.maxHp, 0, false); }
    hooks.gossip(['The stunt on that film by {area} went wrong {when}. They kept the camera running.'], at.x, at.z);
    yield* s.wait(7);
    if (director && director.mode !== 'down') s.say('Director', 'Did we get it? Tell me we got it.', 4);
  } else {
    if (director) { s.model(director)?.cheer(3); s.say('Director', 'Beautiful. Now one more, for safety.', 4); }
    hooks.gossip(['They’re filming by {area}. A car went straight through a wall of crates.'], at.x, at.z);
    // One more, and there is a car here with somebody in it: through the marks at speed.
    if (s.deps.playerInCar && s.near(at, 70)) {
      yield* s.wait(4);
      const marks = [s.off(at, -1.4, 4), s.off(at, 1.4, 4)].map((p) => s.put('cone', p.x, p.z));
      yield* s.until(() => !out || s.board(out, stunt), 8);
      manned();
      s.letGo(stunt);
      s.say('Director', 'You! Between the cones, faster than a hundred. I’m paying!', 5);
      const line = s.off(at, 0, 4);
      let best = 0;
      const did = yield* s.until(() => { if (s.near(line, 3.2)) best = Math.max(best, s.world.pace * 3.6); return best > 0 && !s.near(line, 8); }, 45);
      if (did && best >= 90) { hooks.pay(400 + Math.round(best) * 2, 'Stunt driving'); hooks.sting('pass'); if (director) s.model(director)?.cheer(3); }
      else if (did) s.say('Director', `${Math.round(best)}? My mother drives faster. Thank you, next!`, 4);
      for (const m of marks) m.gone = true;
    }
  }
  yield* s.wait(8);
}

/** How somebody passes along a line of points: which leg, and how far. */
interface Pace { p: SidewalkPed; leg: number; lane: number; speed: number; done: boolean }

function* marathon(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.4;
  s.close(at.edge);
  // The length of the road they have, from one end to the other.
  const course = [-46, -30, -14, 2, 18, 34].map((on) => pointAhead(s.deps.graph, at.edge, at.t, Math.max(-at.t * at.edge.length + 1, on), 0)).filter((p) => p !== null);
  const line = course[course.length - 1];
  const gate = s.put('arch', line.x, line.z, Math.atan2(line.edge.dx, line.edge.dz));
  barricade(s, { ...course[0], yaw: at.yaw }, -4);
  const stewards = [s.person(s.off({ ...course[0], yaw: at.yaw }, 3), STEWARD), s.person(s.off({ ...line, yaw: at.yaw }, 6), STEWARD)].filter((p) => p !== null);
  s.onlookers(8, s.off(at, 6.4, 6), 1.8);
  s.hint('The city run. The road’s theirs for a minute');
  hooks.scanner(`City run going through ${hooks.areaAt(at.x, at.z)}. Road’s closed, go round.`);
  const field: Pace[] = [];
  const names = ['Number 7', 'Number 212', 'A man dressed as a lobster', 'Number 48', 'Last year’s winner'];
  let sent = 0, home = 0, spoilt = false, joined = false, mine = 0;
  const total = 11;
  const winner = s.pick(names);
  yield* s.until(() => {
    if (sent < total && s.every(0.85)) {
      const p = s.person(s.off({ ...course[0], yaw: at.yaw }, (sent % 3) * 1.4 - 1.4, -2), runner(sent));
      if (p) field.push({ p, leg: 1, lane: (sent % 4) * 1.15 - 1.7, speed: s.between(3.7, 4.7), done: false });
      sent++;
    }
    for (const r of field) {
      if (r.done) continue;
      if (r.p.mode === 'down') { r.done = true; home++; spoilt = true; continue; }
      const c = course[r.leg];
      const to = s.off({ x: c.x, z: c.z, yaw: Math.atan2(c.edge.dx, c.edge.dz) }, r.lane);
      const left = s.go(r.p, to.x, to.z, r.speed, 0.8);
      if (left > 0.8) continue;
      if (++r.leg < course.length) continue;
      r.done = true;
      home++;
      s.model(r.p)?.cheer(3);
      if (home === 1) { s.tell(`${winner} wins the city run`); hooks.firework(line.x, 15, line.z, 0.3, 0.7, 1); }
      r.p.yaw += 0.9;
    }
    for (const w of stewards) { s.face(w, { x: s.deps.playerX, z: s.deps.playerZ }); if (s.near(w, 26) && s.deps.playerInCar && s.every(1.2)) s.model(w)?.hail(0.8); }
    if (s.near(at, 24) && s.deps.playerInCar && s.world.pace > 5 && !spoilt) {
      spoilt = true;
      s.say('Steward', 'There are people running here! Turn round!', 4);
      hooks.heat(0.5, 'Driving through a race');
    }
    // On foot, the player can run it too.
    if (!s.deps.playerInCar) {
      if (!joined && s.near(course[0], 7) && s.world.pace > 3) { joined = true; hooks.toast('You’re in. Run to the arch'); }
      if (joined && mine === 0 && s.near(line, 5)) mine = home + 1;
    }
    return sent >= total && home >= field.length;
  }, 62);
  if (mine > 0) { hooks.pay(mine === 1 ? 500 : 150, mine === 1 ? 'You won the city run' : `You finished the city run, place ${mine}`); hooks.sting('pass'); }
  hooks.gossip([spoilt ? 'Somebody drove through the city run by {area} {when}. In the middle of it!' : `${winner} won the city run by {area} {when}.`], at.x, at.z);
  // Medals, a sit-down.
  for (const r of field) if (r.p.mode === 'walk') r.p.cower = r.lane > 1 ? 4 : 0;
  yield* s.wait(6);
  gate.gone = s.world.hidden(gate.x, gate.z);
}

function* carnival(s: Stage, trucks: TrafficAgent[]): Script {
  const { hooks } = s;
  s.intensity = 0.55;
  const decks = trucks.map((t) => s.put('float', t.x, t.z, t.yaw));
  const strings = trucks.flatMap((t) => [s.put('balloons', t.x, t.z), s.put('balloons', t.x, t.z)]);
  const dancers = Array.from({ length: 9 }, (_, i) => s.person(s.off(trucks[Math.floor(i / 3) % trucks.length], ((i % 3) - 1) * 1.7, -6 - (i % 2)), dancer(i))).filter((p) => p !== null);
  // They drive on the crown of the road, and everybody behind has to wait: no closing needed.
  s.hint('A carnival’s coming down the road');
  let threw = 0, spoilt = false;
  yield* s.until(() => {
    let rolling = false;
    trucks.forEach((t, i) => {
      if (s.lost(t)) return;
      const next = i > 0 ? gapTo(s.deps.graph, t, trucks[i - 1], 40, straightOn) : 40;
      const ahead = s.near(s.off(t, 0, 7), 4.5);
      rolling = s.drive(t, ahead || next < 13 ? 0 : 2.3, 1.7) || rolling;
      const h = s.groundAt(t.x, t.z);
      const bob = Math.sin(s.clock * 4 + i) * 0.03;
      const at = s.off(t, 0, -0.9);
      Object.assign(decks[i], { x: at.x, z: at.z, y: h + 1.12 + bob, yaw: t.yaw });
      [-1, 1].forEach((k, j) => {
        const b = s.off(t, k * 0.95, 1.3);
        Object.assign(strings[i * 2 + j], { x: b.x, z: b.z, y: h + 1.2, roll: Math.sin(s.clock * 1.4 + i + j) * 0.12 });
      });
      if (s.every(0.32, i * 0.1)) {
        const c = s.off(t, s.between(-1.5, 1.5), s.between(-3, 2));
        s.deps.particles.burst({ x: c.x, y: h + 3.2, z: c.z, count: 6, speedMin: 0.5, speedMax: 2.4, upBias: 1.6, gravity: -1.8, drag: 1.5, lifeMin: 1.4, lifeMax: 2.8, sizeStart: 0.1, sizeEnd: 0.09, colorStart: s.pick([0xe8413c, 0xf6c22e, 0x3aa1e0, 0x4db566, 0xf07ab2]), additive: false });
      }
    });
    const lead = trucks[0];
    s.x = lead.x;
    s.z = lead.z;
    hooks.loop('event-carnival', 'bar_music', lead.x, lead.z, 1.6, 1.12);
    dancers.forEach((p, i) => {
      const t = trucks[Math.floor(i / 3) % trucks.length];
      if (p.mode !== 'walk') { spoilt ||= p.mode === 'down'; return; }
      const beat = Math.sin(s.clock * 5.2 + i * 0.9);
      const to = s.off(t, ((i % 3) - 1) * 1.8 + beat * 0.5, -5.8 - (i % 2) * 1.3);
      if (s.go(p, to.x, to.z, 3.2, 0.25) <= 0.6) { p.yaw = t.yaw + beat * 1.3; }
      if (s.every(2.1, i * 0.37)) s.model(p)?.cheer(1.2);
    });
    // Sweets for whoever comes alongside, slowly.
    if (threw < 3 && s.near(lead, 11) && s.world.pace < 4 && s.every(5)) {
      threw++;
      s.loot('balloons', s.off({ x: s.deps.playerX, z: s.deps.playerZ, yaw: lead.yaw }, s.between(-3, 3), 3), 40, 'Thrown from the carnival');
    }
    return !rolling || spoilt;
  }, 75);
  if (spoilt) { s.panic(s.x, s.z, 40, true); hooks.gossip(['Somebody drove into the carnival by {area} {when}. Who does that?'], s.x, s.z); }
  else hooks.gossip(['The carnival came through {area} {when}. I’m still finding confetti.'], s.x, s.z);
  s.onlookers(4, trucks[0], 6);
  yield* s.wait(6);
}

function* wedding(s: Stage, cars: TrafficAgent[]): Script {
  const { hooks } = s;
  const lead = cars[0];
  s.intensity = 0.3;
  cars.forEach((c, i) => {
    s.free(c, 9.5 + i * 0.6);
    c.hazards = true;
    if (i > 0) { s.deps.traffic.pursue(c, cars[i - 1], 9 + i); c.maxSpeed = 12; }
  });
  s.hint('A wedding party. They want everybody to know');
  let along = 0, honked = 0, tipped = false;
  const wreath = cars.flatMap((c) => [s.put('balloons', c.x, c.z)]);
  yield* s.until(() => {
    s.x = lead.x;
    s.z = lead.z;
    cars.forEach((c, i) => {
      if (s.lost(c)) { wreath[i].gone = true; return; }
      if (s.every(2.3, i * 0.8)) hooks.sound('horn', c.x, c.z, 0.8, 0.95 + i * 0.09);
      const b = s.off(c, 0, -1.9);
      Object.assign(wreath[i], { x: b.x, z: b.z, y: s.groundAt(b.x, b.z) + 0.9, pitch: -Math.min(0.9, c.speed * 0.07), yaw: c.yaw });
    });
    const last = cars[cars.length - 1];
    if (s.deps.playerInCar && s.near(last, 24)) along += s.dt;
    if (s.heard('horn', last, 30)) honked = Math.max(honked, 1);
    if (!tipped && along > 9 && honked) {
      tipped = true;
      hooks.pay(200, 'The bride’s uncle insists');
      hooks.sting('pass');
      s.deps.particles.burst({ x: last.x, y: 1.8, z: last.z, count: 30, speedMax: 4, upBias: 3, gravity: -2, lifeMin: 1.4, lifeMax: 2.6, sizeStart: 0.1, sizeEnd: 0.08, colorStart: 0xffffff, colorEnd: 0xffd6e8, additive: false });
    } else if (!tipped && along > 4 && !honked && s.every(8)) hooks.toast('Join in. Lean on the horn');
    return s.lost(lead) || lead.damage.lastPlayerHit > s.deps.simTime - 0.5 || s.clock > 44;
  }, 50);
  if (s.lost(lead)) return;
  const rude = lead.damage.lastPlayerHit > s.deps.simTime - 1;
  s.hold(lead);
  const pair = [s.out(lead, s.off(lead, 5), BRIDE), s.out(lead, s.off(lead, 5), GROOM, 1.2)].filter((p) => p !== null);
  if (rude) s.say('Groom', 'It’s a rental! It’s my WEDDING and it’s a RENTAL!', 4);
  const photo = s.off(lead, 6);
  yield* s.until(() => pair.map((p, i) => s.go(p, photo.x + i * 0.8, photo.z, 1.5, 0.4) <= 0.4).every(Boolean), 7);
  for (const p of pair) { s.face(p, lead); s.model(p)?.cheer(3); }
  s.onlookers(5, photo, 3.4);
  for (let t = 0; t < 8; t += s.dt) {
    if (s.every(2.2)) s.deps.flashes.flash(photo.x, 1.6, photo.z, 0xffffff, 2.4, 10, 0.1);
    yield;
  }
  hooks.gossip([rude ? 'Somebody rammed a wedding car by {area}. The groom cried.' : 'There was a wedding going round {area} {when}. All horns, all day.'], lead.x, lead.z);
  yield* s.until(() => pair.map((p) => s.board(p, lead)).every(Boolean), 9);
}

function* flashMob(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.35;
  const pitch = s.off(at, 6.4);
  const player = s.person(pitch, BUSKER);
  if (!player) return;
  const guitar = s.put('guitar', pitch.x, pitch.z);
  const hat = s.put('barrel', pitch.x, pitch.z, 0, 0x2a2220);
  hat.w = hat.l = 0.55; hat.h = 0.14;
  const front = s.off(at, 5.1);
  hat.x = front.x; hat.z = front.z;
  const mob: SidewalkPed[] = [];
  let tipped = false;
  const play = (): void => {
    if (s.quit(player, 9)) { guitar.gone = true; return; }
    if (player.mode === 'walk') s.face(player, at);
    player.yaw += Math.sin(s.clock * 3.4) * 0.12;
    const h = s.off(player, 0.05, 0.24);
    Object.assign(guitar, { x: h.x, z: h.z, y: s.groundAt(h.x, h.z) + 1.02, yaw: player.yaw, roll: 1.15 });
    hooks.loop('event-busker', 'bar_music', player.x, player.z, 1.2 + mob.length * 0.08, 1.06);
    if (!tipped && s.near(hat, s.deps.playerInCar ? 4 : 1.9) && s.world.pace < 1.4) {
      tipped = true;
      hooks.pay(-10, 'A coin in the hat');
      hooks.remember(player, 35);
      hooks.sound('cash', hat.x, hat.z);
      hooks.toast('He nods, and turns it up');
    }
  };
  s.close(at.edge); // nobody steps into traffic
  yield* s.until(() => { play(); return s.clock > 7 || s.quit(player, 9); }, 12);
  // One by one, people who were only walking past.
  const places = Array.from({ length: 9 }, (_, i) => s.off(at, 4.6 - Math.floor(i / 3) * 1.5, ((i % 3) - 1) * 1.7));
  const lot = s.bystanders(9, pitch, 40);
  while (lot.length < 9) { const p = s.person(s.off(at, 6.4, lot.length % 2 ? 26 : -26)); if (!p) break; lot.push(p); }
  let beat = 0;
  const end = s.clock + 44;
  yield* s.until(() => {
    play();
    if (s.every(1.7) && mob.length < lot.length) mob.push(lot[mob.length]);
    beat += s.dt;
    mob.forEach((p, i) => {
      const to = places[i];
      if (p.mode !== 'walk' || s.go(p, to.x, to.z, 2.6, 0.35) > 0.35) return;
      // All together: left, right, round, arms up.
      const bar = Math.floor(beat / 1.9) % 4, u = (beat / 1.9) % 1;
      p.yaw = at.yaw + Math.PI / 2 + Math.PI + (bar === 2 ? u * Math.PI * 2 : Math.sin(beat * 3.3) * 0.35);
      p.x = to.x + (bar === 0 ? 1 : bar === 1 ? -1 : 0) * Math.sin(u * Math.PI) * 0.7 * Math.sin(at.yaw);
      p.z = to.z + (bar === 0 ? 1 : bar === 1 ? -1 : 0) * Math.sin(u * Math.PI) * 0.7 * Math.cos(at.yaw);
      if (bar === 3 && u < 0.05) s.model(p)?.cheer(1.7);
    });
    s.intensity = 0.35 + mob.length * 0.04;
    if (mob.length === 6 && s.every(30)) hooks.toast('Now the whole street’s dancing');
    return s.clock > end || s.quit(player, 9) || mob.some((p) => p.mode === 'down' && Math.hypot(p.x - at.x, p.z - at.z) < 12) || s.heard('shot', at, 40);
  }, 50);
  for (const p of [player, ...mob]) if (p.mode === 'walk') s.model(p)?.cheer(3);
  if (s.near(at, 14)) hooks.pay(tipped ? 60 : 25, 'For being in the video');
  hooks.gossip(['One man with a guitar by {area}, then the whole street was dancing. I was in it.'], at.x, at.z);
  yield* s.wait(4);
}

function* ostrichLoose(s: Stage, at: Spot, van: TrafficAgent | null): Script {
  const { hooks } = s;
  s.intensity = 0.5;
  const bird = s.put('ostrich', at.x, at.z, at.yaw);
  const legs = [s.put('ostrichLeg', at.x, at.z), s.put('ostrichLeg', at.x, at.z)];
  const keepers = [s.person(s.off(at, 5.6, -14), KEEPER), s.person(s.off(at, 4.8, -16), KEEPER)].filter((p) => p !== null);
  if (van) van.hazards = true;
  s.hint('An ostrich. Head her off, and the farm will thank you');
  hooks.scanner(`Large bird on the road near ${hooks.areaAt(at.x, at.z)}. No, larger.`);
  let speed = 4, turn = 0, tired = 0, stride = 0, caught = false;
  const lane = { ...at };
  yield* s.until(() => {
    // Away from whoever is nearest, along the road as long as it lets her; a wall turns her.
    let ax = Math.sin(bird.yaw) * 0.7, az = Math.cos(bird.yaw) * 0.7, close = 99;
    const shy = (x: number, z: number, r: number): void => { const dx = bird.x - x, dz = bird.z - z, d = Math.hypot(dx, dz) || 1; if (d > r) return; close = Math.min(close, d); ax += (dx / d) * (1 - d / r) * 3; az += (dz / d) * (1 - d / r) * 3; };
    shy(s.deps.playerX, s.deps.playerZ, 11);
    for (const k of keepers) shy(k.x, k.z, 7);
    for (const a of s.deps.traffic.agents) if (!a.away && Math.abs(a.x - bird.x) < 9 && Math.abs(a.z - bird.z) < 9) shy(a.x, a.z, 8);
    const road = s.deps.graph.nearestLane(bird.x, bird.z, 26);
    if (road) { const c = s.deps.graph.lanePosition(road.edge, road.t, 0); const d = Math.hypot(c.x - bird.x, c.z - bird.z); if (d > 5) { ax += ((c.x - bird.x) / d) * 1.6; az += ((c.z - bird.z) / d) * 1.6; } }
    const want = Math.atan2(ax, az) + Math.sin(s.clock * 0.9) * 0.3;
    turn = Math.atan2(Math.sin(want - bird.yaw), Math.cos(want - bird.yaw));
    bird.yaw += Math.max(-2.6 * s.dt, Math.min(2.6 * s.dt, turn));
    const top = close < 9 ? 8.5 - tired * 5.5 : 3.6 - tired * 2;
    speed += (Math.max(0.4, top) - speed) * Math.min(1, s.dt * 1.8);
    const nx = bird.x + Math.sin(bird.yaw) * speed * s.dt, nz = bird.z + Math.cos(bird.yaw) * speed * s.dt;
    const clear = s.deps.collide?.(nx, nz);
    if (clear && Math.hypot(clear.x - nx, clear.z - nz) > 0.02) bird.yaw += 1.9 * s.dt * (turn > 0 ? 1 : -1) * 2;
    bird.x = clear?.x ?? nx;
    bird.z = clear?.z ?? nz;
    s.x = bird.x; s.z = bird.z;
    stride += speed * s.dt * 1.15;
    const g = s.groundAt(bird.x, bird.z);
    bird.y = g + Math.abs(Math.sin(stride * 2)) * 0.05 * Math.min(1, speed / 3);
    bird.pitch = Math.sin(stride * 2) * 0.03 + speed * 0.012;
    legs.forEach((l, i) => {
      const h = s.off(bird, i ? 0.16 : -0.16, 0.02);
      Object.assign(l, { x: h.x, z: h.z, y: bird.y + 1.17, yaw: bird.yaw, pitch: Math.sin(stride * 2 + i * Math.PI) * Math.min(0.85, 0.2 + speed * 0.09) });
    });
    if (close < 9) tired = Math.min(1, tired + s.dt / 24);
    keepers.forEach((k, i) => {
      // They run at her flanks until she tires, then one each side of her with the sack.
      const flank = tired > 0.55 ? s.off(bird, i ? 1.5 : -1.5, -0.6) : s.off(bird, i ? 3 : -3, -3.5);
      s.go(k, flank.x, flank.z, 3.6 + tired * 1.4, 0.5);
      if (s.every(2.4, i)) s.model(k)?.hail(0.7);
      if (tired > 0.55 && Math.hypot(k.x - bird.x, k.z - bird.z) < 2.6 && speed < 4.6) caught = true;
    });
    if (s.every(0.8)) s.panic(bird.x + Math.sin(bird.yaw) * 5, bird.z + Math.cos(bird.yaw) * 5, 5);
    if (s.near(bird, 2.6) && s.deps.playerInCar && s.world.pace > 7) { s.dust(bird.x, bird.z, 0.7, 14, 0x3a322d); bird.yaw += Math.PI * 0.8; tired = Math.min(1, tired + 0.25); s.say('Keeper', 'Careful! She’s worth more than your car!', 3); }
    return caught;
  }, 80);
  if (!caught) {
    hooks.gossip(['There’s an ostrich living round {area} now. Don’t feed it.'], lane.x, lane.z);
    // On down the road, out of sight.
    yield* s.until(() => s.world.hidden(bird.x, bird.z), 12);
    bird.gone = legs[0].gone = legs[1].gone = true;
    return;
  }
  if (s.near(bird, 34)) { hooks.pay(400, 'You helped catch the ostrich'); hooks.sting('pass'); for (const k of keepers) hooks.remember(k, 45); }
  hooks.gossip(['They caught an ostrich by {area} {when}. It took two men and a sack.'], bird.x, bird.z);
  for (const k of keepers) { s.face(k, bird); s.model(k)?.cheer(2.4); }
  // Led off quietly between the two of them.
  const to = van ?? s.off(at, 6, -30);
  yield* s.until(() => {
    const d = Math.hypot(to.x - bird.x, to.z - bird.z);
    if (d < 3.4) return true;
    bird.yaw = Math.atan2(to.x - bird.x, to.z - bird.z);
    bird.x += Math.sin(bird.yaw) * 1.5 * s.dt; bird.z += Math.cos(bird.yaw) * 1.5 * s.dt; bird.y = s.groundAt(bird.x, bird.z);
    stride += 1.5 * s.dt * 1.15;
    legs.forEach((l, i) => { const h = s.off(bird, i ? 0.16 : -0.16, 0.02); Object.assign(l, { x: h.x, z: h.z, y: bird.y + 1.17, yaw: bird.yaw, pitch: Math.sin(stride * 2 + i * Math.PI) * 0.3 }); });
    keepers.forEach((k, i) => { const w = s.off(bird, i ? 1.3 : -1.3, 0.2); s.go(k, w.x, w.z, 2, 0.2); });
    s.x = bird.x; s.z = bird.z;
    return false;
  }, 40);
  if (van) { bird.gone = legs[0].gone = legs[1].gone = true; hooks.sound('door', van.x, van.z); yield* s.until(() => keepers.map((k) => s.board(k, van)).every(Boolean), 9); }
}

function* ducks(s: Stage, at: Spot): Script {
  const { hooks } = s;
  s.intensity = 0.1;
  s.marked = false;
  const from = s.off(at, 6.6), n = 5 + Math.floor(s.rand() * 3);
  const line = Array.from({ length: n + 1 }, (_, i) => { const t = s.put('duck', from.x, from.z, 0, i ? 0xf3d44e : 0x8d7452); if (i) t.w = t.h = t.l = 0.46; return { t, on: -i * 0.55 - (i ? 0.25 : 0) }; });
  // The cars stop for them by themselves: somebody has got out of the first one to see to it.
  const way = 13.4;
  let scattered = false, waited = false;
  const speed = 0.62;
  const stood = new Set<TrafficAgent>();
  s.also(() => {
    for (const a of s.deps.traffic.agents) {
      if (a.away || a.parked || a.sceneLocked) continue;
      const on = s.along(at, a), across = Math.abs((a.x - at.x) * Math.cos(at.yaw) - (a.z - at.z) * Math.sin(at.yaw));
      if (across > 5 || Math.abs(on) > 20 || Math.sin(a.yaw) * -Math.sign(on) * Math.sin(at.yaw) + Math.cos(a.yaw) * -Math.sign(on) * Math.cos(at.yaw) < 0.6) continue;
      const left = Math.abs(on) - (a.sim.body?.reach ?? 2.4) - 2.4;
      a.speed = Math.min(a.speed, Math.max(0, left) * 0.9);
      if (a.speed < 0.4) stood.add(a);
    }
  });
  yield* s.until(() => {
    let there = 0;
    line.forEach((d, i) => {
      if (!scattered) d.on += speed * s.dt * (0.9 + 0.2 * Math.sin(s.clock * 1.7 + i));
      else d.on += s.dt * 3.4;
      const k = Math.max(0, Math.min(way, d.on));
      const p = s.off(at, 6.6 - k, Math.sin(k * 0.7) * 0.35 + (scattered ? Math.sin(i * 2.4) * 2 : 0));
      const hop = Math.abs(Math.sin(s.clock * 9 + i * 1.3));
      Object.assign(d.t, { x: p.x, z: p.z, y: s.groundAt(p.x, p.z) + hop * 0.02 + (scattered ? 0.15 * hop : 0), yaw: at.yaw + Math.PI / 2, roll: Math.sin(s.clock * 9 + i * 1.3) * 0.12 });
      if (d.on >= way) there++;
    });
    if (!scattered && line.some((d) => s.near(d.t, s.deps.playerInCar ? 2.4 : 0.9)) && s.world.pace > 2.4) { scattered = true; hooks.sound('gull', at.x, at.z, 0.8, 1.6); hooks.toast('You scattered the ducks'); }
    if (s.near(at, 16) && s.world.pace < 0.6) waited = true;
    return there >= line.length;
  }, 60);
  if (waited && !scattered) { hooks.pay(20, 'You let the ducks across'); for (const p of s.bystanders(4, at, 22)) { hooks.remember(p, 12); s.model(p)?.cheer(1.6); } }
  if (stood.size > 1) hooks.gossip([`${stood.size} cars stood waiting for a duck by {area}. Quite right too.`], at.x, at.z);
  yield* s.wait(1.5);
}

function* arrival(s: Stage, at: Spot, limo: TrafficAgent): Script {
  const { hooks } = s;
  s.intensity = 0.35;
  const door = s.off(at, 8.2, 7);
  const pack = [-2, -0.7, 0.8, 2.2].map((on) => s.person(s.off(at, 6.4, on * 1.1), CREW)).filter((p) => p !== null);
  s.onlookers(7, door, 4.6);
  s.hint('Somebody famous is about to get out of a car');
  const goal = limo.t + 26 / limo.edge.length;
  yield* s.until(() => { const left = (goal - limo.t) * limo.edge.length; s.drive(limo, Math.min(8, Math.max(0, left)), 4); pack.forEach((p) => s.face(p, limo)); return left < 0.6 || s.lost(limo); }, 16);
  if (s.lost(limo)) return;
  const star = s.out(limo, door, STAR), minder = s.out(limo, door, GROOM, 1.6);
  if (!star) return;
  let swung = false, signed = false;
  const flashes = (): void => {
    pack.forEach((p, i) => {
      if (p.mode !== 'walk') return;
      s.face(p, star);
      s.film(p);
      if (s.every(0.7, i * 0.31)) s.deps.flashes.flash(p.x + Math.sin(p.yaw) * 0.5, s.groundAt(p.x, p.z) + 1.5, p.z + Math.cos(p.yaw) * 0.5, 0xffffff, 2.6, 11, 0.09);
    });
  };
  // One of them gets too close. There's a job here for somebody quick.
  const pest = pack[0], outAt = s.clock;
  yield* s.until(() => {
    flashes();
    const left = s.go(star, door.x, door.z, s.clock % 4 < 2 ? 0.55 : 0.05, 0.6);
    if (minder) s.go(minder, star.x - Math.sin(star.yaw) * 1.1, star.z - Math.cos(star.yaw) * 1.1, 1.6, 0.5);
    if (pest && !swung && s.clock > outAt + 7) {
      if (s.go(pest, star.x, star.z, 2.4, 1.4) <= 1.4) { swung = true; s.say('Star', 'Get him away from me. Anyone?', 3); }
    }
    if (swung && pest && (pest.mode === 'down' || pest.mode === 'flee') && !signed) { signed = true; hooks.pay(300, 'She remembers a favour'); hooks.sting('pass'); hooks.remember(star, 60); }
    if (!swung && !signed && !s.deps.playerInCar && s.stopped(star, 2)) { signed = true; s.say('Star', 'For you? Of course. Who do I make it out to?', 4); hooks.pay(35, 'An autograph'); }
    return left <= 0.6 || s.quit(star, 9);
  }, 26);
  if (star.mode === 'walk') s.vanish(star);
  else { hooks.heat(0.8, 'Assaulted a celebrity'); hooks.gossip(['Someone went for a film star by {area} {when}. It’s all over the papers.'], at.x, at.z); s.panic(at.x, at.z, 20, true); yield* s.wait(6); return; }
  hooks.gossip(['I saw her by {area}! Shorter than you’d think.'], at.x, at.z);
  if (minder) yield* s.until(() => s.board(minder, limo), 8);
}

function* ballInRoad(s: Stage, at: Spot, who: SidewalkPed): Script {
  const { hooks } = s;
  s.intensity = 0.1;
  s.marked = false;
  const lift = 0.15, ball = s.put('ball', who.x, who.z, 0, 0xffffff, lift);
  // Kept up on the pavement until a car is coming: the player's.
  let touch = 0;
  const come = yield* s.until(() => {
    s.face(who, at);
    touch += s.dt * 5;
    ball.y = s.groundAt(ball.x, ball.z) + lift + Math.abs(Math.sin(touch)) * 0.75;
    const p = s.off({ ...who, yaw: who.yaw }, 0, 0.6);
    ball.x = p.x;
    ball.z = p.z;
    return s.quit(who) || (s.near(at, 14 + s.world.pace * 1.9) && s.world.ahead(at.x, at.z) > 0.4);
  }, 50);
  if (!come || s.quit(who)) return;
  s.throw(ball, Math.sin(who.yaw) * 6.2, 1.8, Math.cos(who.yaw) * 6.2, lift);
  hooks.sound('knock', ball.x, ball.z, 0.6, 1.8);
  yield* s.wait(0.5);
  const fast = s.world.pace;
  let slowest = fast;
  yield* s.until(() => { slowest = Math.min(slowest, s.world.pace); return s.go(who, ball.x, ball.z, 3.7, 0.6) <= 0.6 || s.quit(who); }, 9);
  if (s.quit(who)) { if (who.mode === 'down' && s.near(who, 14)) hooks.gossip(['Someone went after a ball by {area} {when}, and a car didn’t stop.'], at.x, at.z); return; }
  const home = s.off(at, 6.4);
  yield* s.until(() => { const p = s.off({ ...who, yaw: who.yaw }, 0.2, 0.3); ball.x = p.x; ball.z = p.z; ball.y = s.groundAt(p.x, p.z) + 1; return s.go(who, home.x, home.z, 3.4, 0.6) <= 0.6 || s.quit(who); }, 9);
  if (who.mode === 'walk' && s.near(at, 30) && fast > 5 && slowest < fast * 0.45) {
    s.face(who, { x: s.deps.playerX, z: s.deps.playerZ });
    s.model(who)?.hail(1.4);
    hooks.remember(who, 15);
    s.say('Stranger', 'Thanks! Sorry! Thanks!', 3);
  }
  yield* s.until(() => { const p = s.off({ ...who, yaw: who.yaw }, 0.2, 0.3); ball.x = p.x; ball.z = p.z; return s.quit(who); }, 3);
  ball.gone = true;
}

function* snapshot(s: Stage, pair: SidewalkPed[]): Script {
  const { hooks } = s;
  s.intensity = 0.1;
  s.marked = false;
  const [a, b] = pair;
  s.x = a.x;
  s.z = a.z;
  let posing = 0, waved = false;
  const done = yield* s.until(() => {
    const you = { x: s.deps.playerX, z: s.deps.playerZ };
    for (const p of pair) if (p.mode === 'walk') s.face(p, s.near(p, 30) ? you : { x: p === a ? b.x : a.x, z: p === a ? b.z : a.z });
    if (s.near(a, 16) && s.every(2.8)) s.model(a)?.hail(1.2);
    if (!waved && s.near(a, 12)) { waved = true; s.say('Tourist', 'Excuse me! Would you take our picture?', 4); }
    if (!s.deps.playerInCar && s.stopped(a, 4.2)) {
      if (posing === 0) for (const p of pair) s.model(p)?.cheer(2.4);
      posing += s.dt;
    }
    return posing > 2 || pair.some((p) => s.quit(p));
  }, 50);
  if (!done || pair.some((p) => s.quit(p))) return;
  s.deps.flashes.flash(s.deps.playerX, s.groundAt(a.x, a.z) + 1.5, s.deps.playerZ, 0xffffff, 2.6, 11, 0.12);
  hooks.sound('pickup', a.x, a.z, 0.7, 1.7);
  hooks.pay(15, 'You took their picture');
  for (const p of pair) hooks.remember(p, 20);
  s.say('Tourist', s.pick(['Your thumb’s in it. It’s perfect.', 'Oh, that’s going on the wall.', 'One day you’ll be asking us!']), 4);
  yield* s.wait(4);
}

export const GATHERINGS: readonly CurbsideEvent[] = [
  {
    id: 'ball', title: 'A ball in the road, and somebody after it', size: 'small', group: 'people', rules: { limit: 90, leave: 130 },
    when: (w) => (w.deps.playerInCar && between(w.deps.hour, 8, 21) && w.raining < 0.4 ? 0.9 : 0),
    run(s) {
      const at = s.spot({ min: 34, max: 75, length: 16 });
      const who = at && s.person(s.off(at, 6.4));
      return who ? ballInRoad(s, at, who) : null;
    },
  },
  {
    id: 'tourists', title: 'Tourists who want their picture taken', size: 'small', group: 'show', rules: { limit: 70, leave: 110 },
    when: (w) => (between(w.deps.hour, 9, 21) && w.raining < 0.3 ? (w.deps.playerInCar ? 0.15 : 1.3) : 0),
    run(s) {
      const at = s.spot({ min: 26, max: 55 });
      const a = at && s.person(s.off(at, 6.6, 0.45), tourist(0)), b = a && s.person(s.off(at, 6.6, -0.45), tourist(1));
      return a && b ? snapshot(s, [a, b]) : null;
    },
  },
  {
    id: 'film-shoot', title: 'Film shoot, stunt included', size: 'big', group: 'show', rules: { limit: 170, blocks: true },
    when: (w) => (between(w.deps.hour, 7, 23) && w.raining < 0.3 ? 0.9 : 0),
    run(s) {
      const at = s.spot({ min: 58, max: 110, length: 24, ok: (_x, _z, e) => e.length > 44 });
      const stunt = at && s.car(['muscle', 'sedan', 'sports', 'pickup'], { edge: at.edge, t: Math.max(0.03, at.t - 26 / at.edge.length) }, 2.6, 0xc92f2a);
      return at && stunt ? filmShoot(s, at, stunt) : null;
    },
  },
  {
    id: 'city-run', title: 'City run, road closed', size: 'big', group: 'show', rules: { limit: 130, blocks: true },
    when: (w) => (between(w.deps.hour, 7, 17) ? (w.weekday > 4 ? 1.8 : 0.3) : 0),
    run(s) {
      const at = s.spot({ min: 50, max: 105, length: 24 });
      return at ? marathon(s, at) : null;
    },
  },
  {
    id: 'carnival', title: 'Carnival parade', size: 'big', group: 'show', rules: { limit: 130, blocks: true },
    when: (w) => (between(w.deps.hour, 11, 22) && w.raining < 0.3 && !w.deps.mountain ? (w.weekday > 4 ? 1.6 : 0.4) : 0),
    run(s) {
      const at = s.spot({ min: 55, max: 110 });
      if (!at) return null;
      const spots = [0, -13, -26].map((on) => at.t + on / at.edge.length).filter((t) => t > 0.02);
      const trucks = spots.map((t) => s.car(['pickup'], { edge: at.edge, t }, 1.7)).filter((c) => c !== null);
      return trucks.length > 0 ? carnival(s, trucks) : null;
    },
  },
  {
    id: 'wedding', title: 'Wedding convoy', size: 'big', group: 'errand',
    when: (w) => (between(w.deps.hour, 10, 20) ? (w.weekday > 4 ? 1.7 : 0.4) : 0),
    run(s) {
      const at = s.spot({ min: 50, max: 105, length: 24 });
      if (!at) return null;
      const cars = [s.car(['limo', 'sedan', 'wagon'], at, 2.6, 0xf6f4ee), ...[1, 2].map((i) => (at.t - (i * 9) / at.edge.length > 0.02 ? s.car(['sedan', 'compact', 'taxi', 'pickup'], { edge: at.edge, t: at.t - (i * 9) / at.edge.length }) : null))].filter((c) => c !== null);
      return cars.length >= 2 ? wedding(s, cars) : null;
    },
  },
  {
    id: 'flash-mob', title: 'Busker and a street that dances', size: 'big', group: 'show', rules: { limit: 90, blocks: true },
    when: (w) => (between(w.deps.hour, 9, 23) && w.raining < 0.25 && !w.deps.mountain ? 0.9 : 0),
    run(s) {
      const at = s.spot({ min: 40, max: 80, length: 24 });
      return at ? flashMob(s, at) : null;
    },
  },
  {
    id: 'ostrich', title: 'Escaped ostrich', size: 'big', group: 'animals',
    when: (w) => (between(w.deps.hour, 7, 20) ? 0.8 : 0.1),
    run(s) {
      const at = s.spot({ min: 42, max: 85 });
      if (!at) return null;
      return ostrichLoose(s, at, s.car(['van', 'pickup'], { edge: at.edge, t: Math.max(0.04, at.t - 0.18) }, 4.6, 0x5c7a45));
    },
  },
  {
    id: 'ducks', title: 'Ducks crossing', size: 'small', group: 'animals', rules: { limit: 70 },
    when: (w) => (between(w.deps.hour, 6, 19) && (w.deps.snow ?? 0) < 0.2 ? 0.8 : 0),
    run(s) {
      const at = s.spot({ min: 34, max: 70, length: 22 });
      return at ? ducks(s, at) : null;
    },
  },
  {
    id: 'film-star', title: 'A star and the photographers', size: 'big', group: 'show', rules: { limit: 80 },
    when: (w) => (between(w.deps.hour, 16, 1) && !w.deps.mountain ? 0.8 : 0),
    run(s) {
      const at = s.spot({ min: 45, max: 90, length: 24 });
      const limo = at && s.car(['limo'], { edge: at.edge, t: Math.max(0.02, at.t - 24 / at.edge.length) }, 2.6);
      return at && limo ? arrival(s, at, limo) : null;
    },
  },
];
