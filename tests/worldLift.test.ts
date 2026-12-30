import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { WorldLift, cullOn, isLifted, liftOf } from '../src/kits/urban/index';
import { GameCameraRig } from '../src/core/camera';
import { compileNodeMaterial } from './fixtures/nodeShaders';

/** A ramp up to the east, 1 in 4, with a pit in its middle that a bridge crosses. */
const COLS = 41, ROWS = 41, CELL = 4;
const heights = new Float32Array(COLS * ROWS), ground = new Float32Array(COLS * ROWS);
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  heights[r * COLS + c] = c * CELL * 0.25;
  ground[r * COLS + c] = c * CELL * 0.25 - (c > 18 && c < 22 ? 12 : 0);
}
const hill = () => new WorldLift({ minX: -80, minZ: -80, cell: CELL, cols: COLS, rows: ROWS, heights, ground });

describe('WorldLift', () => {
  it('reads the land between its samples, and beyond its edge as at the edge', () => {
    const l = hill();
    expect(l.height(-80, 0)).toBeCloseTo(0);
    expect(l.height(0, 13)).toBeCloseTo(20);
    expect(l.height(2, 13)).toBeCloseTo(20.5);
    expect(l.height(500, 0)).toBeCloseTo(40);
    expect(l.ground(0, 0)).toBeCloseTo(8);
    expect(l.slope(10, 0, 1, 0)).toBeCloseTo(0.25);
    expect(l.slope(10, 0, 0, 1)).toBeCloseTo(0);
    expect(l.slope(10, 0, -3, 0)).toBeCloseTo(-0.25);
  });

  it('draws the land under the focus at nothing', () => {
    const l = hill();
    l.focus(0, 0);
    expect(l.at(0, 0)).toBeCloseTo(0);
    expect(l.at(40, 0)).toBeCloseTo(10);
    expect(l.at(-40, 0)).toBeCloseTo(-10);
  });

  it('knows the lowest and highest land about a point, the bare ground with it', () => {
    const l = hill(), out = { low: 0, high: 0 };
    l.range(0, 0, 10, out);
    expect(out.low).toBeLessThanOrEqual(7);
    expect(out.high).toBeGreaterThanOrEqual(22.5);
    for (const [x, z, reach] of [[-60, 20, 6], [33, -41, 25], [70, 70, 80], [0, 0, 1]]) {
      l.range(x, z, reach, out);
      for (let a = 0; a < 6.28; a += 0.4) {
        const h = l.height(x + Math.cos(a) * reach, z + Math.sin(a) * reach);
        expect(h).toBeGreaterThanOrEqual(out.low - 1e-3);
        expect(h).toBeLessThanOrEqual(out.high + 1e-3);
      }
    }
  });

  it('sets a camera on the land once, however often a paused game asks', () => {
    const l = hill(), camera = new THREE.PerspectiveCamera();
    l.focus(0, 0);
    camera.position.set(-20, 3, 0);
    camera.lookAt(0, 1, 0);
    l.carry(camera, 9);
    const y = camera.position.y;
    expect(y).toBeCloseTo(3 - 5, 4);
    l.carry(camera, 9);
    l.carry(camera, 9);
    expect(camera.position.y).toBeCloseTo(y, 4);
    // Up the slope: it looks up by the slope's angle.
    const d = camera.getWorldDirection(new THREE.Vector3());
    expect(d.y).toBeGreaterThan(0.1);
  });

  it('keeps the camera below a bridge with whoever is down there, and on it with whoever is up there', () => {
    const l = hill(), camera = new THREE.PerspectiveCamera(), at = (x: number) => {
      camera.position.set(x, 3, 0);
      camera.lookAt(0, 1, 0);
      l.carry(camera, 9);
      return camera.position.y;
    };
    // In the pit under the bridge: the ground there is drawn at nothing, the bridge 12 m over it.
    l.focus(0, 0, true);
    expect(l.at(0, 0)).toBeCloseTo(12);
    expect(at(-2)).toBeCloseTo(3 - 0.5, 4);
  });

  it('keeps a camera that glides at its height over the road, uphill and downhill, at any frame rate', () => {
    const h = new Float32Array(303).map((_, i) => (i % 101) * 0.4);
    for (const hz of [60, 20]) for (const way of [1, -1]) {
      const l = new WorldLift({ minX: -200, minZ: -4, cell: 4, cols: 101, rows: 3, heights: h }), camera = new THREE.PerspectiveCamera(), rig = new GameCameraRig(camera, () => 0), yaw = (way * Math.PI) / 2;
      Object.assign(rig, { mode: 'chase', pitch: 0.24, yaw: yaw + Math.PI });
      for (let i = 0, x = -100 * way; i < hz * 6; i++) {
        x += (way * 15) / hz;
        l.release(camera);
        rig.update(1 / hz, { position: new THREE.Vector3(x, 0, 0), yaw, speed: 15 }, 0, 0, 0);
        l.focus(x, 0);
        l.carry(camera, 9);
      }
      expect(camera.position.y - l.at(camera.position.x, 0)).toBeCloseTo(1.35 + Math.sin(0.24) * rig.distance, 1);
    }
  });

  it('keeps the camera from dropping over the edge of a pier', () => {
    // 6 m over the sea, 8 m wide.
    const h = new Float32Array(441).map((_, i) => (Math.abs((i % 21) - 10) <= 1 ? 6 : 0));
    const l = new WorldLift({ minX: -40, minZ: -40, cell: 4, cols: 21, rows: 21, heights: h, ground: new Float32Array(441) }), camera = new THREE.PerspectiveCamera();
    l.focus(3, 0);
    camera.position.set(9, 3, 0);
    camera.lookAt(3, 1.5, 0);
    l.carry(camera, 9);
    expect(camera.position.y).toBeCloseTo(3 - 6 * 0.3, 4);
    // Walking along it, as ever.
    camera.position.set(3, 3, 8);
    l.carry(camera, 9);
    expect(camera.position.y).toBeCloseTo(3, 4);
  });

  it('keeps the camera out of a hillside', () => {
    const l = hill(), camera = new THREE.PerspectiveCamera();
    l.focus(-60, 0);
    camera.position.set(60, -20, 0);
    l.carry(camera, 9, 0.5);
    expect(camera.position.y).toBeGreaterThanOrEqual(l.at(60, 0) + 0.5 - 1e-6);
  });

  it('culls by where things are drawn, only while its scene is', () => {
    const l = hill(), scene = new THREE.Scene();
    l.install(scene, { _nodes: null } as unknown as THREE.WebGPURenderer);
    expect(liftOf(scene)).toBe(l);
    l.focus(-80, 0);
    // A level view that sees 3 m up at 160 m along: the hilltop there stands 40 m up.
    const camera = new THREE.PerspectiveCamera(10, 1, 0.1, 400);
    camera.position.set(-80, 1, 0);
    camera.lookAt(80, 1, 0);
    camera.updateMatrixWorld();
    const eye = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const flat = new THREE.Sphere(new THREE.Vector3(80, 1, 0), 0.5), sunk = new THREE.Sphere(new THREE.Vector3(80, -39, 0), 0.5);
    expect(eye.intersectsSphere(flat)).toBe(true);
    const stop = cullOn(l);
    expect(eye.intersectsSphere(flat)).toBe(false);
    expect(eye.intersectsSphere(sunk)).toBe(true);
    stop();
    expect(eye.intersectsSphere(flat)).toBe(true);
    l.dispose();
    expect(liftOf(scene)).toBeNull();
  });

  it('leaves the full-screen passes of a frame alone', () => {
    const l = hill(), scene = new THREE.Scene(), quad = new THREE.QuadMesh(new THREE.MeshBasicNodeMaterial());
    const eye = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(quad.camera.projectionMatrix, quad.camera.matrixWorldInverse));
    const middle = new THREE.Sphere(new THREE.Vector3(), 1), seen: [string, boolean][] = [];
    const renderer = {
      _nodes: null,
      _renderScene(what: THREE.Object3D) {
        seen.push([what === scene ? 'scene' : 'quad', eye.intersectsSphere(middle)]);
        if (what === scene) { this._renderScene(quad); seen.push(['scene', eye.intersectsSphere(middle)]); }
      },
    };
    l.install(scene, renderer as unknown as THREE.WebGPURenderer);
    // The land in the middle lies far below the one who looks.
    l.focus(80, 0);
    const stop = cullOn(l);
    renderer._renderScene(quad);
    renderer._renderScene(scene);
    stop();
    expect(seen).toEqual([['quad', true], ['scene', false], ['quad', true], ['scene', false]]);
    l.dispose();
  });

  it('writes the same shader for the land of another town, and gives it that town\'s grid', () => {
    const other = new WorldLift({ minX: -300, minZ: 12, cell: 6, cols: 3, rows: 2, heights: new Float32Array(6) });
    const plain = (code: string) => code.replace(/\b(NodeBuffer_|buffer)\d+/g, '$1');
    for (const backend of ['wgsl', 'glsl'] as const) {
      const codes = [hill(), other].map((l) => {
        const scene = new THREE.Scene(), renderer = { _nodes: null, _renderScene() {} };
        l.install(scene, renderer as unknown as THREE.WebGPURenderer);
        const ground = new THREE.MeshStandardNodeMaterial(), geometry = new THREE.PlaneGeometry(20, 20);
        geometry.setAttribute('aCell', new THREE.BufferAttribute(new Float32Array(4), 1));
        l.asGround(ground);
        const code = [new THREE.MeshStandardNodeMaterial(), ground].map((m) => {
          const mesh = new THREE.Mesh(geometry, m);
          scene.add(mesh);
          const { vertex, fragment } = compileNodeMaterial(mesh, scene, new THREE.PerspectiveCamera(), backend);
          return plain(vertex + fragment);
        });
        l.dispose();
        return code;
      });
      expect(codes[1], backend).toEqual(codes[0]);
    }
    const { uFrom, uGrid } = other as unknown as { uFrom: { value: THREE.Vector2 }; uGrid: { value: THREE.Vector3 } };
    expect([...uFrom.value.toArray(), ...uGrid.value.toArray()]).toEqual([-300, 12, 6, 3, 2]);
  });

  it('writes the shaders of the hills for a level scene too, which nobody else takes for one on hills', () => {
    const plain = (code: string) => code.replace(/\b(NodeBuffer_|buffer)\d+/g, '$1');
    const l = hill(), hills = new THREE.Scene(), level = new THREE.Scene(), bare = new THREE.Scene();
    l.install(hills, { _nodes: null, _renderScene() {} } as unknown as THREE.WebGPURenderer);
    WorldLift.level(level);
    expect([hills, level, bare].map((s) => [liftOf(s) !== null, isLifted(s)])).toEqual([[true, true], [false, true], [false, false]]);
    for (const backend of ['wgsl', 'glsl'] as const) {
      const [a, b, c] = [hills, level, bare].map((scene) => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardNodeMaterial());
        scene.add(mesh);
        const { vertex, fragment } = compileNodeMaterial(mesh, scene, new THREE.PerspectiveCamera(), backend);
        return plain(vertex + fragment);
      });
      expect(b, backend).toBe(a);
      expect(c, backend).not.toBe(a);
    }
    const { grid } = level.userData.levelLift as WorldLift;
    expect(Math.max(...grid.heights.map(Math.abs))).toBe(0);
    l.dispose();
  });

  it('raises a material that says where its things stand by the land there, not by the land under each corner', () => {
    const l = hill(), scene = new THREE.Scene(), renderer = { _nodes: null, _renderScene() {} };
    l.install(scene, renderer as unknown as THREE.WebGPURenderer);
    const g = new THREE.PlaneGeometry(20, 20), feet = new THREE.BufferAttribute(new Float32Array(8), 2);
    g.setAttribute('aFoot', feet);
    for (const backend of ['wgsl', 'glsl'] as const) {
      // The spot the height is read at: the foot, or the corner put through the model's matrix.
      const uses = (standing: boolean) => {
        const m = new THREE.MeshBasicNodeMaterial();
        if (standing) m.userData.standsAt = attribute('aFoot', 'vec2');
        const mesh = new THREE.Mesh(g, m);
        scene.add(mesh);
        const { vertex } = compileNodeMaterial(mesh, scene, new THREE.PerspectiveCamera(), backend);
        scene.remove(mesh);
        return vertex.split('\n').filter((line) => /textureLoad|texelFetch|textureSampleLevel|textureLod/.test(line)).length > 0 && /aFoot/.test(vertex);
      };
      expect(uses(true), backend).toBe(true);
      expect(uses(false), backend).toBe(false);
    }
    l.dispose();
  });

  it('cuts a long road until it lies on the land, in the same order, and opens no crack in it', () => {
    const N = 41, rolling = new Float32Array(N * N);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) rolling[r * N + c] = Math.sin(c * 0.4) * 4 + Math.cos(r * 0.7) * 2;
    const l = new WorldLift({ minX: -80, minZ: -80, cell: 4, cols: N, rows: N, heights: rolling });
    // Two lengths of road, one after the other: joined corner to corner, drawn as two groups.
    const road = new THREE.PlaneGeometry(120, 12, 2, 1);
    road.rotateX(-Math.PI / 2);
    road.addGroup(0, 6, 1);
    road.addGroup(6, 6, 0);
    const g = l.drape(road), { position, uv } = g.attributes, at = (i: number) => new THREE.Vector3().fromBufferAttribute(position as THREE.BufferAttribute, g.index!.getX(i));
    expect(g.groups.map((q) => q.materialIndex)).toEqual([1, 0]);
    expect(g.groups[0].count + g.groups[1].count).toBe(g.index!.count);
    const edges = new Map<string, number>();
    let area = 0;
    for (let t = 0; t < g.index!.count; t += 3) {
      const [a, b, c] = [at(t), at(t + 1), at(t + 2)], mid = a.clone().add(b).add(c).divideScalar(3);
      const across = b.clone().sub(a).cross(c.clone().sub(a)).y / 2;
      expect(across).toBeGreaterThan(0);
      area += across;
      expect(Math.abs((l.height(a.x, a.z) + l.height(b.x, b.z) + l.height(c.x, c.z)) / 3 - l.height(mid.x, mid.z))).toBeLessThan(0.2);
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const k = [u, v].map((p) => `${p.x.toFixed(4)},${p.z.toFixed(4)}`).sort().join(' ');
        edges.set(k, (edges.get(k) ?? 0) + 1);
      }
    }
    expect(area).toBeCloseTo(120 * 12, 3);
    // Every edge but the outline's has a triangle on both sides.
    for (const [k, n] of edges) {
      const [[ax, az], [bx, bz]] = k.split(' ').map((p) => p.split(',').map(Number)), rim = (ax === bx && Math.abs(ax) === 60) || (az === bz && Math.abs(az) === 6);
      expect(n, k).toBe(rim ? 1 : 2);
    }
    for (let i = 0; i < position.count; i++) expect(uv.getX(i)).toBeCloseTo((position.getX(i) + 60) / 120, 5);
    // On level ground there is nothing to cut.
    const level = new WorldLift({ minX: -80, minZ: -80, cell: 4, cols: N, rows: N, heights: new Float32Array(N * N) });
    expect(level.drape(road).index!.count).toBe(12);
  });

  it('refuses a grid that is short of heights', () => {
    expect(() => new WorldLift({ minX: 0, minZ: 0, cell: 1, cols: 3, rows: 3, heights: new Float32Array(8) })).toThrow();
  });

  it('builds and drapes identically via buildSteps and drapeSteps', () => {
    const N = 21, rolling = new Float32Array(N * N);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) rolling[r * N + c] = Math.sin(c * 0.5) * 3 + Math.cos(r * 0.6) * 2;
    const grid = { minX: -40, minZ: -40, cell: 4, cols: N, rows: N, heights: rolling };
    const syncLift = new WorldLift(grid);
    const gen = WorldLift.buildSteps(grid, 0);
    let yielded = 0;
    let res = gen.next();
    while (!res.done) { yielded++; res = gen.next(); }
    const asyncLift = res.value;
    expect(yielded).toBeGreaterThan(0);
    // The same object, with everything the constructor gives it.
    expect(asyncLift).toBeInstanceOf(WorldLift);
    expect(Object.keys(asyncLift)).toEqual(Object.keys(syncLift));
    for (const [k, v] of Object.entries(syncLift)) if (typeof v !== 'object') expect([k, (asyncLift as unknown as Record<string, unknown>)[k]]).toEqual([k, v]);
    for (let z = -30; z <= 30; z += 15) for (let x = -30; x <= 30; x += 15) {
      expect(asyncLift.height(x, z)).toBeCloseTo(syncLift.height(x, z), 5);
    }
    const road = new THREE.PlaneGeometry(60, 8, 2, 1);
    road.rotateX(-Math.PI / 2);
    const syncGeo = syncLift.drape(road);
    const dGen = asyncLift.drapeSteps(road, 0.03, 0);
    let dRes = dGen.next();
    while (!dRes.done) dRes = dGen.next();
    const asyncGeo = dRes.value;
    expect(Array.from(asyncGeo.index!.array)).toEqual(Array.from(syncGeo.index!.array));
    expect(Array.from(asyncGeo.attributes.position.array)).toEqual(Array.from(syncGeo.attributes.position.array));
  });
});
