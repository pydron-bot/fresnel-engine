import { existsSync, readFileSync } from 'node:fs';
import { AnimationClip, AnimationMixer, BoxGeometry, Group, Mesh, MeshStandardMaterial, NumberKeyframeTrack, Object3D, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { describe, expect, it } from 'vitest';
import { playerLibrary } from '../examples/curbside-city/people/playerBody';
import { bodySkeleton } from '../examples/curbside-city/people/skeleton';
import { Figure, inOnePiece, Mover, runs } from '../examples/curbside-city/visitors';
import { HUMANOID_BONES } from '../src/assets/humanoid/rig';

/** The bones and moves of a model file, without its skin. */
function bones(path: string) {
  const file = readFileSync(path), length = file.readUInt32LE(12), g = JSON.parse(file.subarray(20, 20 + length).toString());
  const nodes: Object3D[] = g.nodes.map((n: { name: string; translation?: number[]; rotation?: number[] }) => {
    const o = new Object3D();
    o.name = n.name;
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation as [number, number, number, number]);
    return o;
  });
  g.nodes.forEach((n: { children?: number[] }, i: number) => n.children?.forEach((c) => nodes[i].add(nodes[c])));
  const numbers = (i: number) => {
    const a = g.accessors[i], at = 28 + length + g.bufferViews[a.bufferView].byteOffset + (a.byteOffset ?? 0), n = a.count * ({ SCALAR: 1, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type];
    return Array.from({ length: n }, (_, k) => file.readFloatLE(at + k * 4));
  };
  const clips = g.animations.map((a: { name: string; samplers: { input: number; output: number }[]; channels: { sampler: number; target: { node: number; path: string } }[] }) => new AnimationClip(a.name, -1, a.channels.map((c) => {
    const s = a.samplers[c.sampler], name = nodes[c.target.node].name;
    return c.target.path === 'rotation' ? new QuaternionKeyframeTrack(`${name}.quaternion`, numbers(s.input), numbers(s.output)) : new VectorKeyframeTrack(`${name}.position`, numbers(s.input), numbers(s.output));
  })));
  return { root: nodes[g.scenes[0].nodes[0]], clips: clips as AnimationClip[] };
}

/** Models on trial in Port Sterling (`?visit=1`): only there, and never in the installed game. */
describe('the visitors on trial in Port Sterling', () => {
  const game = readFileSync('examples/curbside-city/game.ts', 'utf8');

  it('come only when asked for, and not in the installed game', () => {
    const line = game.split('\n').find((l) => l.includes("? import('./visitors')"))!;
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
    asked.push('Face_Scared', 'Face_Angry');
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

  it('have a worker with our own bones, who can be the player', () => {
    const { root, clips } = bones('examples/public/assets/visitors/dock-worker.glb');
    expect(bodySkeleton(root).names).toEqual([...HUMANOID_BONES]); // no fingers, no grips, and the face left to itself
    for (const name of HUMANOID_BONES) expect(Math.abs(root.getObjectByName(name)!.quaternion.w)).toBeCloseTo(1, 5);
    expect(() => playerLibrary(root, clips)).not.toThrow();
    // his own legs carry him: the foot that stands is on the ground all through the walk
    const mixer = new AnimationMixer(root), ankle = root.getObjectByName('footL')!.getWorldPosition(new Vector3()).y, p = new Vector3();
    mixer.clipAction(clips.find((c) => c.name === 'Walk')!).play();
    for (let i = 0; i < 24; i++) {
      mixer.setTime(i / 24);
      root.updateMatrixWorld(true);
      const low = Math.min(...['footL', 'footR'].map((n) => p.setFromMatrixPosition(root.getObjectByName(n)!.matrixWorld).y));
      expect(low).toBeGreaterThan(ankle - 0.025); // lower where he stands on his heel
      expect(low).toBeLessThan(ankle + 0.05);
    }
  });

  it('give the player a body, and bones without one for what nobody sees', () => {
    const scene = new Group();
    scene.add(new Object3D(), new Mesh());
    const figure = new Figure(scene, []), count = (o: Object3D) => { let n = 0; o.traverse((x) => { if (x instanceof Mesh) n++; }); return n; };
    expect([count(figure.body()), count(figure.bones()), count(scene)]).toEqual([1, 0, 1]);
    expect(figure.body().parent).toBeNull(); // the game places it
  });

  it('show in the face how the player feels', () => {
    const scene = new Group(), mouth = new Object3D(), look = (name: string, x: number) => new AnimationClip(name, 1, [new NumberKeyframeTrack('mouth.position[x]', [0, 1], [x, x])]);
    mouth.name = 'mouth';
    scene.add(mouth);
    const figure = new Figure(scene, [look('Face_Idle', 0), look('Face_Angry', 1), look('Face_Scared', 2), look('Walk', 9)]), body = figure.body();
    const after = (seconds: number, health: number, aiming: boolean) => { for (let i = 0; i < seconds * 60; i++) figure.update(1 / 60, health, aiming); return body.getObjectByName('mouth')!.position.x; };
    expect(after(1, 1, false)).toBeCloseTo(0);
    expect(after(1, 1, true)).toBeCloseTo(1);
    expect(after(1, 0.8, true)).toBeCloseTo(2); // hit
    expect(after(2, 0.8, true)).toBeCloseTo(1); // and over it
    expect(after(3, 0.2, false)).toBeCloseTo(2); // badly hurt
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
