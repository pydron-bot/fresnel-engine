/** What keeps a phone's busiest frame inside its budget: models merged to one draw, and people out of view left out. */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { onePart, onePartMaterial } from '../examples/curbside-city/onePart';
import { VIEW_CULLED, viewFrustum } from '../examples/curbside-city/viewCull';
import { CharacterBatch, ContactShadows, HeldWeapons } from '../src/assets/characterBatch';
import { FreeRanges } from '../src/world/freeRanges';
import { IndexBatch } from '../src/world/indexBatch';
import { buildKerbBatch, buildKerbGeometry, type KerbLine } from '../src/world/kerbs';
import { PropInstancer } from '../src/world/propInstancer';

const box = (color: number, roughness: number, x: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color, roughness }));
  m.position.x = x;
  return m;
};

describe('onePart', () => {
  it('keeps every part where it was with its own colour and roughness, in the model’s space', () => {
    const model = new THREE.Group();
    model.name = 'crate';
    model.position.set(50, 0, 0); // the shelf the models stand on in their file
    model.add(box(0xff0000, 0.3, 0), box(0x0000ff, 0.9, 2));
    const mesh = onePart(model, onePartMaterial('test', {}))!;
    expect(mesh.name).toBe('crate');
    const g = mesh.geometry;
    expect(g.getAttribute('position').count).toBe(72);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.x).toBeCloseTo(-0.5);
    expect(g.boundingBox!.max.x).toBeCloseTo(2.5);
    const at = (name: string, i: number) => Array.from({ length: g.getAttribute(name).itemSize }, (_, k) => g.getAttribute(name).getComponent(i, k));
    expect(at('color', 0)).toEqual([1, 0, 0]);
    expect(at('color', 71)).toEqual([0, 0, 1]);
    expect(at('partRoughness', 0)[0]).toBeCloseTo(0.3);
    expect(at('partRoughness', 71)[0]).toBeCloseTo(0.9);
  });

  it('leaves a model alone when a part has no texture coordinates', () => {
    const model = new THREE.Group();
    const part = box(0xffffff, 1, 0);
    part.geometry.deleteAttribute('uv');
    model.add(part);
    expect(onePart(model, new THREE.MeshStandardMaterial())).toBeNull();
  });

  it('has the same triangles as the game’s own weapons and crates', async () => {
    for (const file of ['weapons', 'pickups']) {
      const bytes = readFileSync(`examples/public/assets/curbside/${file}.glb`);
      const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
      for (const model of gltf.scene.children) {
        let triangles = 0;
        model.traverse((o) => {
          const g = (o as THREE.Mesh).geometry;
          if (!g) return;
          triangles += (g.index?.count ?? g.getAttribute('position').count) / 3;
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
        });
        expect(onePart(model, new THREE.MeshStandardMaterial())!.geometry.getAttribute('position').count / 3, `${file} ${model.name}`).toBe(triangles);
      }
    }
  });
});

describe('people out of view', () => {
  function crowd() {
    const rig = new THREE.Group();
    const hips = new THREE.Object3D();
    hips.name = 'hips';
    hips.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.8, 0.3), new THREE.MeshStandardMaterial({ name: 'shirt' })));
    rig.add(hips);
    const scene = new THREE.Scene();
    const batch = new CharacterBatch('', 'slim', 8, 64, true);
    batch.useModel(rig, [new THREE.AnimationClip('Walk', 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 1], [0, 0.9, 0, 0, 0.9, 0])])]);
    scene.add(batch.mesh);
    const [ahead, behind, edge] = [[0, -10], [0, 10], [7.5, -10]].map(([x, z]) => {
      const p = batch.create({});
      p.root.position.set(x, 0, z);
      scene.add(p.root);
      p.update(0.1, 0, false, Infinity, true);
      return p;
    });
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.y = 1.7;
    return { batch, ahead, behind, edge, camera };
  }

  it('are drawn, with their shadows, only when the camera sees them', () => {
    const { batch, ahead, behind, edge, camera } = crowd();
    const shadows = new ContactShadows(8);
    shadows.begin();
    batch.flush(shadows, undefined, camera.position, viewFrustum(camera));
    shadows.end();
    // The view ends 5.8 m to the side at 10 m; the one at 7.5 m is kept for what may reach in.
    expect(batch.shown).toEqual([ahead, edge]);
    expect(shadows.mesh.count).toBe(2);
    camera.rotation.y = Math.PI;
    batch.flush(undefined, undefined, camera.position, viewFrustum(camera));
    expect(batch.shown).toEqual([behind]);
    batch.flush();
    expect(batch.shown).toEqual([ahead, behind, edge]);
  });

  it('are still where they stand for a shot fired from behind the camera', () => {
    const { batch, behind, camera } = crowd();
    batch.flush(undefined, undefined, camera.position, viewFrustum(camera));
    expect(new THREE.Vector3().setFromMatrixPosition(behind.instanceMatrix).z).toBeCloseTo(10);
  });

  it('a body thrown into view by its ragdoll is drawn where it lies', () => {
    const { batch, behind, camera } = crowd();
    const thrown = behind.cloneRig()!;
    thrown.position.set(0, 0.5, -8);
    thrown.updateMatrixWorld(true);
    behind.followRig(thrown);
    batch.flush(undefined, undefined, camera.position, viewFrustum(camera));
    expect(batch.shown).toContain(behind);
  });
});

it('culls the held weapons and contact shadows by the names they carry', () => {
  for (const mesh of [new HeldWeapons().mesh, new ContactShadows(4).mesh]) expect(mesh.name).toMatch(VIEW_CULLED);
  for (const name of ['flourish:motes', 'sky', 'dogs', '']) expect(name).not.toMatch(VIEW_CULLED);
});

/** The vertices an index batch draws now. */
const drawnBy = (b: IndexBatch) => {
  const g = b.mesh.geometry;
  return b.mesh.visible ? Array.from(g.index!.array.slice(0, g.drawRange.count)) : [];
};

describe('IndexBatch', () => {
  const eye = new THREE.Vector3();
  const looking = (z: 1 | -1) => {
    const c = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    if (z > 0) c.rotation.y = Math.PI;
    return viewFrustum(c);
  };
  function batch() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(27), 3));
    const b = new IndexBatch(g, new THREE.MeshBasicMaterial(), 9, 30);
    // Three items: 10 m ahead, 50 m ahead (with a plain shape) and 10 m behind.
    b.setItems(3, new Float32Array([0, 0, -10, 1, 0, 0, -50, 1, 0, 0, 10, 1]), new Uint32Array([0, 3, 0, 0, 3, 6, 9, 3, 12, 3, 0, 0]),
      new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 3, 4, 8, 0, 4, 8]));
    return b;
  }

  it('lists what is in view, the distant by their plain shape, and everything when nothing culls', () => {
    const b = batch();
    b.view(looking(-1), eye);
    expect(drawnBy(b)).toEqual([0, 1, 2, 3, 4, 8]);
    expect(b.drawn).toBe(2);
    b.view(looking(1), eye);
    expect(drawnBy(b)).toEqual([0, 4, 8]);
    b.view(null, eye);
    expect(b.drawn).toBe(3);
  });

  it('uploads only when that changes, and hides with nothing in view', () => {
    const b = batch();
    b.view(looking(-1), eye);
    const { version } = b.mesh.geometry.index!;
    b.view(looking(-1), eye);
    expect(b.mesh.geometry.index!.version).toBe(version);
    b.view(looking(-1), new THREE.Vector3(0, 0, -40)); // the far one is near now
    expect(b.mesh.geometry.index!.version).toBe(version + 1);
    b.view(looking(-1), new THREE.Vector3(0, 0, 0));
    b.setItems(0, new Float32Array(0), new Uint32Array(0));
    b.view(looking(-1), eye);
    expect(b.mesh.visible).toBe(false);
  });
});

describe('kerbs in one draw', () => {
  const lines: KerbLine[] = [
    { side: 1, points: Array.from({ length: 13 }, (_, i) => ({ x: 6 * Math.cos((i / 12) * (Math.PI / 2)), z: 6 * Math.sin((i / 12) * (Math.PI / 2)) })) },
    { side: -1, points: [{ x: 10, z: 0 }, { x: 40, z: 0 }, { x: 41, z: 0, drop: 1 }, { x: 44, z: 0, drop: 1 }] },
  ];
  const area = (b: IndexBatch) => {
    // The ground the shape covers, m²: a far kerb must lie where the near one does.
    const p = b.mesh.geometry.getAttribute('position');
    const i = drawnBy(b);
    let sum = 0;
    for (let t = 0; t < i.length; t += 3) {
      const [a, c, d] = [i[t], i[t + 1], i[t + 2]];
      const up = (p.getZ(c) - p.getZ(a)) * (p.getX(d) - p.getX(a)) - (p.getX(c) - p.getX(a)) * (p.getZ(d) - p.getZ(a));
      expect(up).toBeGreaterThan(-1e-6); // facing up or the road, none turned over
      sum += up / 2;
    }
    return sum;
  };

  it('has every stone near, and a plain shape on the same line far off', () => {
    const b = buildKerbBatch(lines, {}, new THREE.MeshBasicMaterial());
    b.view(null, new THREE.Vector3(20, 2, 0));
    const near = drawnBy(b).length / 3;
    expect(near).toBe(buildKerbGeometry(lines).reduce((n, g) => n + g.index!.count / 3, 0));
    const nearArea = area(b);
    b.view(null, new THREE.Vector3(20, 2, 300));
    const far = drawnBy(b).length / 3;
    expect(far).toBeLessThan(near / 3);
    // All but the back slope (35 mm of 235).
    expect(area(b) / nearArea).toBeGreaterThan(0.8);
    expect(area(b) / nearArea).toBeLessThan(1);
  });
});

describe('street furniture in one draw', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  async function street() {
    const kinds: [string, number][] = [['hydrant', 0], ['bench', 1], ['tree_tall', 2]];
    const scene = new THREE.Group();
    for (const [name, x] of kinds) {
      const root = new THREE.Group();
      root.name = name;
      root.position.x = x * 5;
      root.add(box(0x808080, 1, 0.5));
      scene.add(root);
    }
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValue({ scene } as never);
    const props = new PropInstancer(new THREE.Scene(), [
      { kind: 'hydrant', x: 10, z: 0, heading: Math.PI / 2 },
      { kind: 'bench', x: 0, z: -20, heading: 0 },
      { kind: 'tree_tall', x: 5, z: 5, heading: 0 },
      { kind: 'bench', x: 500, z: 0, heading: 0 },
    ] as never, undefined, () => 0, { modelPaints: true });
    props.updateCulling(0, 0, 85);
    await props.upgradeFromGlb('props.glb');
    const batchOf = (kind: string) => props.glbGroup.children.find((o) => o.userData.propKind === kind) as THREE.InstancedMesh;
    const merged = () => props.glbGroup.getObjectByName('street-furniture') as THREE.Mesh;
    return { props, batchOf, merged };
  }
  const eye = new THREE.Vector3();

  it('stands every kind in range where its own batch did, the plants apart', async () => {
    const { props, batchOf, merged } = await street();
    const at = (kind: string) => {
      const m = batchOf(kind);
      const g = m.geometry.clone().applyMatrix4(m.instanceMatrix.count ? new THREE.Matrix4().fromArray(m.instanceMatrix.array, 0) : new THREE.Matrix4());
      return Array.from(g.getAttribute('position').array);
    };
    const own = [...at('hydrant'), ...at('bench')];
    props.setMerged(true);
    props.view(null, eye);
    const g = merged().geometry;
    expect(g.drawRange.count).toBe(72);
    const drawn = Array.from(g.getAttribute('position').array.slice(0, 72 * 3));
    drawn.forEach((v, i) => expect(v).toBeCloseTo(own[i], 4));
    expect([batchOf('hydrant').visible, batchOf('bench').visible, batchOf('tree_tall').visible]).toEqual([false, false, true]);
    props.setMerged(false);
    expect(merged().visible).toBe(false);
    expect([batchOf('hydrant').count, batchOf('bench').count]).toEqual([1, 1]);
  });

  it('takes away what a car knocks over and draws its flying copy from its own batch', async () => {
    const { props, batchOf, merged } = await street();
    props.setMerged(true);
    props.knock(0);
    props.view(null, eye);
    expect(merged().geometry.drawRange.count).toBe(36);
    props.beginDynamic();
    props.addMatrix('hydrant', new THREE.Matrix4().makeTranslation(1, 2, 3));
    props.endDynamic();
    expect([batchOf('hydrant').visible, batchOf('hydrant').count]).toEqual([true, 1]);
    props.restore(0);
    props.view(null, eye);
    expect(merged().geometry.drawRange.count).toBe(72);
  });

  it('sends only what comes within reach, and draws what a street stood up afresh would', async () => {
    const scene = new THREE.Group();
    const sizes: Record<string, number> = { hydrant: 1, bench: 2, mailbox: 3 };
    for (const [name, segments] of Object.entries(sizes)) {
      const root = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, segments, 1, 1), new THREE.MeshStandardMaterial({ color: 0x808080 }));
      root.name = name;
      root.add(m);
      scene.add(root);
    }
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(() => Promise.resolve({ scene: scene.clone() }) as never);
    const placed = Array.from({ length: 400 }, (_, i) => ({ kind: Object.keys(sizes)[(i * 7) % 3], x: ((i * 37) % 400) - 200, z: ((i * 91) % 160) - 80, heading: i }));
    const stand = async (x: number) => {
      const props = new PropInstancer(new THREE.Scene(), placed as never, undefined, () => 0, { modelPaints: true });
      props.updateCulling(x, 0, 60);
      await props.upgradeFromGlb('props.glb');
      props.setMerged(true, 60);
      return props;
    };
    const mesh = (p: PropInstancer) => p.glbGroup.getObjectByName('street-furniture') as THREE.Mesh;
    const NAMES = ['position', 'normal', 'uv', 'color'] as const;
    // What the graphics chip has: only what it was sent.
    const gpu = new Map<THREE.BufferAttribute, Float32Array | Uint32Array>();
    let sent = 0;
    const send = (a: THREE.BufferAttribute) => {
      const has = gpu.get(a), all = a.array as Float32Array;
      if (!has) return void gpu.set(a, all.slice());
      for (const { start, count } of a.updateRanges) {
        has.set(all.subarray(start, start + count), start);
        sent += count * a.array.BYTES_PER_ELEMENT;
      }
      a.clearUpdateRanges();
    };
    const drawn = (g: THREE.BufferGeometry, of: (a: THREE.BufferAttribute) => ArrayLike<number>) => {
      const index = of(g.index!);
      return Array.from({ length: g.drawRange.count }, (_, i) => NAMES.flatMap((n) => { const a = g.getAttribute(n) as THREE.BufferAttribute; return Array.from({ length: a.itemSize }, (_, k) => of(a)[index[i] * a.itemSize + k]); }).join());
    };
    const props = await stand(-150);
    const first = mesh(props), all = [...NAMES.map((n) => first.geometry.getAttribute(n) as THREE.BufferAttribute), first.geometry.index!];
    const full = all.slice(0, 4).reduce((n, a) => n + a.array.byteLength, 0);
    for (let step = 0, x = -150; step < 24; step++, x += step < 16 ? 17 : -40) {
      props.updateCulling(x, 0, 60);
      if (step === 5) props.knock(200);
      if (step === 9) props.restore(200);
      props.view(null, eye);
      // (Now and then nobody draws it: what has changed goes with the next frame that does.)
      if (step % 5 === 3) continue;
      sent = 0;
      all.forEach(send);
      if (step > 0 && step % 5 !== 4 && step < 16) expect(sent, `at ${x}`).toBeLessThan(full * 0.7);
      const fresh = await stand(x);
      if (step >= 5 && step < 9) fresh.knock(200);
      fresh.view(null, eye);
      expect(drawn(first.geometry, (a) => gpu.get(a)!)).toEqual(drawn(mesh(fresh).geometry, (a) => a.array));
      fresh.dispose();
    }
    expect(mesh(props)).toBe(first);
  });

  it('has room for a ring of furniture seen from its empty middle', async () => {
    const scene = new THREE.Group();
    const root = new THREE.Group();
    root.name = 'hydrant';
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    scene.add(root);
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValue({ scene } as never);
    const placed = Array.from({ length: 60 }, (_, i) => ({ kind: 'hydrant', x: 100 * Math.cos((i / 60) * 2 * Math.PI), z: 100 * Math.sin((i / 60) * 2 * Math.PI), heading: 0 }));
    const props = new PropInstancer(new THREE.Scene(), placed as never, undefined, () => 0, { modelPaints: true });
    props.updateCulling(0, 0, 105);
    await props.upgradeFromGlb('props.glb');
    props.setMerged(true, 105);
    // All of them stand within reach.
    expect((props as unknown as { merged: { count: number } }).merged.count).toBe(60);
  });
});

describe('FreeRanges', () => {
  it('gives out what is free, once, and grows together again', () => {
    const free = new FreeRanges(100), a = free.take(30), b = free.take(30), c = free.take(30);
    expect([a, b, c, free.take(20)]).toEqual([0, 30, 60, -1]);
    free.give(a, 30);
    free.give(c, 30);
    expect(free.take(50)).toBe(-1);
    free.give(b, 30);
    expect(free.take(100)).toBe(0);
  });
});
