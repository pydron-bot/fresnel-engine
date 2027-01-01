import { existsSync, readFileSync } from 'node:fs';
import { AnimationClip, BoxGeometry, Group, Mesh, MeshStandardMaterial, NumberKeyframeTrack } from 'three';
import { describe, expect, it } from 'vitest';
import { inOnePiece, Mover, runs } from '../examples/curbside-city/visitors';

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

  it('never jump from one pose into another, however often somebody comes and goes', () => {
    const model = new Group(), clip = (name: string, x: number) => new AnimationClip(name, 1, [new NumberKeyframeTrack('.position[x]', [0, 1], [x, x])]);
    const one = new Mover(model, [clip('A', 0), clip('B', 1)], { x: 0, z: 0 }, 0), dt = 1 / 60;
    one.play('A');
    for (let i = 0; i < 30; i++) one.update(dt, () => 0);
    let most = 0;
    for (let i = 0; i < 200; i++) {
      const was = model.position.x;
      one.play(i % 12 < 6 ? 'B' : 'A');
      one.update(dt, () => 0);
      most = Math.max(most, Math.abs(model.position.x - was));
    }
    expect(most).toBeLessThan(0.1); // a whole fade takes 21 pictures
    expect(most).toBeGreaterThan(0.01);
  });

  it('have a dog that keeps to its walk or its run', () => {
    let running = false, gap = 2, changes = 0;
    for (let i = 0; i < 1200; i++) { // somebody walks away at 2.3 m/s: too fast for its walk, too slow for its run
      const now = runs(gap, running);
      if (now !== running) changes++;
      running = now;
      gap += (2.3 - (running ? 3 : 1.5)) / 60;
    }
    expect(changes).toBeGreaterThan(0);
    expect(changes).toBeLessThan(12);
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
