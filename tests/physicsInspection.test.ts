import { expect, it } from 'vitest';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { CollisionWorld, type CircleContact } from '../src/physics/collision';
import { box } from '../src/experimental/scene';
import { SceneRuntime } from '../src/experimental/runtime';
import { inspectFrame } from '../tools/editor/inspector';
import type { PlaySession } from '../tools/editor/play';

it('records the point at each correction in a corner and clears the output on a miss', () => {
  const world = new CollisionWorld();
  world.addBox('left', -2, -2, 0, 2);
  world.addBox('back', -2, -2, 2, 0);
  const contacts: CircleContact[] = [];
  const result = world.resolveCircle(0.1, 0.2, 0.5, undefined, undefined, contacts);
  expect(result).toEqual(world.resolveCircle(0.1, 0.2, 0.5));
  expect(contacts).toEqual([
    { id: 'left', x: 0, z: 0.2, normalX: 1, normalZ: 0, penetration: 0.4, pass: 0 },
    { id: 'back', x: 0.5, z: 0, normalX: 0, normalZ: 1, penetration: 0.3, pass: 0 },
  ]);
  world.resolveCircle(1, 1, 0.5, undefined, undefined, contacts);
  expect(contacts).toEqual([]);
});

it('records circle and rotated box surface points with outward world normals', () => {
  const world = new CollisionWorld();
  world.addCircle('post', 0, 0, 1);
  world.addOrientedBox('beam', 5, 0, 4, 2, Math.PI / 4);
  const contacts: CircleContact[] = [];
  world.resolveCircle(0, 1.25, 0.5, undefined, undefined, contacts);
  expect(contacts[0]).toMatchObject({ id: 'post', x: 0, z: 1, normalZ: 1, penetration: 0.25 });
  const n = Math.SQRT1_2;
  world.resolveCircle(5 + n * 1.25, n * 1.25, 0.5, undefined, undefined, contacts);
  const contact = contacts[0];
  expect(contact.id).toBe('beam');
  expect(contact.normalX).toBeCloseTo(n);
  expect(contact.normalZ).toBeCloseTo(n);
  expect(contact.x).toBeCloseTo(5 + n);
  expect(contact.z).toBeCloseTo(n);
  expect(contact.penetration).toBeCloseTo(0.25);
});

it('keeps movement identical, filters detached contacts and releases overlays after every step', () => {
  const wall = box('wall');
  wall.collider = { size: [6, 4, 1], offset: [0, 1, 0] };
  const doc = { version: 1 as const, nodes: [wall] };
  const plain = new SceneRuntime(doc);
  const sim = new SceneRuntime(doc, { captureContacts: true });
  const camera = new PerspectiveCamera();
  const scene = new Scene();
  const play = { sim, scene, camera } as PlaySession;
  plain.keys.add('KeyW');
  sim.keys.add('KeyW');
  for (let i = 0; i < 100; i++) {
    plain.step();
    sim.step();
    expect(sim.player).toEqual(plain.player);
    camera.position.set(sim.player.x, 1.6, sim.player.z);
    const overlay = inspectFrame(play, 'all', new Set());
    expect(scene.children).toHaveLength(1);
    overlay.dispose();
    expect(scene.children).toHaveLength(0);
  }
  expect(plain.contactSnapshot()).toEqual([]);
  const hit = inspectFrame(play, 'hit', new Set());
  expect(hit.data.contacts[0]).toMatchObject({ id: 'wall', z: 0.5, normalZ: 1 });
  camera.rotation.y = Math.PI;
  const away = inspectFrame(play, 'hit', new Set());
  expect(away.data.contacts).toEqual([]);
  const selected = inspectFrame(play, 'selected', new Set(['wall']));
  expect(selected.data.contacts).toEqual(hit.data.contacts);
  const hidden = inspectFrame(play, 'selected', new Set());
  expect(hidden.data.contacts).toEqual([]);
  hit.data.contacts[0].id = 'changed';
  expect(sim.contactSnapshot()[0].id).toBe('wall');
  sim.keys.clear();
  sim.step();
  expect(sim.contactSnapshot()).toEqual([]);
  expect(selected.data.contacts[0].id).toBe('wall');
  for (const item of [hit, away, selected, hidden]) item.dispose();
  expect(scene.children).toHaveLength(0);
  sim.dispose();
  plain.dispose();
});
