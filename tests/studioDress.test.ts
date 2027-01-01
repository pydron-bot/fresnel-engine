import { expect, it } from 'vitest';
import { Bone, Group } from 'three';
import { attachOutfit, checkFit } from '../examples/studio/dress/attach';
import { checkOutfit, fresh, type Outfit } from '../examples/studio/dress/outfit';
import { guardAt, saved } from '../examples/studio/shell/document';

const ref = 'ref:model:a-0123456789abcdef';
const catalog = { instance: () => new Group() };
const hand = { ...fresh(ref), scale: 2, pose: 'hold' as const };

it('keeps offsets local to the grip, preserves the other hand and releases both', () => {
  const person = new Group(), left = new Bone(), right = new Bone();
  left.name = 'gripL';
  right.name = 'gripR';
  person.add(left, right);
  const rig = attachOutfit(person, { handR: hand, handL: { ...hand, offset: [.02, .04, .06], degrees: [90, 0, 0] } }, catalog);
  const model = left.children[0].children[0];
  expect(model.position.toArray()).toEqual([.02, .04, .06]);
  expect(model.rotation.x).toBeCloseTo(Math.PI / 2);
  expect(model.scale.toArray()).toEqual([2, 2, 2]);
  expect(right.children[0].children[0]).not.toBe(model);
  left.position.y = 2;
  rig.step(1 / 60);
  person.updateMatrixWorld();
  expect(model.matrixWorld.elements[13]).toBeCloseTo(2.04);
  rig.dispose();
  expect(left.children.length + right.children.length).toBe(0);
});

it('rolls back an attachment when the second grip is missing', () => {
  const person = new Group(), left = new Bone();
  left.name = 'gripL';
  person.add(left);
  expect(() => attachOutfit(person, { handL: hand, handR: hand }, catalog)).toThrow(/grip/);
  expect(left.children).toHaveLength(0);
});

it('checks the place, links, poses and finite fit values before mounting', () => {
  checkOutfit({ crown: fresh(ref), handR: { ...fresh(), pose: 'point' } });
  for (const data of [null, [], { x: hand }, { crown: hand }, { handL: fresh() },
    ...[{ model: 'x' }, { scale: 101 }, { offset: [1, 1] }, { degrees: [NaN, 0, 0] }, { pose: 'x' }]
      .map(part => ({ handR: { ...hand, ...part } }))])
    expect(() => checkOutfit(data as Outfit)).toThrow();
});

it('restores a saved patrol outfit only with its own model', () => {
  const nodes = guardAt([0, 0, 0]);
  const doc = { version: 1 as const, nodes };
  nodes[0].outfit = { belt: fresh(ref) };
  expect(() => saved(doc)).toThrow(/person/);
  nodes[0].figure = { model: ref, height: 1.7, walk: 1, stand: 0 };
  expect(saved(structuredClone(doc)).nodes[0].outfit).toEqual(nodes[0].outfit);
});

it('prevents a guard swap that would strand a fitted accessory', () => {
  expect(() => checkFit(ref, { crown: fresh(ref) }, catalog)).toThrow(/Take the accessories off/);
  const person = new Group(), grip = new Bone();
  grip.name = 'gripR';
  person.add(grip);
  checkFit('other', { handR: hand }, { instance: key => key === 'other' ? person : new Group() });
  expect(grip.children).toHaveLength(0);
});
