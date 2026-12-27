/**
 * The ground's pictures: for every square of the planet that is near enough to matter, its slope, height and colour are
 * worked out once by the GPU, far finer than the mesh, and kept in one shared atlas until something else needs the room.
 */
import * as THREE from 'three/webgpu';
import {
  clamp, dot, float, Fn, instanceIndex, int, max, min, mix, normalize, outputStruct, positionGeometry, property, smoothstep, sqrt, step, uniformArray, varying, vec3, vec4,
} from 'three/tsl';
import { townNodes } from './cities';
import { FACES, type Square, type SquarePicker } from './quadtree';
import { heightAt, PLANET_RADIUS } from './shape';
import { Bases, landNodes, type LandNodes } from './shapeNodes';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** tan(x) for |x| up to about 0.2, right to the last bit there: a GPU's own is not near nought. */
export const tanSmall = (x: N): N => {
  const q = x.mul(x);
  return x.mul(q.mul(q.mul(q.mul(q.mul(62 / 2835).add(17 / 315)).add(2 / 15)).add(1 / 3)).add(1));
};

/**
 * The way in metres from the middle of a square to a point of it, on the ball. `mid` is the square's middle on the cube
 * face (x and y as tangents) and `off` the angles from there. No two large numbers are taken from each other.
 */
export function overBall(face: { f: N; a: N; b: N }, mid: N, off: N): N {
  const t = tanSmall(off), d2 = t.mul(mid.mul(mid).add(1)).div(mid.mul(t).oneMinus()).toVar();
  const c = face.f.add(face.a.mul(mid.x)).add(face.b.mul(mid.y)).toVar(), d = face.a.mul(d2.x).add(face.b.mul(d2.y)).toVar();
  const l = sqrt(dot(c, c)).toVar(), m = sqrt(dot(c.add(d), c.add(d))).toVar();
  return d.div(m).sub(c.mul(dot(c, d).mul(2).add(dot(d, d)).div(l.mul(m).mul(l.add(m))))).mul(PLANET_RADIUS);
}

/** Colour of the bare ground and what grows on it, linear; `lean` is how far it leans, metres a metre, `texel` what one of the picture's holds, m. */
export function groundColour(land: LandNodes, lean: N, texel: N): { colour: N; ice: N } {
  const { height, warmth, wet, patch, dunes, rugged, hilly } = land;
  const spots = clamp(patch.mul(0.55), -1, 1).toVar(), t = warmth.add(spots.mul(3)).toVar(), w = clamp(wet.add(spots.mul(0.12)).add(hilly.mul(0.12)), 0, 1).toVar();
  // Bare: pale sand to red rock, by the patches; grey where it is cold.
  const sand = mix(vec3(0.46, 0.31, 0.175), vec3(0.34, 0.185, 0.09), smoothstep(-0.25, 0.35, hilly.add(spots.mul(0.35))));
  const bare = mix(vec3(0.17, 0.145, 0.115), mix(sand, vec3(0.5, 0.35, 0.2), dunes), smoothstep(2, 16, t));
  const steppe = mix(vec3(0.19, 0.155, 0.07), vec3(0.075, 0.112, 0.03), smoothstep(0.24, 0.48, w));
  const wood = mix(vec3(0.046, 0.072, 0.026), vec3(0.044, 0.082, 0.022), smoothstep(14, 24, t));
  const colour = mix(bare, steppe, smoothstep(0.17, 0.33, w).mul(smoothstep(-3, 6, t))).toVar();
  colour.assign(mix(colour, wood, smoothstep(0.42, 0.62, w).mul(smoothstep(0, 7, t))));
  // Clearings and grassland in the woods.
  colour.assign(mix(colour, steppe.mul(vec3(0.8, 0.95, 0.9)), smoothstep(0.16, 0.5, spots.add(hilly.mul(0.25))).mul(smoothstep(0.98, 0.6, w)).mul(smoothstep(0.42, 0.6, w)).mul(0.75)));
  // Tundra, then rock where nothing holds on.
  colour.assign(mix(colour, vec3(0.12, 0.115, 0.058), smoothstep(-4, 2, t).mul(smoothstep(8, 2, t)).mul(0.8)));
  const rock = mix(vec3(0.15, 0.135, 0.12), vec3(0.24, 0.15, 0.09), smoothstep(0.35, 0.1, wet)).mul(spots.mul(0.35).add(1));
  colour.assign(mix(colour, rock, smoothstep(0.42, 0.85, lean.add(rugged.mul(0.1)))));
  colour.mulAssign(spots.mul(0.22).add(1));
  // Beach, wide where the ground is flat; under water the same sand, darker with depth.
  const beach = smoothstep(5.5, 2.2, height.add(spots.mul(1.6))).mul(smoothstep(0.5, 0.2, lean)).mul(clamp(float(1500).div(texel), 0.12, 1));
  colour.assign(mix(colour, mix(vec3(0.56, 0.45, 0.31), vec3(0.24, 0.22, 0.2), smoothstep(10, 0, t)), beach));
  colour.assign(mix(colour, vec3(0.09, 0.1, 0.075), smoothstep(-6, -28, height)));
  // Snow lies where it is cold, not on cliffs; the sea freezes at the poles.
  const snow = smoothstep(-1, -5, t).mul(smoothstep(1.15, 0.65, lean)).toVar(), ice = smoothstep(-13, -15.5, warmth.add(spots.mul(2.5))).mul(step(height, 0.2)).toVar();
  colour.assign(mix(colour, vec3(0.8, 0.84, 0.9), max(snow, ice)));
  return { colour, ice };
}

/**
 * The height a square's picture counts its own from. A half float has steps of 2 m at 3,000 m: counted from the sea, high
 * ground would be a flight of stairs. So where a square lies higher than it is half wide, its heights are counted from its
 * middle; by the sea and in wide squares from nought, which keeps the shore right.
 */
export function baseOf(s: Square): number {
  const h = heightAt(s.x, s.y, s.z);
  return h > s.half * PLANET_RADIUS ? h : 0;
}

/** Pictures drawn at a time, at most. */
const BATCH = 4;

export class GroundPictures {
  /** Slope, height and colours: `xyz` the way out of the ground, `w` metres above the square's `base`. */
  readonly shape: THREE.Texture;
  /** `xyz` the root of the colour, `w` the lights of towns. */
  readonly colour: THREE.Texture;
  readonly slots: number;
  /** Pictures drawn since the start. */
  drawn = 0;
  waiting = 0;
  private readonly target: THREE.RenderTarget;
  private readonly bases = new Bases(BATCH);
  private readonly rects = Array.from({ length: BATCH }, () => new THREE.Vector4());
  private readonly mids = Array.from({ length: BATCH }, () => new THREE.Vector4());
  private readonly units = Array.from({ length: BATCH }, () => new THREE.Vector4());
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly owners: (Square | null)[];
  private readonly asked: (Square | null)[] = [];
  private asking = 0;
  readonly mesh: THREE.Mesh;

  /** `texels` a side of one picture, `across` pictures a side of the atlas. */
  constructor(readonly texels: number, readonly across: number) {
    const size = texels * across;
    this.slots = across * across;
    this.owners = new Array<Square | null>(this.slots).fill(null);
    this.target = new THREE.RenderTarget(size, size, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
    [this.shape, this.colour] = this.target.textures;
    this.shape.name = 'shape';
    this.colour.name = 'colour';
    this.colour.type = THREE.UnsignedByteType;
    for (const t of this.target.textures) t.minFilter = t.magFilter = THREE.LinearFilter;

    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.geometry.instanceCount = BATCH;
    const material = new THREE.NodeMaterial();
    material.name = 'planet: a square’s picture';
    material.depthTest = material.depthWrite = false;
    material.blending = THREE.NoBlending;
    material.side = THREE.DoubleSide;
    material.fog = false;
    const rects: N = uniformArray(this.rects, 'vec4'), mids: N = uniformArray(this.mids, 'vec4'), units: N = uniformArray(this.units, 'vec4');
    const which = varying(float(instanceIndex), 'vWhich').setInterpolation('flat'), across01 = varying(positionGeometry.xy, 'vAcross');
    material.vertexNode = Fn(() => {
      const r = rects.element(int(instanceIndex));
      return vec4(mix(r.xy, r.zw, positionGeometry.xy), 0.5, 1);
    })();
    const faces = faceArrays();
    const paint: N = property('vec4', 'squareColour');
    material.fragmentNode = outputStruct(Fn(() => {
      const i = int(which.add(0.5)).toVar(), mid = mids.element(i).toVar(), unit0 = units.element(i).toVar();
      const st = across01.mul(texels).sub(0.5).div(texels - 1);
      const rel = overBall(faces(int(mid.w.add(0.5))), mid.xy, st.mul(2).sub(1).mul(mid.z)).toVar();
      const unit = normalize(unit0.xyz.mul(PLANET_RADIUS).add(rel)).toVar();
      const texel = mid.z.mul((2 * PLANET_RADIUS) / (texels - 1)).toVar();
      // From far up a lake or a lone islet is about a texel: dark specks by the hundred, like dirt on the lens. So relief
      // that would come to one or two texels is left out there, and so are ponds inland and rocks at sea.
      const seen = landNodes(rel, unit, texel.mul(smoothstep(1200, 4000, texel).mul(1.3).add(1)), this.bases, i), inland = smoothstep(0.012, 0.03, seen.inland).mul(smoothstep(1200, 4000, texel));
      const islets = smoothstep(-0.02, -0.06, seen.inland).mul(smoothstep(1200, 4000, texel)).mul(smoothstep(420, 120, seen.height));
      const land = { ...seen, height: mix(mix(seen.height, max(seen.height, 5), inland), min(seen.height, -40), islets).toVar() };
      const slope = land.slope.sub(unit.mul(dot(land.slope, unit))).toVar(), lean = sqrt(dot(slope, slope)).toVar();
      const { colour, ice } = groundColour(land, lean, texel);
      const height: N = mix(land.height, max(land.height, 0.6), ice), normal: N = normalize(unit.sub(slope.mul(ice.oneMinus())));
      const { lights, built } = townNodes(rel, unit, texel, land, lean, this.bases, i), root: N = sqrt(clamp(mix(colour, vec3(0.095, 0.1, 0.115), built.mul(0.84)), 0, 1));
      paint.assign(vec4(root, lights));
      return vec4(normal, height.sub(unit0.w));
    })(), paint);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /** The bottom left corner of a slot in the atlas, and what a step of one across the picture is, so that no filter reaches over. */
  cornerX(slot: number): number {
    return ((slot % this.across) * this.texels + 0.5) / (this.texels * this.across);
  }
  cornerY(slot: number): number {
    return (Math.floor(slot / this.across) * this.texels + 0.5) / (this.texels * this.across);
  }
  get step(): number {
    return (this.texels - 1) / (this.texels * this.across);
  }

  /** Asks for the pictures the picked squares need. */
  wish(picker: SquarePicker, frame: number, dt: number): void {
    this.asking = 0;
    for (let i = 0; i < picker.count; i++) {
      const s = picker.picked[i];
      if (s.slot >= 0) {
        s.fade = Math.min(1, s.fade + dt * 3);
      }
      let p = s.parent;
      if (p) p.seen = frame;
      // What stands in until then must stay; the coarser that looks from here, the sooner a better one is drawn. A wider
      // square's serves four, so it goes before them.
      const wider = p;
      while (p && p.slot < 0) p = p.parent;
      if (p) p.seen = frame;
      const coarse = (p ? p.half : 1) / s.off;
      if (wider && wider.slot < 0) this.ask(wider, frame, coarse * 2);
      if (s.slot < 0) this.ask(s, frame, wider && wider.slot < 0 ? wider.half / s.off : coarse);
    }
    this.waiting = this.asking;
  }
  private ask(s: Square, frame: number, want: number): void {
    if (s.asked === frame) {
      s.want = Math.max(s.want, want);
      return;
    }
    s.want = want;
    s.asked = frame;
    this.asked[this.asking++] = s;
  }

  forget(s: Square): void {
    if (s.slot >= 0) this.owners[s.slot] = null;
    s.slot = -1;
    s.fade = 0;
  }
  /** After a lost device every picture is gone. */
  forgetAll(): void {
    for (const s of this.owners) if (s) this.forget(s);
  }

  /** Draws up to `most` of the pictures asked for; true when there were any. */
  draw(renderer: THREE.WebGPURenderer, most: number, frame: number, shown = false): boolean {
    let any = false;
    while (most > 0 && this.asking > 0) {
      let n = 0;
      while (n < Math.min(BATCH, most) && this.asking > 0) {
        let best = 0;
        for (let i = 1; i < this.asking; i++) {
          if (this.asked[i]!.want > this.asked[best]!.want) best = i;
        }
        const s = this.asked[best]!;
        this.asked[best] = this.asked[--this.asking];
        const slot = this.room(frame);
        if (slot < 0) {
          this.asking = 0;
          break;
        }
        this.owners[slot] = s;
        s.slot = slot;
        s.fade = shown ? 1 : 0;
        s.seen = Math.max(s.seen, frame);
        this.place(s, n++);
      }
      if (!n) break;
      most -= n;
      this.drawn += n;
      this.geometry.instanceCount = n;
      const before = renderer.getRenderTarget(), clear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(this.target);
      renderer.render(this.scene, this.camera);
      renderer.setRenderTarget(before);
      renderer.autoClear = clear;
      any = true;
    }
    return any;
  }

  private place(s: Square, n: number): void {
    const { across } = this, x = s.slot % across, y = Math.floor(s.slot / across);
    // Three reads a render target from its top, on both backends.
    this.rects[n].set((x / across) * 2 - 1, 1 - (y / across) * 2, ((x + 1) / across) * 2 - 1, 1 - ((y + 1) / across) * 2);
    this.mids[n].set(Math.tan(s.u), Math.tan(s.v), s.half, s.face);
    s.base = baseOf(s);
    this.units[n].set(s.x, s.y, s.z, s.base);
    this.bases.set(s.x * PLANET_RADIUS, s.y * PLANET_RADIUS, s.z * PLANET_RADIUS, n);
  }

  /** A free slot, or that of the square wanted longest ago; -1 when all are in use. */
  private room(frame: number): number {
    let best = -1, oldest = frame;
    for (let i = 0; i < this.slots; i++) {
      const o = this.owners[i];
      if (!o) return i;
      if (o.level > 0 && o.seen < oldest) {
        oldest = o.seen;
        best = i;
      }
    }
    if (best >= 0) this.forget(this.owners[best]!);
    return best;
  }

  /** Whether one of these has no picture. */
  bare(squares: readonly Square[]): boolean {
    for (const s of squares) if (s.slot < 0) return true;
    return false;
  }
  /** The widest squares are always there, so that nothing is ever without a picture. */
  drawFirst(renderer: THREE.WebGPURenderer, roots: readonly Square[], frame: number): void {
    this.asking = 0;
    for (const r of roots) this.ask(r, frame, 1);
    this.draw(renderer, roots.length, frame, true);
  }

  dispose(): void {
    this.target.dispose();
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** The faces' axes by number, in the shader. */
export function faceArrays(): (face: N) => { f: N; a: N; b: N } {
  const pick = (k: 0 | 1 | 2): N => uniformArray(FACES.map((f) => new THREE.Vector3(...(f[k] as [number, number, number]))), 'vec3');
  const f = pick(0), a = pick(1), b = pick(2);
  return (face) => ({ f: f.element(face), a: a.element(face), b: b.element(face) });
}
