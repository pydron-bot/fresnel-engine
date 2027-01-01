import { existsSync, readFileSync } from 'node:fs';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { inOnePiece } from '../examples/curbside-city/visitors';

/** Models on trial in Port Sterling (`?visit=1`): only there, and never in the installed game. */
describe('the visitors on trial in Port Sterling', () => {
  const game = readFileSync('examples/curbside-city/game.ts', 'utf8');

  it('come only when asked for, and not in the installed game', () => {
    const line = game.split('\n').find((l) => l.includes("import('./visitors')"))!;
    expect(line).toContain('place.life.visitors');
    expect(line).toContain('!CURBSIDE_STANDALONE');
    expect(line).toContain("urlParams.get('visit') === '1'");
    expect(game).not.toMatch(/^import .*visitors/m);
    expect(existsSync('examples/public/assets/curbside/visitors')).toBe(false); // that folder ships with the installed game
  });

  it('fit through a phone’s connection', () => {
    for (const name of ['dock-worker', 'harbor-dog', 'harbor-cannon']) expect(readFileSync(`examples/public/assets/visitors/${name}.glb`).length).toBeLessThan(3_000_000);
  });

  it('have every move they are asked for', () => {
    const asked = readFileSync('examples/curbside-city/visitors.ts', 'utf8').match(/worker\.(?:play|look)\([^)]*\)/g)!.join(' ').match(/'(\w+)'/g)!.map((m) => m.slice(1, -1));
    const file = readFileSync('examples/public/assets/visitors/dock-worker.glb'), model = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()), names = model.animations.map((a: { name: string }) => a.name);
    expect(asked).toContain('Face_Talk');
    for (const move of asked) expect(names).toContain(move);
    // a face that moves by bones: no second vertex layout, so no new shaders
    for (const mesh of model.meshes) for (const part of mesh.primitives) expect(part.targets).toBeUndefined();
  });

  it('draw a thing of many pieces at once, each where it was', () => {
    const all = new Group(), look = new MeshStandardMaterial();
    for (const x of [0, 2, 5]) { const m = new Mesh(new BoxGeometry(), look); m.position.x = x; all.add(m); }
    const one = inOnePiece(all);
    one.geometry.computeBoundingBox();
    expect([one.geometry.boundingBox!.min.x, one.geometry.boundingBox!.max.x]).toEqual([-0.5, 5.5]);
    expect(one.material).toBe(look);
  });
});
