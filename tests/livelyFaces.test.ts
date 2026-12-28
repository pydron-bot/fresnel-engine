/** Faces that move: the shapes, what a face does by itself, and who in a crowd has one (`src/assets/livelyFaces.ts`). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AnimCharacter, Animator, speechLike, SpeechMeter } from '../src/experimental/index';
import { FACE_AT, FACE_HEAD, FACE_PART, faceFitOf, faceGeometry, isHeadPart } from '../src/assets/humanoid/face';
import { HAIR_COUNT, hairIndex, hairTables } from '../src/assets/humanoid/hair';
import { buildHumanoid, buildHumanoidRig, CharacterBodies, dropHeadParts, FACE_MOODS, FACE_SHAPES, FaceMotion, faceSurface, HAIR_STYLES, someFace, LivelyFace, type FaceShape, HUMANOID_BODY, humanoidDims, humanoidHead, HUMANOID_BONES, type CharacterModel } from '../src/kits/characters/index';
import { GRAPH, makeLibrary } from '../examples/features/animation/visit';

const face = faceGeometry(), index = Array.from(face.geometry.index!.array), part = face.geometry.getAttribute('aPart'), at = face.geometry.getAttribute('aAt');
/** The face with some shapes, mm. */
function shaped(numbers: Partial<Record<FaceShape, number>>): Float32Array {
  const out = Float32Array.from(face.geometry.getAttribute('position').array);
  for (const [name, amount] of Object.entries(numbers)) {
    const s = FACE_SHAPES.indexOf(name as FaceShape);
    for (let i = 0; i < face.count; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] += face.shapes[(s * face.count + i) * 6 + c] * amount!;
  }
  return out.map((v) => v * 1000);
}
/** What is seen of it, from the front, at a spot. */
function seen(pos: Float32Array, x: number, y: number): { part: number; z: number } {
  let z = -Infinity, hit = -1;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3], ax = pos[a], ay = pos[a + 1], bx = pos[b], by = pos[b + 1], cx = pos[c], cy = pos[c + 1];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) continue;
    const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const at = pos[a + 2] * (1 - u - v) + pos[b + 2] * u + pos[c + 2] * v;
    if (at > z) { z = at; hit = part.getX(index[i]); }
  }
  return { part: hit, z };
}
/** Is an eyeball, a tooth or the inside of the mouth to be seen somewhere? */
function shows(pos: Float32Array, what: number, x: [number, number], y: [number, number]): number {
  let n = 0;
  for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) if (seen(pos, x[0] + ((x[1] - x[0]) * i) / 16 + 0.013, y[0] + ((y[1] - y[0]) * j) / 16 + 0.017).part === what) n++;
  return n;
}
const EYE = [[FACE_AT.eye.x - 17, FACE_AT.eye.x + 17], [FACE_AT.eye.y - 9, FACE_AT.eye.y + 11]] as [[number, number], [number, number]];
const LIPS = [[-26, 26], [FACE_AT.mouth.y - 16, FACE_AT.mouth.y + 12]] as [[number, number], [number, number]];

describe('the shapes of a face', () => {
  it('opens and shuts its eyes, and no lid sinks into the ball on the way', () => {
    expect(shows(shaped({}), FACE_PART.EYE, ...EYE)).toBeGreaterThan(50);
    expect(shows(shaped({ blinkL: 1 }), FACE_PART.EYE, ...EYE)).toBe(0);
    // Only that eye.
    expect(shows(shaped({ blinkR: 1 }), FACE_PART.EYE, ...EYE)).toBeGreaterThan(50);
    for (const blinkL of [0.25, 0.5, 0.75]) {
      const pos = shaped({ blinkL }), open = [];
      for (let y = EYE[1][0]; y < EYE[1][1]; y += 0.2) if (seen(pos, FACE_AT.eye.x + 0.3, y).part === FACE_PART.EYE) open.push(y);
      // One opening, not one more where the ball comes through the lid.
      expect(open.length, `${blinkL}`).toBeGreaterThan(2);
      expect(open[open.length - 1] - open[0], `${blinkL}`).toBeCloseTo((open.length - 1) * 0.2, 5);
    }
  });

  it('keeps teeth and mouth behind closed lips, and shows them when it opens', () => {
    for (const s of [{}, { smile: 1 }, { frown: 1 }, { round: 1 }, { lips: 1, slim: 1 }, { jaw: 1, nose: 1 }, { browDown: 1, squint: 1 }]) {
      expect(shows(shaped(s), FACE_PART.TEETH, ...LIPS), JSON.stringify(s)).toBe(0);
      expect(shows(shaped(s), FACE_PART.MOUTH, [-20, 20], [LIPS[1][0], FACE_AT.mouth.y - 3]), JSON.stringify(s)).toBe(0);
    }
    const open = shaped({ open: 1 });
    expect(shows(open, FACE_PART.TEETH, ...LIPS)).toBeGreaterThan(5);
    expect(shows(open, FACE_PART.MOUTH, ...LIPS)).toBeGreaterThan(20);
    // Nobody sees out at the back of the head.
    for (let y = -84; y < -50; y += 2) for (let x = -20; x <= 20; x += 4) expect(seen(open, x + 0.1, y + 0.1).z).toBeGreaterThan(30);
  });

  it('has no spikes, whatever it does', () => {
    for (const s of [undefined, ...FACE_SHAPES]) {
      const p = shaped(s ? { [s]: 1 } : {});
      let longest = 0;
      for (let i = 0; i < index.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const u = index[i + a] * 3, v = index[i + b] * 3;
        longest = Math.max(longest, Math.hypot(p[u] - p[v], p[u + 1] - p[v + 1], p[u + 2] - p[v + 2]));
      }
      expect(longest, s).toBeLessThan(50);
    }
  });

  it('is as big as the head it stands in for, so hair and caps fit', () => {
    const old = faceSurface({ c: new THREE.Vector3(), ...FACE_HEAD });
    old.computeBoundingBox();
    const skin = new THREE.Box3(), pos = face.geometry.getAttribute('position');
    for (let i = 0; i < face.count; i++) if (part.getX(i) === FACE_PART.SKIN) skin.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, i));
    for (const k of ['x', 'y', 'z'] as const) {
      expect(Math.abs(skin.min[k] - old.boundingBox!.min[k])).toBeLessThan(0.004);
      expect(Math.abs(skin.max[k] - old.boundingBox!.max[k])).toBeLessThan(0.006);
    }
    // Read off a body, the fit is the one its measures give.
    const dims = humanoidDims({ height: 1.06, depth: 0.9 }), h = humanoidHead(dims), own = faceSurface({ c: h.c, ax: h.ax, ay: h.ay, az: h.az });
    own.computeBoundingBox();
    const fit = faceFitOf(own.boundingBox!, new THREE.Matrix4()), known = new THREE.Matrix4().makeScale(h.ax / FACE_HEAD.ax, h.ay / FACE_HEAD.ay, h.az / FACE_HEAD.az).setPosition(h.c);
    fit.elements.forEach((v, i) => expect(v).toBeCloseTo(known.elements[i], 5));
  });

  it('is painted by where a spot is on the still face', () => {
    for (let i = 0; i < face.count; i += 7) if (part.getX(i) === FACE_PART.SKIN) expect(Math.abs(at.getX(i))).toBeLessThan(90);
  });
});

describe('what a face does by itself', () => {
  const numbers = (): LivelyFace => new LivelyFace({ skin: 0xc08a66, hair: 0x222222 });
  const STEP = 1 / 60;

  it('is the same from the same seed, and not the same as its neighbour', () => {
    const run = (seed: number): number[] => {
      const m = new FaceMotion(seed), f = numbers(), out: number[] = [];
      m.mood = 'afraid';
      for (let i = 0; i < 600; i++) {
        m.loudness = speechLike(i * STEP, 3);
        m.update(STEP, f);
        if (i % 50 === 0) out.push(...f.shapes, f.lookX, f.lookY);
      }
      return out;
    };
    expect(run(5)).toEqual(run(5));
    expect(run(5)).not.toEqual(run(6));
  });

  it('blinks every few seconds', () => {
    const m = new FaceMotion(2), f = numbers(), lid = FACE_SHAPES.indexOf('blinkL');
    let blinks = 0, was = false, shut = 0;
    for (let i = 0; i < 180 * 60; i++) {
      m.update(STEP, f);
      const now = f.shapes[lid] > 0.8;
      if (now && !was) blinks++;
      if (now) shut++;
      was = now;
    }
    expect(blinks / 3).toBeGreaterThan(9);
    expect(blinks / 3).toBeLessThan(28);
    expect(shut / (180 * 60)).toBeLessThan(0.05);
  });

  it('looks with its eyes first, and the eyes come back as the head arrives', () => {
    const dims = humanoidDims({}), library = makeLibrary(dims), animator = new Animator(library, GRAPH), character = new AnimCharacter(animator, { body: HUMANOID_BODY });
    const rig = buildHumanoidRig(dims), holder = new THREE.Group(), bones = library.skeleton.names.map((n) => rig.bones[n as 'root']);
    holder.add(rig.root);
    holder.updateMatrixWorld(true);
    const rest = rig.bones.head.matrixWorld.clone().invert(), f = new LivelyFace({ skin: 0, hair: 0 }, dims), m = new FaceMotion(1), ahead = new THREE.Vector3();
    const step = (): number => {
      character.look(m.forHead);
      character.update(STEP);
      character.write(holder, bones);
      holder.updateMatrixWorld(true);
      f.place(rig.bones.head.matrixWorld, rest);
      m.update(STEP, f, f.matrix);
      ahead.setFromMatrixColumn(f.matrix, 2);
      return Math.atan2(ahead.x, ahead.z);
    };
    for (let i = 0; i < 60; i++) step();
    const from = step();
    m.look(new THREE.Vector3(2, 1.65, 2.6));
    let head = 0;
    for (let i = 0; i < 6; i++) head = step();
    // A tenth of a second: the eyes are nearly there, the head has not begun.
    expect(f.lookX).toBeGreaterThan(0.45);
    expect(Math.abs(head - from)).toBeLessThan(0.04);
    for (let i = 0; i < 90; i++) head = step();
    expect(head - from).toBeGreaterThan(0.5);
    expect(Math.abs(f.lookX)).toBeLessThan(0.12);
  });

  it('takes a new vector every frame for the same thing, however quick that is', () => {
    const eyes = (told: (i: number) => { x: number; y: number; z: number }): { way: number; head: number } => {
      const m = new FaceMotion(1), f = numbers(), head = new THREE.Matrix4();
      let way = 0, turned = 0, x = 0;
      for (let i = 0; i < 600; i++) {
        m.look(told(i));
        m.update(STEP, f, head);
        if (i > 60) way += Math.abs(f.lookX - x);
        x = f.lookX;
        if (i > 60 && m.forHead) turned++;
      }
      return { way, head: turned };
    };
    const once = { x: 0.5, y: 0, z: 2 }, one = eyes(() => once);
    expect(eyes(() => ({ ...once }))).toEqual(one);
    expect(one.head).toBe(539);
    // A car that goes by, more than a metre a frame.
    const m = new FaceMotion(1), f = numbers(), head = new THREE.Matrix4();
    let late = 0;
    for (let i = 0; i < 60; i++) {
      m.look({ x: i * 1.2 - 36, y: 0, z: 8 });
      m.update(STEP, f, head);
      if (i > 12) late = Math.max(late, Math.abs(m.forHead!.x - (i * 1.2 - 36)));
    }
    expect(late).toBeLessThan(1.2 * 10);
  });

  it('lets the head go when nobody sees the face, and is new after a reset', () => {
    const m = new FaceMotion(1), f = numbers(), spot = { x: 1, y: 0, z: 1 };
    m.look(spot);
    m.wait(0.2);
    expect(m.forHead).toBe(spot);
    m.look(null);
    m.wait(0.05);
    expect(m.forHead).toBe(spot);
    m.wait(0.1);
    expect(m.forHead).toBe(null);
    m.look(spot);
    m.mood = 'afraid';
    m.loudness = m.strength = 0.9;
    for (let i = 0; i < 60; i++) m.update(STEP, f, new THREE.Matrix4());
    m.reset();
    expect([m.mood, m.strength, m.loudness, m.forHead]).toEqual(['calm', 1, 0, null]);
    m.update(STEP, f);
    expect(f.shapes[FACE_SHAPES.indexOf('open')]).toBe(0);
    expect(f.shapes[FACE_SHAPES.indexOf('browSad')]).toBe(0);
  });

  it('opens its mouth with the loudness and shuts it after', () => {
    const m = new FaceMotion(3), f = numbers(), open = FACE_SHAPES.indexOf('open'), run = (loud: number, s: number): number => {
      m.loudness = loud;
      for (let t = 0; t < s; t += STEP) m.update(STEP, f);
      return f.shapes[open];
    };
    expect(run(0, 1)).toBeLessThan(0.01);
    const quiet = run(0.25, 0.2), loud = run(1, 0.2);
    expect(quiet).toBeGreaterThan(0.1);
    expect(loud).toBeGreaterThan(quiet + 0.25);
    expect(run(0, 0.45)).toBeLessThan(0.03);
    for (let t = 0; t < 60; t += 0.01) {
      expect(speechLike(t, 4)).toBeGreaterThanOrEqual(0);
      expect(speechLike(t, 4)).toBeLessThanOrEqual(1);
    }
  });

  it('has five moods that are told apart, and stays within its shapes', () => {
    const looks = FACE_MOODS.map((mood) => {
      const m = new FaceMotion(4), f = numbers();
      let least = Infinity, most = -Infinity;
      m.mood = mood;
      for (let i = 0; i < 1200; i++) {
        m.loudness = speechLike(i * STEP, 1);
        m.update(STEP, f);
        for (const v of f.shapes) { least = Math.min(least, v); most = Math.max(most, v); }
      }
      expect(least, mood).toBeGreaterThanOrEqual(-0.001);
      expect(most, mood).toBeLessThanOrEqual(1.201);
      m.loudness = 0;
      for (let i = 0; i < 60; i++) m.update(STEP, f);
      return Array.from(f.shapes);
    });
    for (let a = 0; a < 5; a++) for (let b = 0; b < a; b++) expect(Math.hypot(...looks[a].map((v, i) => (i < 2 ? 0 : v - looks[b][i]))), `${FACE_MOODS[a]} and ${FACE_MOODS[b]}`).toBeGreaterThan(0.5);
  });
});

it('hears nothing while the sound stands still, and is put away once or twice', () => {
  const context = { state: 'running', createAnalyser: () => ({ fftSize: 0, getFloatTimeDomainData: (to: Float32Array) => { to.fill(0.3); } }) };
  let tied = 0;
  const voice = { context, connect: () => { tied++; }, disconnect: () => { if (--tied < 0) throw new Error('InvalidAccessError'); } }, meter = new SpeechMeter(voice as unknown as AudioNode);
  expect(meter.read()).toBe(1);
  for (const state of ['suspended', 'interrupted', 'closed']) {
    context.state = state;
    expect(meter.read(), state).toBe(0);
  }
  meter.dispose();
  expect(() => meter.dispose()).not.toThrow();
});

const KINDS = ['player', 'ped_slim', 'ped_coat'];
const files = new Map<string, ArrayBuffer>();
async function crowd(faces: boolean): Promise<{ bodies: CharacterBodies; scene: THREE.Scene; people: CharacterModel[]; drawn: () => number }> {
  const scene = new THREE.Scene(), people: CharacterModel[] = [];
  let drawn = 0, state = 9;
  const rng = (): number => { drawn++; return ((state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff); };
  const bodies = new CharacterBodies(scene as never, '', { bodies: KINDS, lod: { distance: 14, split: true, near: 10 }, rng, ...(faces ? { faces: {} } : {}) });
  for (const kind of KINDS) {
    if (!files.has(kind)) {
      const b = readFileSync(resolve(__dirname, `../examples/public/assets/curbside/${kind}.glb`));
      files.set(kind, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
    }
    const g = await new GLTFLoader().parseAsync(files.get(kind)!.slice(0), '');
    bodies.batches[kind].useModel(g.scene, g.animations);
  }
  for (let i = 0; i < 40; i++) {
    const m = bodies.create(KINDS[i % 3], { look: { hair: i % 5, hat: 0, back: 0, pattern: 0, face: i % 2 } });
    m.root.position.set((i % 8) - 3.5, 0, -2 - Math.floor(i / 8) * 4);
    scene.add(m.root);
    people.push(m);
  }
  return { bodies, scene, people, drawn: () => drawn };
}
const rowsOf = (b: CharacterBodies, kind: string): Float32Array => (b.batches[kind] as unknown as { data: Float32Array }).data;

describe('lively faces in a crowd', () => {
  const eye = new THREE.Vector3(0, 1.6, 2);

  it('gives them to the four nearest in one draw, and leaves everybody else as they were', async () => {
    const plain = await crowd(false), lively = await crowd(true);
    const meshes = (s: THREE.Scene): number => { let n = 0; s.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) n++; }); return n; };
    for (let i = 0; i < 30; i++) for (const c of [plain, lively]) {
      for (const m of c.people) m.update(1 / 30, 0);
      c.bodies.flushAll(undefined, undefined, eye, undefined, 1 / 30);
    }
    expect(meshes(lively.scene)).toBe(meshes(plain.scene) + 1);
    expect(lively.bodies.faces!.mesh.count).toBe(4);
    const nearest = [...lively.people].sort((a, b) => a.root.position.distanceTo(eye) - b.root.position.distanceTo(eye)).slice(0, 4);
    const who = (list: CharacterModel[]): number[] => list.map((m) => lively.people.indexOf(m)).sort((a, b) => a - b);
    expect(who(lively.people.filter((m) => m.lively))).toEqual(who(nearest));
    // Faces take nothing from the game's chances, and nobody else's row is any different.
    expect(lively.drawn()).toBe(plain.drawn());
    // (Theirs: the still head put away, 64, and the still hair, as pick 7 that no part answers to.)
    const different: number[] = [];
    for (const kind of KINDS) {
      const a = rowsOf(plain.bodies, kind), b = rowsOf(lively.bodies, kind);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) different.push(b[i] - a[i]);
    }
    expect(different.filter((d) => d === 64)).toHaveLength(4);
    expect(different.filter((d) => d !== 64)).toHaveLength(4);
    expect(Math.max(...different.filter((d) => d !== 64))).toBeLessThanOrEqual(7);
  });

  it('takes the still head away under a lively face only, and leaves its glasses on', async () => {
    const { bodies } = await crowd(true), tags = bodies.batches.player.mesh.geometry.getAttribute('aVariant'), slots = bodies.batches.player.mesh.geometry.getAttribute('aSlot');
    // As the shader has it: a part shows when the bit of what is worn is set.
    const shown = (worn: number): { skin: number; all: number } => {
      let skin = 0, all = 0;
      for (let i = 0; i < tags.count; i++) {
        const v = tags.getX(i), hidden = v >= 0 && v >> 8 === 3 && !((v & 255) >> worn & 1);
        if (!hidden) { all++; if (slots.getX(i) === 0) skin++; }
      }
      return { skin, all };
    };
    const [bare, glasses, faceBare, faceGlasses] = [0, 1, 4, 5].map(shown);
    expect(glasses.all).toBeGreaterThan(bare.all);
    expect(faceGlasses.all - faceBare.all).toBe(glasses.all - bare.all);
    expect(bare.skin - faceBare.skin).toBeGreaterThan(200);
    expect(faceBare.skin).toBeGreaterThan(100);
  });

  it('puts the face where the head is, and gives it up when its owner goes', async () => {
    const { bodies, people } = await crowd(true);
    for (const m of people) m.update(1 / 30, 0);
    bodies.flushAll(undefined, undefined, eye, undefined, 1 / 30);
    const first = people.find((m) => m.lively)!, head = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3();
    expect(first.boneMatrix('head', head)).toBe(true);
    const nearest = Math.min(...bodies.faces!.faces.map((f) => a.setFromMatrixPosition(f.matrix).distanceTo(b.setFromMatrixPosition(head))));
    expect(nearest).toBeLessThan(0.16);
    first.root.visible = false;
    bodies.flushAll(undefined, undefined, eye, undefined, 1 / 30);
    expect(first.lively).toBe(false);
    expect(people.filter((m) => m.lively).length).toBe(4);
    // Nobody near: no draw at all.
    bodies.flushAll(undefined, undefined, new THREE.Vector3(0, 1.6, 60), undefined, 1 / 30);
    expect(people.some((m) => m.lively)).toBe(false);
    expect(bodies.faces!.mesh.visible).toBe(false);
    bodies.dispose();
  });

  it('keeps everybody in the row they have while the order of the nearest changes', async () => {
    const { bodies, people } = await crowd(true), faces = bodies.faces!, spot = new THREE.Vector3(), at = new THREE.Matrix4();
    const table = (faces as unknown as { data: Float32Array }).data, wide = table.length / 5;
    const flush = (x: number): { x: number; fresh: number }[] => {
      bodies.flushAll(undefined, undefined, spot.set(x, 1.6, 1), undefined, 1 / 30);
      return Array.from({ length: faces.mesh.count }, (_, i) => { faces.mesh.getMatrixAt(i, at); return { x: at.elements[12], fresh: table[(i + 1) * wide - 4] }; });
    };
    for (const m of people) m.update(1 / 30, 0);
    people.slice(4).forEach((m) => { m.root.visible = false; });
    const first = flush(-3), order = (): number[] => people.slice(0, 4).map((m) => m.lodDistance);
    expect(first.map((r) => r.fresh)).toEqual([1, 1, 1, 1]);
    expect(order()[0]).toBeLessThan(order()[3]);
    // From the other end the last is the nearest: nobody has moved.
    const second = flush(3);
    expect(order()[0]).toBeGreaterThan(order()[3]);
    expect(second).toEqual(first.map((r) => ({ x: r.x, fresh: 0 })));
    // One goes and another comes: their row is new, the others stay as they are.
    people[1].root.visible = false;
    people[6].root.visible = true;
    const third = flush(3);
    expect(third.filter((r) => r.fresh).length).toBe(1);
    expect(third.filter((r) => second.some((s) => s.x === r.x && !r.fresh)).length).toBe(3);
    // The rows close up behind somebody who goes.
    people[6].root.visible = false;
    flush(3);
    expect(faces.mesh.count).toBe(3);
  });

  it('forgets mood, speech and what it looked at when a person is used again, and keeps their looks as the outfit does', async () => {
    const { bodies, people } = await crowd(true), m = people[0];
    m.face.mood = 'angry';
    m.face.loudness = 1;
    m.face.look(eye);
    m.faceLook = { stubble: 1 };
    m.update(0.5, 0);
    expect(m.face.forHead).toBe(eye);
    bodies.flushAll(undefined, undefined, eye, undefined, 1 / 30);
    m.reset();
    expect([m.lively, m.face.mood, m.face.loudness, m.face.forHead, m.faceLook.stubble]).toEqual([false, 'calm', 0, null, 1]);
  });

  it('keeps the lids where the look has them at rest, and still shuts them', () => {
    const at = (lids: number): number[] => { const m = new FaceMotion(4), f = new LivelyFace({ skin: 0, hair: 0, lids }), lid = FACE_SHAPES.indexOf('blinkL'), out: number[] = []; for (let i = 0; i < 1200; i++) { m.update(1 / 60, f); out.push(f.shapes[lid]); } return out; };
    const open = at(0), hung = at(0.2);
    expect(Math.min(...open)).toBeLessThan(0.01);
    expect(Math.min(...hung)).toBeGreaterThan(0.19);
    expect(Math.max(...hung)).toBeGreaterThan(0.95);
    expect(Math.max(...hung)).toBeLessThanOrEqual(1);
  });

  it('makes no new things while it runs', async () => {
    const { bodies, people } = await crowd(true), f = bodies.faces!, before = [f.mesh.geometry, f.mesh.material, f.mesh.instanceMatrix];
    for (let i = 0; i < 40; i++) {
      for (const m of people) m.update(1 / 30, 0);
      bodies.flushAll(undefined, undefined, new THREE.Vector3(Math.sin(i) * 4, 1.6, 2 - i * 0.4), undefined, 1 / 30);
    }
    expect([f.mesh.geometry, f.mesh.material, f.mesh.instanceMatrix].every((x, i) => x === before[i])).toBe(true);
    expect(f.faces.length).toBe(4);
  });
});

it('a body can put its still head away', () => {
  const asset = buildHumanoid('Somebody', { palette: {} }), rig = buildHumanoidRig(asset.dims);
  for (const p of asset.parts) if (p.lod === 0) { const m = new THREE.Mesh(p.geometry); m.name = p.name; rig.bones[p.bone].add(m); }
  const parts = (): number => { let n = 0; rig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; }); return n; }, before = parts();
  // Head, mouth, and on each side ear, white, eye, lid and brow.
  expect(dropHeadParts(rig.root)).toBe(12);
  expect(parts()).toBe(before - 12);
  expect(HUMANOID_BONES).toContain('head');
});

describe('hair', () => {
  const index = hairIndex(), tables = hairTables(index), cuts = HAIR_STYLES.slice(1);
  const at = (t: Float32Array, i: number): THREE.Vector3 => new THREE.Vector3(t[i * 12], t[i * 12 + 1], t[i * 12 + 2]).multiplyScalar(1000);

  it('has eight cuts of the same corners, all of them numbers, and no two alike', () => {
    expect(cuts).toHaveLength(8);
    expect(Math.max(...index)).toBeLessThan(HAIR_COUNT);
    expect(index.length / 3).toBeLessThan(5600);
    tables.forEach((t, i) => {
      expect(t.length).toBe(HAIR_COUNT * 12);
      expect(t.every(Number.isFinite)).toBe(true);
      for (let j = 0; j < i; j++) expect(t.some((v, k) => Math.abs(v - tables[j][k]) > 0.005)).toBe(true);
    });
    expect(hairTables(index)[3]).toEqual(tables[3]);
  });

  it('leaves the eyes, the nose and the mouth free', () => {
    tables.forEach((t, c) => {
      for (let i = 0; i < HAIR_COUNT; i++) {
        const p = at(t, i);
        // Under the brows and before the face; the long side of `shaved` may hang beside the eye.
        if (p.z > 80 && p.y < 24 && p.y > -110) expect(Math.abs(p.x), `${cuts[c]} ${p.toArray().map(Math.round)}`).toBeGreaterThan(44);
      }
    });
  });

  it('looks outward: the faces of a lock are not inside out', () => {
    // A closed tube with its faces outward holds a volume above zero.
    const a = new THREE.Vector3(), b = new THREE.Vector3(), first = 40 * 13 + 1;
    tables.forEach((t, c) => {
      if (cuts[c] === 'buzz') return;
      let volume = 0;
      for (let i = 0; i < index.length; i += 3) if (index[i] >= first) volume += a.copy(at(t, index[i])).dot(b.copy(at(t, index[i + 1])).cross(at(t, index[i + 2])));
      expect(volume, cuts[c]).toBeGreaterThan(0);
    });
  });

  it('is taken off a body that is given a cut, with the still head', () => {
    const asset = buildHumanoid('Somebody', { palette: {}, hair: 'default' }), root = new THREE.Group();
    for (const p of asset.parts) if (p.lod === 0) { const m = new THREE.Mesh(p.geometry); m.name = p.name; root.add(m); }
    const bald = root.clone(), all = root.children.length;
    expect(all - (dropHeadParts(root), root.children.length)).toBe(asset.parts.filter((p) => p.lod === 0 && isHeadPart(p.name)).length);
    dropHeadParts(bald, true);
    expect(bald.children.some((m) => /hair$/.test(m.name))).toBe(false);
    expect(root.children.some((m) => /hair$/.test(m.name))).toBe(true);
  });

  it('is the cut the outfit asks for, pressed under a hat, and gone from the still head only while the face is there', () => {
    const face = new LivelyFace({ skin: 0, hair: 0, hairStyle: 'locs' });
    expect(face.hair[0]).toBe(HAIR_STYLES.indexOf('locs'));
    face.setHair('long', 1);
    expect(Array.from(face.hair.slice(0, 2))).toEqual([HAIR_STYLES.indexOf('long'), 1]);
    face.setHair('none');
    expect(face.hair.every((v) => v === 0)).toBe(true);
  });
});

describe('who a face belongs to', () => {
  it('is the same person for the same number, and seldom like the next', () => {
    expect(someFace(4)).toEqual(someFace(4));
    const wide = Array.from({ length: 40 }, (_, i) => { const f = someFace(i); return (f.full ?? 0) - (f.slim ?? 0); });
    expect(wide.filter((w) => w > 0.3).length).toBeGreaterThan(6);
    expect(wide.filter((w) => w < -0.3).length).toBeGreaterThan(6);
    for (let i = 0; i < 40; i++) for (const v of [someFace(i).full, someFace(i).slim, someFace(i).old, someFace(i).long]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });

  it('has no smile turned down at rest', () => {
    const calm = new FaceMotion(3), out = new LivelyFace({ skin: 0, hair: 0 });
    for (let i = 0; i < 60; i++) calm.update(1 / 60, out);
    const p = shaped(Object.fromEntries(FACE_SHAPES.map((s, i) => [s, out.shapes[i]])));
    let corner = -Infinity, middle = 0;
    for (let i = 0; i < face.count; i++) if (Math.round(part.getX(i)) === FACE_PART.MOUTH && Math.abs(at.getY(i) - FACE_AT.mouth.y) < 0.1) {
      if (Math.abs(at.getX(i)) > 23) corner = Math.max(corner, p[i * 3 + 1]);
      if (Math.abs(at.getX(i)) < 1) middle = p[i * 3 + 1];
    }
    expect(corner).toBeGreaterThan(middle + 1.5);
  });

  it('in pain shuts the eyes hard for a moment, again and again, with the teeth together', () => {
    const hurt = new FaceMotion(3), out = new LivelyFace({ skin: 0, hair: 0 }), lids: number[] = [];
    hurt.mood = 'hurt';
    for (let i = 0; i < 1200; i++) { hurt.update(1 / 60, out); if (i > 60) { lids.push(out.shapes[0]); expect(out.shapes[FACE_SHAPES.indexOf('open')]).toBeLessThan(0.01); } }
    const shut = lids.filter((l) => l > 0.97).length / lids.length;
    expect(shut).toBeGreaterThan(0.12);
    expect(shut).toBeLessThan(0.45);
  });

  it('is there far off too, as 22 triangles on the surface of the small head, for a crowd with faces only', async () => {
    const plain = await crowd(false), lively = await crowd(true), tris = (b: CharacterBodies): number => b.batches.player.farMesh.geometry.index!.count / 3;
    expect(tris(lively.bodies) - tris(plain.bodies)).toBe(22);
  });
});
