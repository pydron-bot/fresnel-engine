import { readFileSync } from 'node:fs';
import { ENGINE_VERSION } from '../src/version';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import {
  MemoryProjectBackend,
  projectRef,
  readProjectArchive,
  writeProjectArchive,
  type GameProject,
} from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { prepareGame } from '../examples/studio/publish/game';
import { Session } from '../examples/studio/mission/session';
import { snapshot } from '../examples/studio/team/review';
import { catalogs, updateLibrary } from '../examples/studio/team/library';
import { importWorld } from '../src/experimental/worldArchive';
import { loadTile, MemoryWorldStore, openWorld } from '../src/experimental/worldTiles';

// Created by 9a26bbe4 (main at rc.75) in a detached checkout, before the Studio merges.
// The save contains the project's original store rows, the three published player data
// records, and a checkpoint made halfway through a mission. Only binary rows use base64.
const read = (name: string) => readFileSync('tests/fixtures/studio-rc75/' + name);
const old = JSON.parse(gunzipSync(read('save.json.gz')).toString());
const file = (name: string) => new Blob([new Uint8Array(read(name))]);
const fresh = () => workspaceStore(new MemoryProjectBackend());
const project = async () => {
  const rows = new Map<string, unknown>();
  for (const [key, value, binary] of old.rows)
    rows.set(key, binary ? Uint8Array.from(Buffer.from(value, 'base64')).buffer : value);
  const result = await workspaceStore(new MemoryProjectBackend(rows)).open(old.id);
  expect(result.recovered).toEqual([]);
  return result.project;
};
async function verify(p: GameProject) {
  for (const id of [old.sceneId, old.worldId, old.missionId]) {
    const data = p.contents();
    data.manifest.entry = projectRef(data.manifest.documents[id].kind, id);
    const game = JSON.parse((await prepareGame(data)).json);
    expect(game).toEqual(old.games[id]);
    if (id === old.missionId) {
      const pawn = { x: 0, y: 0, z: 5, vy: 0, yaw: 0, pitch: 0 };
      const session = new Session(game.mission, pawn);
      expect(session.restore(old.checkpoint)).toBe(true);
      expect(session.checkpoint()).toBe(old.checkpoint);
      pawn.z = -8;
      session.tick(0.1);
      expect(session.mode).toBe('complete');
    }
  }
}
it('plays the rc.75 save and resumes the old mission, with edit history intact', async () => {
  const p = await project();
  await verify(p);
  const saved = await p.text(old.sceneId);
  await p.undo();
  expect(JSON.parse(await p.text(old.sceneId)).nodes[0].position[0]).toBe(5);
  await p.redo();
  expect(await p.text(old.sceneId)).toBe(saved);
});
it('keeps every rc.75 document, recording and ID on import and re-export', async () => {
  const p = await project();
  const original = await readProjectArchive(file('project.zip'));
  expect(original.manifest).toEqual(p.manifest);
  expect(original.manifest.engine.saved).toBe('9.0.0-rc.75');
  const copy = await fresh().add(original);
  await verify(copy);
  const back = await readProjectArchive((await writeProjectArchive(copy.contents())).blob);
  // A new save stamps the engine that wrote it. All other fields must match.
  expect(back.manifest).toEqual({ ...p.manifest, engine: { ...p.manifest.engine, saved: ENGINE_VERSION } });
  for (const id of Object.keys(p.manifest.documents)) expect(await back.text(id)).toBe(await p.text(id));
  for (const id of Object.keys(p.manifest.assets))
    expect(new Uint8Array(await back.asset(id))).toEqual(new Uint8Array(await p.asset(id)));
});
it('loads both tiles of a standalone rc.75 world exactly as published', async () => {
  const store = new MemoryWorldStore();
  await importWorld(file('pier.fworld'), store);
  const { doc } = (await openWorld(store))!;
  expect(doc.keys).toHaveLength(2);
  const tiles = await Promise.all(doc.keys.map((key) => loadTile(store, doc, key)));
  expect(tiles).toEqual(old.games[old.worldId].layout.tiles);
});
it('installs the original library and sees the same version and HUD on reimport', async () => {
  const p = await fresh().create('Receiver');
  const lib = await snapshot(await readProjectArchive(file('library.zip')));
  const change = updateLibrary(await snapshot(p.contents()), lib);
  expect(change.issues).toEqual([]);
  expect(change.questions).toEqual([]);
  expect(catalogs(change.result)).toMatchObject([{ source: old.id, version: '1.2.3' }]);
  expect(change.result.texts[old.hud]).toEqual(await (await project()).text(old.hud));
  expect(updateLibrary(change.result, lib).changes).toEqual([]);
});
