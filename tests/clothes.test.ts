/** Clothes on a measured body: what lies on it covers it, what hangs stays on, whole and outside of the legs. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnimationMixer, MeshBasicMaterial, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ClothSim } from '../src/experimental/cloth';
import { BodyModel, HungClothes, MeasuredPerson, MeasuredSkin, bodyMarks, measureBody, measuredDims, type BodyBuild, type Garment, type HungPiece } from '../src/experimental/people';
import { buildHumanoidClips } from '../src/assets/humanoid/clips';
import { buildHumanoidRig } from '../src/assets/humanoid/rig';
import { ARTICULATED_BODY as B } from '../src/physics/articulatedBody';

const model = new BodyModel(new Uint8Array(readFileSync(join(__dirname, '../src/experimental/people/human.body'))).buffer), material = new MeshBasicMaterial();
const COLUMNS = 24, ROWS = 10;
const made = new Map<string, { person: MeasuredPerson; of: ReturnType<typeof measureBody> }>();
const one = (build: BodyBuild = {}): { person: MeasuredPerson; of: ReturnType<typeof measureBody> } => {
  const key = JSON.stringify(build);
  let got = made.get(key);
  if (!got) { const person = new MeasuredPerson(model, build); made.set(key, (got = { person, of: measureBody(person, 3) })); }
  return got;
};

describe('what lies on the body', () => {
  const { person, of } = one(), marks = bodyMarks(person, of), heights = (clothes: Garment[], cloth: 0 | 1): number[] => {
    const g = new MeasuredSkin(person, of, material, { clothes }).mesh.geometry, rest = g.getAttribute('rest').array;
    return [...new Set(g.index!.array)].filter((i) => rest[i * 4 + 3] === cloth && Math.abs(rest[i * 4]) < 0.12).map((i) => rest[i * 4 + 1]);
  };
  it('ends at its hem, and the skin under it is not drawn', () => {
    const top = heights([{ kind: 'top', colour: 1, hem: 0.1 }], 1), skin = heights([{ kind: 'top', colour: 1, hem: 0.1 }], 0);
    expect(Math.min(...top)).toBeCloseTo(marks.waist - 0.1, 2);
    expect(Math.max(...top)).toBeLessThan(marks.chin);
    expect(skin.filter((y) => y > marks.waist && y < marks.shoulder - 0.1)).toHaveLength(0);
    expect(heights([], 0).filter((y) => y > marks.waist && y < marks.shoulder - 0.1).length).toBeGreaterThan(20);
  });
  it('knows how far the elbows and knees are bent', () => {
    const skin = new MeasuredSkin(person, of, material), rig = buildHumanoidRig(measuredDims(person));
    rig.bones.shinL.rotation.x = 1.2;
    rig.bones.lowerArmR.rotation.x = -0.7;
    rig.root.updateMatrixWorld(true);
    skin.take(rig.bones);
    expect(skin.bend.toArray().map((v) => +v.toFixed(3))).toEqual([0, 0.7, 1.2, 0]);
  });
});

describe('what hangs', () => {
  const walk = (build: BodyBuild, piece: HungPiece, clip: string, look: (at: Float64Array, sim: ClothSim, id: number, skin: MeasuredSkin) => void, seconds = 2.5): void => {
    const { person, of } = one(build), dims = measuredDims(person), rig = buildHumanoidRig(dims), mixer = new AnimationMixer(rig.root), skin = new MeasuredSkin(person, of, material), sim = new ClothSim({ columns: COLUMNS, rows: ROWS, ground: () => 0 });
    mixer.clipAction(buildHumanoidClips(dims, []).find((c) => c.name === clip)!).play();
    const go = (dt: number): void => { mixer.update(dt); rig.root.updateMatrixWorld(true); skin.take(rig.bones); };
    go(0);
    const hung = new HungClothes(sim, skin, of), id = hung.hang(piece), at = new Float64Array(COLUMNS * ROWS * 3);
    sim.setWind(2, 1);
    for (let i = 0; i < seconds * 60; i++) { go(1 / 60); hung.follow(); sim.update(1 / 60); if (i > 45) { sim.drawn(id, at); look(at, sim, id, skin); } }
    hung.dispose();
    expect(sim.count).toBe(0);
  };
  it('a skirt stays shut and about the legs, walking and running, on a slim and a broad body', () => {
    for (const [build, clip, wide] of [[{ height: 1.76, weight: -0.8 }, 'Walk', 1.45], [{ height: 1.66, weight: 0.8, pear: 1 }, 'Run', 2.2]] as const) {
      const { person } = one(build), joint = person.model.joint('l_lowleg') * 8;
      let out = 0, most = 0, frames = 0;
      walk(build, { kind: 'skirt', length: 0.66, wide }, clip, (at, _sim, _id, skin) => {
        frames++;
        const knee = new Vector3().fromArray(skin.person.states, joint);
        // The line at the knee's height winds once about it.
        const row = [...Array(ROWS).keys()].reduce((b, j) => (Math.abs(at[j * COLUMNS * 3 + 1] - knee.y) < Math.abs(at[b * COLUMNS * 3 + 1] - knee.y) ? j : b), 0);
        let turn = 0;
        for (let i = 0; i + 1 < COLUMNS; i++) { const a = (row * COLUMNS + i) * 3, A = Math.atan2(at[a] - knee.x, at[a + 2] - knee.z), C = Math.atan2(at[a + 3] - knee.x, at[a + 5] - knee.z); turn += Math.atan2(Math.sin(C - A), Math.cos(C - A)); }
        if (Math.abs(Math.abs(turn) - 2 * Math.PI) > 0.01) out++;
        for (let j = 0; j < ROWS; j++) { const a = j * COLUMNS * 3, b = a + (COLUMNS - 1) * 3; most = Math.max(most, Math.hypot(at[a] - at[b], at[a + 1] - at[b + 1], at[a + 2] - at[b + 2])); }
      });
      expect(most).toBeLessThan(1e-9);
      expect(out / frames, clip).toBeLessThan(0.03);
    }
  });
  it('a calf stays under a long narrow skirt, and what the skirt hides is not drawn', () => {
    const build = { feminine: 1, height: 1.72, weight: -0.8 }, { person, of } = one(build), { model } = person, line: [number, number][] = [];
    let out = 0, all = 0;
    walk(build, { kind: 'skirt', length: 0.72, wide: 1.45 }, 'Walk', (at, _sim, _id, skin) => {
      const now = model.skin(skin.person.states, skin.person.surface);
      for (let p = 0; p < model.points; p += 3) {
        if (of.owner[p] !== B.SHIN_L && of.owner[p] !== B.SHIN_R) continue;
        const [x, y, z] = [now[p * 3], now[p * 3 + 1], now[p * 3 + 2]];
        // The cloth's outline at this height: where each thread down it crosses.
        line.length = 0;
        for (let i = 0; i + 1 < COLUMNS; i++) for (let j = 0; j + 1 < ROWS; j++) {
          const a = (j * COLUMNS + i) * 3, b = a + COLUMNS * 3;
          if (at[a + 1] < y || at[b + 1] >= y) continue;
          const t = (at[a + 1] - y) / (at[a + 1] - at[b + 1]);
          line.push([at[a] + (at[b] - at[a]) * t, at[a + 2] + (at[b + 2] - at[a + 2]) * t]);
          break;
        }
        if (line.length < COLUMNS - 1) continue;
        let inside = false;
        for (let i = 0, j = line.length - 1; i < line.length; j = i++) if (line[i][1] > z !== line[j][1] > z && x < ((line[j][0] - line[i][0]) * (z - line[i][1])) / (line[j][1] - line[i][1]) + line[i][0]) inside = !inside;
        all++;
        if (!inside) out++;
      }
    });
    expect(all).toBeGreaterThan(500);
    expect(out / all).toBeLessThan(0.02);
    const drawn = (under: number): number => new MeasuredSkin(person, of, material, { under }).mesh.geometry.index!.count;
    expect(drawn(0.24)).toBeLessThan(drawn(0));
  });
  it('says how far out the arms have to be for the hands to swing past a skirt', () => {
    const out = (piece?: HungPiece): number => { const { person, of } = one({ feminine: 1, height: 1.68 }), hung = new HungClothes(new ClothSim({ columns: COLUMNS, rows: ROWS }), new MeasuredSkin(person, of, material), of); if (piece) hung.hang(piece); const { armsOut } = hung; hung.dispose(); return armsOut; };
    expect(out()).toBe(0);
    expect(out({ kind: 'scarf' })).toBe(0);
    const narrow = out({ kind: 'skirt', wide: 1.3 }), wide = out({ kind: 'skirt', wide: 2.8 });
    expect(wide).toBeGreaterThan(narrow);
    expect(wide).toBeLessThan(0.45);
  });
  it('a coat and a scarf stay on, no longer than they are', () => {
    for (const piece of [{ kind: 'coat', length: 0.62 }, { kind: 'scarf', length: 1.5 }] as const) walk({}, piece, 'Walk', (at) => {
      let low = Infinity, high = -Infinity, far = 0;
      for (let k = 0; k < at.length; k += 3) { low = Math.min(low, at[k + 1]); high = Math.max(high, at[k + 1]); far = Math.max(far, Math.hypot(at[k], at[k + 2])); }
      expect(low).toBeGreaterThan(piece.kind === 'coat' ? 0.2 : 0.6);
      expect(high).toBeLessThan(1.62);
      expect(far).toBeLessThan(0.9);
    });
  });
  it('sleeps when the body stands still in still air, and refuses a tube whose edges do not meet', () => {
    const { person, of } = one(), skin = new MeasuredSkin(person, of, material), sim = new ClothSim({ columns: COLUMNS, rows: ROWS }), hung = new HungClothes(sim, skin, of);
    hung.hang({ kind: 'skirt' });
    sim.settle(12);
    expect(sim.awake).toBe(0);
    expect(() => sim.add({ size: [1, 1], place: (u, v) => [u, -v, 0], pins: 'top', closed: true })).toThrow(/meet/);
  });
});
