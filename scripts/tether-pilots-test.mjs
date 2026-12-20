// Offline integration checks for persistent accounts and authoritative settlement.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { roomOptions } from '../examples/tethered/src/client/roomProtocol.ts';
import { Match } from '../examples/tethered/src/sim/match.ts';
import { Pilots } from './tether-pilots.mjs';

const directory = mkdtempSync(join(tmpdir(), 'tether-pilots-'));
const file = join(directory, 'pilots.db');
const options = roomOptions(0, 'yard', 42);
let pilots;
try {
  for (const cap of [0, -1, 1.5, Infinity, '100']) assert.throws(() => new Pilots(file, cap), /capacity/);
  pilots = new Pilots(file, 2);
  const a = pilots.create('client-name');
  const b = pilots.create();
  const ids = [a.profile.id, b.profile.id];
  assert.notEqual(ids[0], ids[1]);
  assert.notEqual(a.key, b.key);
  assert.notEqual(a.profile.callsign, b.profile.callsign);
  assert.notEqual(a.profile.callsign, 'client-name');
  for (const { key, profile } of [a, b]) {
    assert.match(key, /^[a-zA-Z0-9_-]{43}$/);
    assert.equal(Buffer.from(key, 'base64url').length, 32);
    assert.match(profile.callsign, /^[A-Za-z]+-[0-9]+$/);
    assert.deepEqual(profile, {
      id: profile.id,
      callsign: profile.callsign,
      xp: 0,
      wins: 0,
      games: 0,
      kills: 0,
      deaths: 0,
    });
    assert.deepEqual(pilots.login(key), profile);
  }
  assert.throws(() => pilots.create(), /capacity/);
  for (const bad of [null, 1, {}, [a.key], '', a.key + '\n', a.key.slice(1), '!'.repeat(43), '0'.repeat(43)])
    assert.equal(pilots.login(bad), null);

  const { world } = new Match(options);
  assert.throws(() => pilots.finish(ids, world), /completed/);
  const solo = new Match({ ...options, paired: false }).world;
  solo.endMatch(1);
  assert.throws(() => pilots.finish(ids, solo), /completed/);
  world.players[0].kills = 7;
  world.players[0].deaths = 1;
  world.players[1].kills = 2;
  world.players[1].deaths = 4;
  world.players[2].kills = 1000; // bot scores do not belong to the two seats
  world.endMatch(0);
  assert.throws(() => pilots.finish(ids, { ...world }), /completed/);
  for (const bad of [null, [1], [1, 1], [1, '2'], [1, 2.5], [1, -2], new Array(2), [1, 2, 3]])
    assert.throws(() => pilots.finish(bad, world), /distinct/);
  for (const [obj, field, value] of [
    [world, 'winner', 2],
    [world, 'over', 'true'],
    [world.players[0], 'bot', true],
    [world.players[1], 'team', 0],
    [world.players[0], 'kills', -2],
    [world.players[0], 'deaths', -1],
    [world.players[1], 'deaths', NaN],
    [world.players[1], 'kills', 2.5],
  ]) {
    const saved = obj[field];
    obj[field] = value;
    assert.throws(() => pilots.finish(ids, world), /quick-play/);
    obj[field] = saved;
  }

  // Deliberately fail after the first UPDATE. The original match must be retryable.
  assert.throws(() => pilots.finish([ids[0], 999], world), /Unknown pilot/);
  assert.deepEqual(pilots.login(a.key), a.profile);
  assert.deepEqual(pilots.login(b.key), b.profile);
  const won = [
    { ...a.profile, xp: 230, games: 1, wins: 1, kills: 7, deaths: 1 },
    { ...b.profile, xp: 80, games: 1, wins: 0, kills: 2, deaths: 4 },
  ];
  assert.deepEqual(pilots.finish(ids, world), won);
  assert.throws(() => pilots.finish(ids, world), /already credited/);

  pilots.close();
  pilots = null;
  const bytes = readFileSync(file);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    for (const { key, profile } of [a, b]) {
      assert(!bytes.includes(key));
      assert(!bytes.includes(Buffer.from(key, 'base64url')));
      const { digest } = db.prepare('SELECT digest FROM pilots WHERE id = ?').get(profile.id);
      assert.deepEqual(Buffer.from(digest), createHash('sha256').update(key).digest());
    }
  } finally {
    db.close();
  }

  pilots = new Pilots(file, 2);
  assert.throws(() => pilots.create(), /capacity/);
  assert.deepEqual(pilots.login(a.key), won[0]);
  assert.deepEqual(pilots.login(b.key), won[1]);
  const draw = new Match(options).world;
  draw.players[0].kills = -1;
  draw.players[0].deaths = 1;
  draw.players[1].kills = 43;
  draw.endMatch();
  const tied = [
    { ...won[1], xp: 180, games: 2, deaths: 5 },
    { ...won[0], xp: 730, games: 2, kills: 50 },
  ];
  assert.deepEqual(pilots.finish([ids[1], ids[0]], draw), tied);
  const rematch = new Match(options).world;
  rematch.endMatch(1);
  assert.deepEqual(pilots.finish(ids, rematch), [
    { ...tied[1], games: 3, xp: 790 },
    { ...tied[0], games: 3, xp: 340, wins: 1 },
  ]);
  console.log(
    'TETHER pilots passed · digest-only recovery, restart, capacity, authority, rollback, wins and draws',
  );
} finally {
  pilots?.close();
  rmSync(directory, { recursive: true, force: true });
}
