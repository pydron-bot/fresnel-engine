/** What goes over from one place to the next although the next was made before the last one ended; and the helicopter's draws. */
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { packHelicopter, HELI_ROTORS } from '../examples/curbside-city/heliModel';
import { createCurbsideSettingsStore } from '../examples/curbside-ui/curbsideSettings';
import { GangDirector } from '../examples/curbside-city/citizensAndGangs';
import { town } from './helpers/curbsideTown';

describe('a place made ready before the last one ended', () => {
  it('knows which events have just been seen', () => {
    const here = town('city', 1), there = town('lowkey', 2);
    here.events.director.held = true;
    expect(there.events.director.save().seen).toEqual({});
    for (let i = 0; i < 8 && !here.events.director.live.length; i++) { here.run(1); here.events.start('city-run'); }
    expect(Object.keys(here.events.director.save().seen)).toContain('city-run');
    here.events.remember();
    there.events.recall();
    expect(there.events.director.save().seen).toEqual(here.events.director.save().seen);
  });

  it('reads the settings again that the other has changed, and doesn\'t put its own back', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    const here = createCurbsideSettingsStore(storage), there = createCurbsideSettingsStore(storage);
    here.update({ haptics: !here.current.haptics, character: 'female' });
    const heard: boolean[] = [];
    there.subscribe((next) => heard.push(next.haptics));
    expect(there.reread()).toEqual(here.current);
    there.update({ leftHanded: true });
    expect(createCurbsideSettingsStore(storage).current).toEqual({ ...here.current, leftHanded: true });
    expect(heard[0]).toBe(here.current.haptics);
  });

  it('takes up what the gangs think', () => {
    const gangs = [{ id: 'a', name: 'A', shirt: '#123456', pants: '#123456', hangouts: [] }, { id: 'b', name: 'B', shirt: '#123456', pants: '#123456', hangouts: [] }] as never;
    const there = new GangDirector(new THREE.Scene(), gangs, { a: 5 }, () => 0);
    there.restoreRespect({ a: -30, b: 400 });
    expect(there.exportRespect()).toEqual({ a: -30, b: 100 });
  });
});

describe('the police helicopter', () => {
  const load = async () => (await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync('examples/public/assets/curbside/heli.glb')).buffer, '')).scene;
  const meshes = (o: THREE.Object3D) => { const all: THREE.Mesh[] = []; o.traverse((m) => { if ((m as THREE.Mesh).isMesh) all.push(m as THREE.Mesh); }); return all; };
  const triangles = (o: THREE.Object3D) => meshes(o).reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0);

  it('is three draws, as big as before, with rotors that turn and lamps that glow', async () => {
    const was = await load(), is = await load();
    expect(meshes(was)).toHaveLength(24);
    const lamps = packHelicopter(is);
    expect(meshes(is)).toHaveLength(3);
    expect(triangles(is)).toBe(triangles(was));
    const [a, b] = [was, is].map((o) => new THREE.Box3().setFromObject(o, true));
    for (const k of ['min', 'max'] as const) expect(a[k].distanceTo(b[k])).toBeLessThan(1e-4);
    // Each lamp's triangles know which it is; the rest doesn't glow. One material, so one pipeline.
    expect(new Set(meshes(is).map((m) => m.material)).size).toBe(1);
    const glow = is.children.find((m) => (m as THREE.Mesh).isMesh) as THREE.Mesh, g = glow.geometry.getAttribute('aGlow');
    const lit = new Map<number, number>();
    for (let i = 0; i < g.count; i++) { lit.set(g.getW(i), (lit.get(g.getW(i)) ?? 0) + 1); expect(g.getX(i) + g.getY(i) + g.getZ(i) > 0).toBe(g.getW(i) >= 0); }
    expect([...lit.keys()].sort((a, b) => a - b)).toEqual([-1, 0, 1, 2]);
    expect(lamps.x).toBeGreaterThan(1);
    // Turned as the game turns them, both sweep the same space.
    for (const [name, axis] of [[HELI_ROTORS[0], 'y'], [HELI_ROTORS[1], 'x']] as const) {
      const boxes = [was, is].map((o) => { const r = o.getObjectByName(name)!; r.rotation[axis] += 1; o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(r, true); });
      expect(boxes[0].isEmpty()).toBe(false);
      expect(boxes[0].min.distanceTo(boxes[1].min) + boxes[0].max.distanceTo(boxes[1].max)).toBeLessThan(1e-3);
    }
  });
});
