/** Each branch of a shader's `If` is built once, and the code is what three makes without that. */
import * as THREE from 'three/webgpu';
import { Fn, If, positionWorld, vec3 } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import { pavingMaterials } from '../examples/curbside-city/island/islandPaving';
import { installSingleBranchBuilds } from '../src/webgpu/core/branchBuilds';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const proto = (THREE as unknown as { ContextNode: { prototype: { setup: unknown } } }).ContextNode.prototype;
const threes = proto.setup;
installSingleBranchBuilds();
const ours = proto.setup;

/** The code, buffers numbered by first use (three numbers them over all the page ever built). */
function code(material: THREE.Material, backend: 'wgsl' | 'glsl', setup: unknown): string {
  const g = new THREE.BoxGeometry();
  for (const name of ['aSurf', 'aMarks', 'aStops', 'aKind', 'aRoad']) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(24 * 4), 4));
  proto.setup = setup;
  try {
    const { vertex, fragment } = compileNodeMaterial(new THREE.Mesh(g, material), new THREE.Scene(), new THREE.PerspectiveCamera(), backend);
    const names = new Map<string, number>();
    return `${vertex}\n${fragment}`.replace(/(NodeBuffer_|buffer)(\d+)/g, (_, kind: string, id: string) => kind + (names.get(id) ?? names.set(id, names.size).get(id)!));
  } finally {
    proto.setup = ours;
  }
}

/** Six `If`s in each other, `else` and all; `ran` counts how often the innermost one's function ran. */
function nested(ran: { times: number }): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = Fn(() => {
    const c = vec3(0).toVar();
    const level = (d: number): void => {
      If(positionWorld.x.greaterThan(d), () => {
        if (d > 1) return level(d - 1);
        ran.times++;
        c.assign(vec3(1, 0, 0));
      }).ElseIf(positionWorld.y.greaterThan(d), () => { c.addAssign(vec3(0, d, 0)); }).Else(() => { c.mulAssign(0.5); });
    };
    level(6);
    return c;
  })();
  return m;
}

const paving = () => pavingMaterials({ city: true, country: false, zones: null, glyph: () => [0, 0, 0, 0, 0, 0, 0], hasMedian: true });

/** Lines that read a variable in one arm of an if when only the other arm wrote it. */
function readsOfTheOtherArm(source: string): string[] {
  type Path = [block: number, arm: number][];
  let path: Path = [];
  let writes = new Map<string, Path[]>();
  let blocks = 0;
  const bad: string[] = [];
  const otherArm = (a: Path, b: Path): boolean => {
    const i = a.findIndex(([block, arm], k) => b[k]?.[0] !== block || b[k][1] !== arm);
    return i >= 0 && a[i][0] === b[i]?.[0];
  };
  for (const line of source.split('\n').map((l) => l.trim())) {
    if (/^(fn|void|float|vec\d|int|uint|bool|mat\d)\s+\w+\s*\(/.test(line)) [path, writes] = [[], new Map()];
    if (/^}\s*else\b/.test(line)) {
      path = path.map((p, i) => (i === path.length - 1 ? [p[0], p[1] + 1] : p));
      continue;
    }
    if (line.startsWith('}')) path = path.slice(0, -1);
    const [, to, from] = /^(nodeVar\d+)(?:\.\w+)?\s*=\s*(.*)/.exec(line) ?? [null, null, line];
    for (const [v] of from!.matchAll(/nodeVar\d+/g)) {
      const w = writes.get(v);
      if (w?.every((p) => otherArm(p, path))) bad.push(line);
    }
    if (to) writes.set(to, [...(writes.get(to) ?? []), path]);
    if (line.endsWith('{')) path = [...path, [++blocks, 0]];
  }
  return bad;
}

describe('building each branch once', () => {
  it('runs a branch\'s function once however deep it is, for the same code', () => {
    for (const backend of ['wgsl', 'glsl'] as const) {
      const [before, after] = [{ times: 0 }, { times: 0 }];
      const was = code(nested(before), backend, threes);
      expect(code(nested(after), backend, ours)).toBe(was);
      expect(was).toContain('else');
      // r188 fixed the nested-If double-build bug upstream: even unpatched `threes` runs each branch once.
      expect(before.times).toBe(1);
      expect(after.times).toBe(1);
    }
  });

  it('makes Curbside\'s road and deck paving the same shaders', () => {
    for (const backend of ['wgsl', 'glsl'] as const) {
      for (const i of [1, 2]) {
        // (The first build of all settles the order the shared functions come in.)
        code(paving()[i], backend, threes);
        expect(code(paving()[i], backend, ours)).toBe(code(paving()[i], backend, threes));
      }
    }
  });

  it('gives each arm of an if its own copy of a value both use', () => {
    // Built twice, a value first used in one arm was written there alone, and the other arm read what was never set:
    // the pavements' tiles, slabs and bricks lost their coordinates.
    for (const backend of ['wgsl', 'glsl'] as const) {
      expect(readsOfTheOtherArm(code(paving()[0], backend, ours))).toEqual([]);
      // r188 fixed cross-arm variable reads upstream too.
      expect(readsOfTheOtherArm(code(paving()[0], backend, threes))).toEqual([]);
    }
  });
});
