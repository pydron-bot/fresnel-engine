// Server-owned quick-play accounts. Only the one-time registration response
// contains the recovery key. No pilot data comes from a client scoreboard.
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { World } from '../examples/tethered/src/sim/world.ts';

const names = [
  'Kestrel',
  'Vector',
  'Ion',
  'Beacon',
  'Orbit',
  'Comet',
  'Frost',
  'Rook',
  'Merlin',
  'Nova',
  'Drift',
  'Flare',
  'Spark',
  'Delta',
  'Boreal',
  'Echo',
];
const digest = (key) => createHash('sha256').update(key).digest();
const fields = 'id, callsign, xp, wins, games, kills, deaths';

function awards(world, slot) {
  const player = world.players[slot];
  if (player?.id !== slot || player.team !== slot || player.bot !== false)
    throw new Error('Invalid quick-play pilot slot');
  const { kills, deaths } = player;
  if (!Number.isSafeInteger(kills) || !Number.isSafeInteger(deaths) || deaths < 0 || kills < -deaths)
    throw new Error('Invalid quick-play score');

  // World subtracts self-deaths from kills. A negative match score must
  // never take away previous eliminations or the completion award.
  const earned = Math.max(0, kills);
  const win = world.winner === slot;
  const xp = 60 + Math.min(40, earned) * 10 + (win ? 100 : world.winner === -1 ? 40 : 0);
  return [xp, Number(win), earned, deaths];
}

export class Pilots {
  #db;
  #maxAccounts;
  #settled = new WeakSet();

  constructor(filename, maxAccounts = 10000) {
    if (!Number.isSafeInteger(maxAccounts) || maxAccounts < 1) throw new RangeError('Invalid pilot capacity');
    this.#maxAccounts = maxAccounts;
    this.#db = new DatabaseSync(filename);
    try {
      this.#db.exec(`
        CREATE TABLE IF NOT EXISTS pilots (
          id INTEGER PRIMARY KEY,
          digest BLOB NOT NULL UNIQUE,
          callsign TEXT NOT NULL UNIQUE,
          xp INTEGER NOT NULL DEFAULT 0,
          wins INTEGER NOT NULL DEFAULT 0,
          games INTEGER NOT NULL DEFAULT 0,
          kills INTEGER NOT NULL DEFAULT 0,
          deaths INTEGER NOT NULL DEFAULT 0
        ) STRICT`);
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  #transaction(work) {
    const db = this.#db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work(db);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  create() {
    return this.#transaction((db) => {
      // Hold the write lock across capacity check, seat assignment and insert.
      const { used, last } = db.prepare('SELECT COUNT(*) AS used, COALESCE(MAX(id), 0) AS last FROM pilots').get();
      if (used >= this.#maxAccounts) throw new Error('Pilot capacity reached');
      const id = last + 1;
      const callsign = names[last % names.length] + '-' + String(id).padStart(3, '0');
      const key = randomBytes(32).toString('base64url');
      const row = db
        .prepare(`INSERT INTO pilots (id, digest, callsign) VALUES (?, ?, ?) RETURNING ${fields}`)
        .get(id, digest(key), callsign);
      return { key, profile: { ...row } };
    });
  }

  login(key) {
    if (typeof key !== 'string' || key.length !== 43 || !/^[A-Za-z0-9_-]+$/.test(key)) return null;
    const row = this.#db.prepare(`SELECT ${fields} FROM pilots WHERE digest = ?`).get(digest(key));
    return row ? { ...row } : null;
  }

  finish(ids, world) {
    if (
      !Array.isArray(ids) ||
      ids.length !== 2 ||
      ids[0] === ids[1] ||
      ![ids[0], ids[1]].every((id) => Number.isSafeInteger(id) && id > 0)
    )
      throw new Error('Expected two distinct pilot IDs');
    if (
      !(world instanceof World) ||
      world.settings.paired !== true ||
      world.map.practice ||
      world.over !== true ||
      ![-1, 0, 1].includes(world.winner)
    )
      throw new Error('Expected a completed quick-play match');
    if (this.#settled.has(world)) throw new Error('Match already credited');
    const credits = [awards(world, 0), awards(world, 1)];
    const profiles = this.#transaction((db) => {
      const update = db.prepare(`
        UPDATE pilots SET games = games + 1, xp = xp + ?, wins = wins + ?, kills = kills + ?, deaths = deaths + ?
        WHERE id = ? RETURNING ${fields}`);
      return credits.map((values, slot) => {
        const row = update.get(...values, ids[slot]);
        if (!row) throw new Error('Unknown pilot');
        return { ...row };
      });
    });
    this.#settled.add(world);
    return profiles;
  }

  close() {
    this.#db.close();
  }
}
