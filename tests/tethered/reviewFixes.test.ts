import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { ARTICULATED_BODY } from '../../src/physics/articulatedBody';
import { TetherDmsRagdollPool } from '../../examples/tethered/src/client/dmsRagdoll';
import { InputState } from '../../examples/tethered/src/client/input';
import { restoreAutosave } from '../../examples/tethered/src/editor/autosave';
import { blankMap, buildMap, docFromMap } from '../../examples/tethered/src/editor/doc';
import { makeMap, MAPS } from '../../examples/tethered/src/sim/map';
import { Match } from '../../examples/tethered/src/sim/match';
import type { Player } from '../../examples/tethered/src/sim/world';

describe('map designer', () => {
  it('keeps terrain, vehicles, shutters and relays of every built-in map', () => {
    for (const id of Object.keys(MAPS)) {
      const map = makeMap(id);
      const built = buildMap(docFromMap(map)).map;
      for (const k of ['terrain', 'vehicles', 'shutters', 'relays'] as const) expect(built[k], `${id}.${k}`).toEqual(map[k]);
    }
  });

  it('restores a map that is not playable yet, and backs up one it cannot read', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    const doc = docFromMap(blankMap('custom:wip', 'WIP'));
    doc.spawns = [];
    m.set('a', JSON.stringify({ doc, savedId: null, dirty: true }));
    const r = restoreAutosave('a', s)!;
    expect(r.doc.name).toBe('WIP');
    expect(r.dirty).toBe(true);
    expect(r.note).toMatch(/not playable yet/);
    m.set('a', '{"doc":');
    expect(restoreAutosave('a', s)).toBeNull();
    expect(m.get('a.unreadable')).toBe('{"doc":');
  });
});

describe('ragdolls', () => {
  it('rest on the floor they fell on and shrink where they lie', () => {
    const scene = new THREE.Scene();
    // A catwalk at y = 6 over ground at 0.
    const pool = new TetherDmsRagdollPool(scene, (_x, y) => (y >= 6 ? 6 : 0));
    pool.spawn({ pos: { x: 60, y: 6, z: 40 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, team: 0 } as Player);
    for (let t = 0; t < 6.3; t += 1 / 60) pool.update(1 / 60);
    const boxes = scene.getObjectByName('ragdoll_boxes') as THREE.InstancedMesh;
    expect(boxes.visible).toBe(true);
    const m = new THREE.Matrix4();
    const pelvis = new THREE.Vector3();
    const pos = new THREE.Vector3();
    boxes.getMatrixAt(0, m);
    pelvis.setFromMatrixPosition(m);
    expect(pelvis.y).toBeGreaterThan(5.9);
    for (const name of ['ragdoll_boxes', 'ragdoll_limbs', 'ragdoll_heads', 'ragdoll_glows']) {
      const inst = scene.getObjectByName(name) as THREE.InstancedMesh;
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, m);
        pos.setFromMatrixPosition(m);
        expect(pos.distanceTo(pelvis)).toBeLessThan(1);
      }
    }
    expect(Math.hypot(pelvis.x - 60, pelvis.z - 40)).toBeLessThan(6);
    pool.dispose();
  });
});

describe('after the match', () => {
  it('bots stop thinking and the sign-off lines still play', () => {
    const match = new Match({ difficulty: 'normal', seed: 3, humanTeam: -1 } as ConstructorParameters<typeof Match>[0]);
    for (let i = 0; i < 60; i++) match.step();
    match.world.settings.timeLimit = match.world.time;
    for (let i = 0; i < 600 && !match.world.over; i++) match.step();
    expect(match.world.over).toBe(true);
    const think = vi.spyOn(match.bots[0], 'think');
    let lines = 0;
    for (let i = 0; i < 600; i++) {
      match.step();
      lines += match.world.events.filter((e) => e.type === 'radio').length;
    }
    expect(think).not.toHaveBeenCalled();
    expect(lines).toBeGreaterThan(0);
  });
});

describe('input', () => {
  function rig() {
    const on: Record<string, ((e: unknown) => void)[]> = {};
    const target = { addEventListener: (t: string, f: (e: unknown) => void) => void (on[t] ??= []).push(f) };
    vi.stubGlobal('window', target);
    vi.stubGlobal('document', { ...target, pointerLockElement: target });
    const input = new InputState(target as unknown as HTMLElement);
    input.enabled = true;
    const fire = (type: string, e: object) => on[type]?.forEach((f) => f({ preventDefault() {}, ...e }));
    return { input, fire };
  }

  it('a click or key tap shorter than a tick still counts, once', () => {
    const { input, fire } = rig();
    fire('mousedown', { button: 0 });
    fire('mouseup', { button: 0 });
    fire('keydown', { code: 'KeyG' });
    fire('keyup', { code: 'KeyG' });
    expect(input.sample()).toMatchObject({ fire: true, throw: true });
    expect(input.sample()).toMatchObject({ fire: false, throw: false });
    vi.unstubAllGlobals();
  });

  it('the scoreboard closes when input is switched off with Tab held', () => {
    const { input, fire } = rig();
    fire('keydown', { code: 'Tab' });
    expect(input.board).toBe(true);
    input.enabled = false;
    fire('keyup', { code: 'Tab' });
    input.enabled = true;
    expect(input.board).toBe(false);
    vi.unstubAllGlobals();
  });
});
