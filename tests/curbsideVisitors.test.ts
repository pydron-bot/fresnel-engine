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

  it('draw a thing of many pieces at once, each where it was', () => {
    const all = new Group(), look = new MeshStandardMaterial();
    for (const x of [0, 2, 5]) { const m = new Mesh(new BoxGeometry(), look); m.position.x = x; all.add(m); }
    const one = inOnePiece(all);
    one.geometry.computeBoundingBox();
    expect([one.geometry.boundingBox!.min.x, one.geometry.boundingBox!.max.x]).toEqual([-0.5, 5.5]);
    expect(one.material).toBe(look);
  });
});
