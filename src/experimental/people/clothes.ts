/**
 * The half of the clothes that hangs free (`src/experimental/people/clothes.ts`): a skirt, the tails of a coat, a scarf.
 * Each is a cloth of a `ClothSim`, pinned to the body at the waist or about the neck and kept out of it by posts that are
 * measured off the skin. What lies on the body is in `garments.ts`.
 */
import * as THREE from 'three';
import { ARTICULATED_BODY as B } from '../../physics/articulatedBody';
import type { ClothFrame, ClothSim } from '../cloth/sim';
import type { MeasuredBody } from './bodyWeights';
import { bodyMarks, THICK, type BodyMarks } from './garments';
import { stand, type MeasuredSkin } from './measuredSkin';

/** All lengths in meters. */
export type HungPiece =
  /** `wide`: its hem against the hips, 1.1 (narrow) to 3 (a wide one), default 1.7. */
  | { kind: 'skirt'; length?: number; wide?: number; weight?: number; stiff?: number }
  /** The coat below the waist, open in front; the rest of it is a `top` and a `belt` of `garments.ts`. */
  | { kind: 'coat'; length?: number; wide?: number; weight?: number; stiff?: number }
  /** Round the back of the neck, both ends down the chest. `over`: how much there is between it and the skin. */
  | { kind: 'scarf'; length?: number; width?: number; over?: number; weight?: number; stiff?: number };

/** The joint each part turns about. */
const JOINT: Readonly<Record<number, string>> = { [B.PELVIS]: 'root', [B.SPINE]: 'c_spine1', [B.CHEST]: 'c_spine3', [B.THIGH_L]: 'l_upleg', [B.THIGH_R]: 'r_upleg', [B.SHIN_L]: 'l_lowleg', [B.SHIN_R]: 'r_lowleg', [B.HAND_L]: 'l_wrist', [B.HAND_R]: 'r_wrist' };
/** How far cloth keeps from a post by itself. */
const KEEPS = 0.018;

interface Part { frame: { position: THREE.Vector3; quaternion: THREE.Quaternion }; joint: number; part: number; at: THREE.Vector3 }

export class HungClothes {
  private readonly parts = new Map<number, Part>();
  private readonly bodies: number[] = [];
  private readonly ids: number[] = [];
  private readonly marks: BodyMarks;

  /** The posts of one body: its cloths share them. `clearance`: how much of other clothes is under these, m; by itself as thick as they are. */
  constructor(readonly sim: ClothSim, readonly skin: MeasuredSkin, private readonly of: MeasuredBody, private readonly clearance = 0.006 + Math.max(0, ...skin.clothes.map((g) => (g.kind === 'top' || g.kind === 'bottom' ? (g.thick ?? THICK[g.kind]) : 0)))) {
    const { person } = skin;
    this.marks = bodyMarks(person, of);
    stand(person);
    for (const [part, name] of Object.entries(JOINT)) {
      const joint = person.model.joint(name);
      this.parts.set(+part, { frame: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() }, joint, part: +part, at: new THREE.Vector3().fromArray(person.states, joint * 8) });
    }
    const post = (part: number, from: THREE.Vector3, to: THREE.Vector3, radius: number): void => {
      const { at, frame } = this.parts.get(part)!, r = Math.max(0.02, radius + this.clearance - KEEPS);
      this.bodies.push(sim.addBody({ kind: 'post', from: from.clone().sub(at).toArray(), to: to.clone().sub(at).toArray(), radius: r, on: frame }));
    };
    // The trunk is wider than deep: lying posts, one above the other.
    const { waist, crotch, shoulder } = this.marks;
    for (const [y, part] of [[crotch + (waist - crotch) * 0.35, B.PELVIS], [waist - 0.02, B.PELVIS], [waist + (shoulder - waist) * 0.35, B.SPINE], [waist + (shoulder - waist) * 0.62, B.CHEST], [waist + (shoulder - waist) * 0.85, B.CHEST]] as const) {
      const s = this.slice(y, 0.03), deep = (s.front - s.back) / 2, half = Math.max(0, s.wide - deep), z = (s.front + s.back) / 2;
      post(part, new THREE.Vector3(-half, y, z), new THREE.Vector3(half, y, z), deep);
    }
    // From the neck out to the shoulders, for a scarf.
    const { neck: [zn, rn], arm } = this.marks;
    for (const s of [0, 1]) { const out = arm[s][0], x = Math.sign(out.x); post(B.CHEST, new THREE.Vector3(x * rn * 0.6, out.y + 0.01, zn), new THREE.Vector3(out.x * 0.95, out.y - 0.015, out.z), 0.058); }
    for (const [thigh, shin, foot] of [[B.THIGH_L, B.SHIN_L, 'l_foot'], [B.THIGH_R, B.SHIN_R, 'r_foot']] as const) {
      const hip = this.parts.get(thigh)!.at, knee = this.parts.get(shin)!.at, ankle = new THREE.Vector3().fromArray(person.states, person.model.joint(foot) * 8);
      for (const [part, a, b, from, to] of [[thigh, hip, knee, 0.03, 0.5], [thigh, hip, knee, 0.6, 1], [shin, knee, ankle, 0.05, 0.5], [shin, knee, ankle, 0.5, 0.95]] as const) {
        // Through the middle of the flesh: a calf lies well behind the line between its joints.
        const calf = part === shin, p = a.clone().lerp(b, from), q = a.clone().lerp(b, to);
        if (calf) { p.copy(this.middle(part, p)); q.copy(this.middle(part, q)); }
        post(part, p, q, this.thick(part, p, q, calf ? 0.95 : 0.85));
      }
    }
    // The hands push cloth aside.
    for (const hand of [B.HAND_L, B.HAND_R]) { const { at } = this.parts.get(hand)!; post(hand, at, at.clone().setY(at.y - 0.11), 0.03 - this.clearance); }
    this.follow();
  }

  /** Points of the skin on the trunk about this height: how wide and how deep it is there. */
  private slice(y: number, about: number, x = 0, wide = Infinity): { wide: number; front: number; back: number } {
    const s = { wide: 0, front: -Infinity, back: Infinity }, { owner, skin } = this.of;
    for (let p = 0; p < owner.length; p++) {
      const o = owner[p];
      if (!(o === B.PELVIS || o === B.SPINE || o === B.CHEST || o === B.CLAVICLE_L || o === B.CLAVICLE_R || o === B.THIGH_L || o === B.THIGH_R) || Math.abs(skin[p * 3 + 1] - y) > about || Math.abs(skin[p * 3] - x) > wide) continue;
      s.wide = Math.max(s.wide, Math.abs(skin[p * 3])); s.front = Math.max(s.front, skin[p * 3 + 2]); s.back = Math.min(s.back, skin[p * 3 + 2]);
    }
    return s;
  }

  /** The middle of a limb at the height of `at`, by its own points. */
  private middle(part: number, at: THREE.Vector3): THREE.Vector3 {
    const { owner, skin } = this.of, low = new THREE.Vector3(Infinity, 0, Infinity), high = new THREE.Vector3(-Infinity, 0, -Infinity), q = new THREE.Vector3();
    for (let p = 0; p < owner.length; p++) if (owner[p] === part && Math.abs(skin[p * 3 + 1] - at.y) < 0.045) { q.fromArray(skin, p * 3); low.min(q); high.max(q); }
    return Number.isFinite(low.x) ? new THREE.Vector3((low.x + high.x) / 2, at.y, (low.z + high.z) / 2) : at;
  }

  /** How thick a limb is about a line, by its own points: most of them lie within. */
  private thick(part: number, a: THREE.Vector3, b: THREE.Vector3, most: number): number {
    const line = new THREE.Line3(a, b), q = new THREE.Vector3(), near = new THREE.Vector3(), far: number[] = [];
    for (let p = 0; p < this.of.owner.length; p++) if (this.of.owner[p] === part) { q.fromArray(this.of.skin, p * 3); const t = line.closestPointToPointParameter(q, false); if (t > 0 && t < 1) far.push(line.at(t, near).distanceTo(q)); }
    far.sort((x, y) => x - y);
    return far[Math.floor(far.length * most)] ?? 0.06;
  }

  /** A line about the trunk at a height, `out` from the skin, from the front round by its left: a place for each 0 to 1. */
  private ring(y: number, out: number): { long: number; at: (u: number) => [number, number] } {
    const { owner, skin } = this.of, spots: [number, number][] = [];
    for (let p = 0; p < owner.length; p++) if ((owner[p] === B.PELVIS || owner[p] === B.SPINE) && Math.abs(skin[p * 3 + 1] - y) < 0.03) spots.push([skin[p * 3], skin[p * 3 + 2]]);
    const hull = around(spots), many = hull.length, line: [number, number][] = [];
    // Outward by `out`, then round it at even steps.
    let cx = 0, cz = 0;
    for (const [x, z] of hull) { cx += x / many; cz += z / many; }
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * 2 * Math.PI, dx = Math.sin(a), dz = Math.cos(a);
      let far = 0;
      for (let k = 0; k < many; k++) {
        const [ax, az] = hull[k], [bx, bz] = hull[(k + 1) % many], ex = bx - ax, ez = bz - az, d = dx * ez - dz * ex;
        if (Math.abs(d) < 1e-12) continue;
        const t = ((ax - cx) * ez - (az - cz) * ex) / d, s = ((ax - cx) * dz - (az - cz) * dx) / d;
        if (t > 0 && s >= 0 && s <= 1) far = Math.max(far, t);
      }
      line.push([cx + dx * (far + out), cz + dz * (far + out)]);
    }
    const upto = [0];
    for (let i = 0; i < 180; i++) { const a = line[i], b = line[(i + 1) % 180]; upto.push(upto[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    return {
      long: upto[180],
      at: (u) => {
        const s = (u - Math.floor(u)) * upto[180];
        let i = 0;
        while (i < 179 && upto[i + 1] <= s) i++;
        const t = (s - upto[i]) / (upto[i + 1] - upto[i]), a = line[i], b = line[(i + 1) % 180];
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      },
    };
  }

  /**
   * How far the arms have to be held out so that the hands swing past the clothes and not through them, radians: turn both
   * upper arms outward by it, on top of the motion. 0 without a skirt or a coat.
   */
  armsOut = 0;

  /** The arm that hangs straight down, against how wide the cloth stands off at the height of its hand. */
  private makeWay(top: number, hem: number, long: number, y0: number): void {
    const [shoulder, elbow, wrist] = this.marks.arm[0], arm = shoulder.distanceTo(elbow) + elbow.distanceTo(wrist), at = Math.min(1, Math.max(0, (y0 - (shoulder.y - arm - 0.08)) / long));
    // (Cloth hangs in folds: it stands off about a third of what its width would allow, and the hand, which lies against it, pushes the rest aside.)
    const s = this.slice(y0 - at * long, 0.03), half = Math.max(s.wide + 0.02, (top + (hem - top) * at * 0.3) / (2 * Math.PI)), need = half - 0.015 - Math.abs(shoulder.x);
    this.armsOut = Math.max(this.armsOut, Math.min(0.42, Math.asin(Math.min(0.9, Math.max(0, need / (arm + 0.05))))));
  }

  /** Hang one on. Returns its number in the sim, for `ClothView.dress`. */
  hang(piece: HungPiece): number {
    const id = piece.kind === 'scarf' ? this.scarf(piece) : this.waisted(piece);
    this.ids.push(id);
    return id;
  }

  private waisted(piece: Extract<HungPiece, { kind: 'skirt' | 'coat' }>): number {
    const coat = piece.kind === 'coat', { frame, at } = this.parts.get(B.PELVIS)!, y0 = this.marks.waist - 0.015, ring = this.ring(y0, coat ? 0.02 : this.clearance + 0.006), long = piece.length ?? (coat ? 0.55 : 0.5);
    // Wide enough for the hips, wherever they are widest.
    let hips = 0;
    for (let y = this.marks.crotch; y < y0; y += 0.03) { const s = this.slice(y, 0.02), a = s.wide + 0.02, b = (s.front - s.back) / 2 + 0.02; hips = Math.max(hips, Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))); }
    // The coat laps over in front by a hand.
    const lap = coat ? 0.06 : 0, top = ring.long + lap, hem = Math.min(top + long * 5.5, Math.max(top * 1.02, hips * (piece.wide ?? (coat ? 1.25 : 1.7)))), r0 = (top * long) / (hem - top), angle = top / r0;
    this.makeWay(top, hem, long, y0);
    return this.sim.add({
      kind: piece.kind, size: [top, long], pins: 'top', on: frame, closed: !coat, weight: piece.weight, stiff: piece.stiff,
      cut: (u, v) => { const r = r0 + v * long, a = u * angle; return [r * Math.sin(a), r * Math.cos(a)]; },
      place: (u, v) => {
        const w = coat ? -lap / 2 / ring.long + u * (1 + lap / ring.long) : u % 1, [x, z] = ring.at(w), over = coat ? 0.004 * (1 - 2 * u) : 0;
        // It starts out wide, or a leg that is just being lifted would be outside, and falls about them.
        const l = Math.hypot(x, z), out = 1 + (v * long * 0.6) / l;
        return [x * out - at.x, y0 - v * long * 0.8 - at.y, z * out + over - at.z];
      },
    });
  }

  private scarf(piece: Extract<HungPiece, { kind: 'scarf' }>): number {
    const { frame, at } = this.parts.get(B.CHEST)!, { neck: [zn, rn], chin } = this.marks, over = piece.over ?? this.clearance + 0.008, long = piece.length ?? 1.5, width = piece.width ?? 0.2, rc = rn * 1.2 + 0.05, turn = 1.95, held = rc * turn, { owner, skin } = this.of;
    const top = (x: number, z: number): number => {
      let y = -Infinity, near = Infinity, best = 0;
      for (let p = 0; p < owner.length; p++) {
        if (!(owner[p] === B.CHEST || owner[p] === B.CLAVICLE_L || owner[p] === B.CLAVICLE_R || owner[p] === B.NECK) || skin[p * 3 + 1] > chin) continue;
        const d = Math.hypot(skin[p * 3] - x, skin[p * 3 + 2] - z);
        if (d < 0.025) y = Math.max(y, skin[p * 3 + 1]);
        if (d < near) { near = d; best = skin[p * 3 + 1]; }
      }
      return y > -Infinity ? y : best;
    };
    return this.sim.add({
      // Along it is across the net, so that the threads are as short one way as the other.
      kind: 'scarf', size: [long, width], on: frame, weight: piece.weight, stiff: piece.stiff, pins: (u) => Math.abs(u - 0.5) * long <= held,
      place: (u, v) => {
        // It lies in soft folds about the neck: half as wide as it is.
        const s = (u - 0.5) * long, side = s < 0 ? -1 : 1, bent = Math.min(Math.abs(s), held) / rc, down = Math.max(0, Math.abs(s) - held), off = (v - 0.5) * width * 0.5, fold = 0.007 * Math.sin(v * 11);
        const cx = Math.sin(bent), cz = -Math.cos(bent), x0 = side * cx * (rc + off), z0 = zn + cz * (rc + off), y0 = top(x0, z0) + over + fold;
        if (down === 0) return [x0 - at.x, y0 - at.y, z0 - at.z];
        const y = y0 - down * 0.97, x = x0 + side * Math.min(1, down / 0.15) * -0.015, front = Math.max(z0, this.slice(y, 0.03, x, 0.04).front + over + 0.012);
        return [x - at.x, y - at.y, front + fold - at.z];
      },
    });
  }

  /** After the skin has its pose, before `ClothSim.update`. */
  follow(): void {
    const { mesh, person } = this.skin, s = person.states;
    mesh.updateWorldMatrix(true, false);
    whole.setFromRotationMatrix(mesh.matrixWorld);
    for (const p of this.parts.values()) {
      const o = p.joint * 8;
      p.frame.position.fromArray(s, o).applyMatrix4(mesh.matrixWorld);
      this.skin.turnOf(p.part, p.frame.quaternion).premultiply(whole);
    }
  }

  dispose(): void {
    for (const id of this.ids) if (this.sim.has(id)) this.sim.remove(id);
    for (const id of this.bodies) this.sim.removeBody(id);
    this.ids.length = this.bodies.length = 0;
  }
}

const whole = new THREE.Quaternion();

/** The corners of what a tight string about these spots would touch, in order. */
function around(spots: readonly [number, number][]): [number, number][] {
  const list = [...spots].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (a: readonly number[], b: readonly number[], c: readonly number[]): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (from: readonly [number, number][]): [number, number][] => { const h: [number, number][] = []; for (const p of from) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push([p[0], p[1]]); } h.pop(); return h; };
  return [...half(list), ...half([...list].reverse())];
}
