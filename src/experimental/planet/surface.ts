/** The planet's ground and sea, drawn in one go: every picked square is one copy of the same small grid. */
import * as THREE from 'three/webgpu';
import {
  attribute, dot, exp, float, Fn, fract, If, int, length, max, min, mix, normalize, positionGeometry, pow, reflect, smoothstep, varying, varyingProperty, vec3, vec4,
} from 'three/tsl';
import { skyUv, throughAir, type AirNodes } from './air';
import type { Square, SquarePicker } from './quadtree';
import { PLANET_RADIUS } from './shape';
import { read } from './read';
import { Bases, landNodes } from './shapeNodes';
import { faceArrays, overBall, type GroundPictures } from './tiles';
import type { PlanetView } from './view';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface SurfaceParts {
  view: PlanetView;
  air: AirNodes;
  pictures: GroundPictures;
  sky: THREE.Texture;
  /** Share of the sun that clouds let through at a place (`rel` from the point under the camera, m). */
  shade: (rel: N, unit: N) => N;
  steps: number;
}

export class PlanetSurface {
  readonly mesh: THREE.Mesh;
  readonly bases = new Bases();
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly data: Float32Array[];
  private readonly attributes: THREE.InstancedBufferAttribute[];
  triangles = 0;

  constructor(readonly grid: number, readonly most: number, private readonly parts: SurfaceParts) {
    const n = grid + 1, places = new Float32Array(n * n * 3), index: number[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) places.set([i, j, 0], (j * n + i) * 3);
    for (let j = 0; j < grid; j++) {
      for (let i = 0; i < grid; i++) {
        const a = j * n + i;
        // All cut the same way: slid together they are then the wider grid's own triangles.
        index.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
    this.geometry.setIndex(index);
    this.data = [0, 1, 2, 3].map(() => new Float32Array(most * 4));
    this.attributes = this.data.map((d, i) => {
      const a = new THREE.InstancedBufferAttribute(d, 4);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute('square' + i, a);
      return a;
    });
    this.geometry.instanceCount = 0;
    const material = new THREE.NodeMaterial();
    material.name = 'planet: ground and sea';
    material.fog = false;
    material.blending = THREE.NoBlending;
    material.side = THREE.FrontSide;
    this.build(material);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.name = 'planet';
    this.mesh.frustumCulled = false;
  }

  /** Fills in the picked squares: where each lies from the point under the camera, and which pictures it wears. */
  fill(picker: SquarePicker, x: number, y: number, z: number): void {
    const [a, b, c, d] = this.data, { pictures } = this.parts, n = Math.min(picker.count, this.most), R = PLANET_RADIUS;
    for (let i = 0; i < n; i++) {
      const s = picker.picked[i], o = i * 4;
      a[o] = (s.x - x) * R;
      a[o + 1] = (s.y - y) * R;
      a[o + 2] = (s.z - z) * R;
      a[o + 3] = s.half;
      b[o] = Math.tan(s.u);
      b[o + 1] = Math.tan(s.v);
      b[o + 2] = s.face;
      b[o + 3] = picker.range(s.level);
      let p: Square = s.parent!, scale = 0.5, ox = (s.ix & 1) * 0.5, oy = (s.iy & 1) * 0.5;
      while (p.slot < 0 && p.parent) {
        ox = (p.ix & 1) * 0.5 + ox * 0.5;
        oy = (p.iy & 1) * 0.5 + oy * 0.5;
        scale *= 0.5;
        p = p.parent;
      }
      const own = s.slot >= 0 ? s : p, step = pictures.step;
      c[o] = pictures.cornerX(own.slot) + (own === s ? 0 : ox * step);
      c[o + 1] = pictures.cornerY(own.slot) + (own === s ? 0 : oy * step);
      c[o + 2] = own === s ? step : step * scale;
      c[o + 3] = own === s ? s.fade : 0;
      d[o] = pictures.cornerX(p.slot) + ox * step;
      d[o + 1] = pictures.cornerY(p.slot) + oy * step;
      d[o + 2] = step * scale;
      // A parent that has just come fades in over what stood there, too, where that is not far off: its own fade.
      d[o + 3] = p.fade;
    }
    for (const t of this.attributes) {
      t.clearUpdateRanges();
      t.addUpdateRange(0, n * 4);
      t.needsUpdate = true;
    }
    this.geometry.instanceCount = n;
    this.triangles = n * this.grid * this.grid * 2;
    this.bases.set(x * R, y * R, z * R);
  }

  private build(material: THREE.NodeMaterial): void {
    const { view, air, pictures, sky, shade, steps } = this.parts, { grid, bases } = this;
    const s0: N = attribute('square0', 'vec4'), s1: N = attribute('square1', 'vec4'), s2: N = attribute('square2', 'vec4'), s3: N = attribute('square3', 'vec4');
    const faces = faceArrays();
    const vRel: N = varyingProperty('vec3', 'vRel'), vAt: N = varyingProperty('vec3', 'vAt'), vUv: N = varyingProperty('vec2', 'vUv'), vMorph: N = varyingProperty('float', 'vMorph');
    const vLight: N = varyingProperty('vec3', 'vLight'), vLeft: N = varyingProperty('vec3', 'vLeft'), vHeight: N = varyingProperty('float', 'vHeight');
    const own: N = varying(s2, 'vOwn').setInterpolation('flat'), wider: N = varying(s3, 'vWider').setInterpolation('flat');

    material.vertexNode = Fn(() => {
      const face = faces(int(s1.z.add(0.5))), g = positionGeometry.xy;
      const place = (at: N): N => s0.xyz.add(overBall(face, s1.xy, at.mul(2 / grid).sub(1).mul(s0.w)));
      const up = view.up, lift = view.altitude.sub(view.ground);
      // How far away, at the height of the ground under the camera: the same for every square that shares this corner.
      const flat = place(g).toVar(), dist0 = length(flat.add(flat.mul(view.ground.div(PLANET_RADIUS))).sub(up.mul(lift))).toVar();
      const morph = smoothstep(0.8, 0.98, dist0.div(s1.w)).toVar();
      const odd = fract(g.mul(0.5)).mul(2), at = g.sub(odd.mul(morph)).toVar(), rel = place(at).toVar();
      const unit = normalize(up.mul(PLANET_RADIUS).add(rel)).toVar();
      const dist = length(rel.add(rel.mul(view.ground.div(PLANET_RADIUS))).sub(up.mul(lift))).toVar();
      const land = landNodes(rel, unit, dist.mul(1.4 / grid).div(view.spread), bases);
      const height = max(land.height, 0).toVar();
      const from = rel.add(unit.mul(height)).sub(up.mul(view.altitude)).toVar(), far = length(from).toVar();
      vRel.assign(rel);
      vAt.assign(from);
      vUv.assign(at.div(grid));
      vMorph.assign(morph);
      vHeight.assign(height);
      // The air between here and the camera, summed at the corners: the mesh is finest where it changes quickly.
      const dir = from.div(max(far, 1e-3)).toVar(), km = throughAir(view, dir).toVar(), end = far.mul(0.001).toVar();
      const sum = air.along(view.alt, dot(dir, up), dot(view.sun, up), dot(dir, view.sun), min(km.x, end), end, steps, smoothstep(1, 12, view.alt.sub(height.mul(0.001))));
      vLight.assign(sum.light);
      vLeft.assign(sum.left);
      return view.clip(from);
    })();

    material.fragmentNode = Fn(() => {
      const far = length(vAt).toVar(), dir = vAt.div(far).toVar(), unit = normalize(view.up.mul(PLANET_RADIUS).add(vRel)).toVar();
      const blend = own.w.mul(smoothstep(0.35, 1, vMorph).oneMinus()).toVar();
      const uvO = own.xy.add(vUv.mul(own.z)), uvW = wider.xy.add(vUv.mul(wider.z));
      const shape: N = mix(read(pictures.shape, uvW), read(pictures.shape, uvO), blend).toVar();
      const paint: N = mix(read(pictures.colour, uvW), read(pictures.colour, uvO), blend).toVar();
      const height = shape.w.toVar(), normal = normalize(shape.xyz).toVar(), albedo = paint.xyz.mul(paint.xyz).toVar();
      const sunUp = dot(unit, view.sun).toVar(), alt = max(height, 0).mul(0.001);
      const pixel = far.mul(view.pixel).toVar();

      const sunlight = air.sun(alt, sunUp).mul(shade(vRel, unit)).toVar(), skylight = air.sky(alt, sunUp).toVar();
      const colour = vec3(0).toVar(), sea = smoothstep(0.02, -0.02, height).toVar();

      // Land.
      const facing = max(dot(normal, view.sun), 0), open = dot(normal, unit).mul(0.5).add(0.5);
      colour.assign(albedo.mul(sunlight.mul(facing).div(Math.PI).add(skylight.mul(open)).add(sunlight.mul(max(sunUp, 0)).mul(albedo).mul(open.oneMinus()).div(Math.PI))));

      If(sea.greaterThan(0), () => {
        const depth = max(height.negate(), 0), n = unit;
        const cos = max(dot(dir, n).negate(), 0.02), fresnel = float(0.02).add(pow(cos.oneMinus(), 5).mul(0.98));
        // The bottom seen through the water, and what the water itself sends back.
        const lost = exp(vec3(0.32, 0.075, 0.055).mul(depth).mul(cos.reciprocal().mul(0.6).add(1)).negate());
        const light = sunlight.mul(max(sunUp, 0)).div(Math.PI).add(skylight);
        const under = albedo.mul(lost).add(vec3(0.0022, 0.012, 0.026).mul(lost.oneMinus())).mul(light);
        const bounce = reflect(dir, n).toVar();
        const mirror = mix(read(sky, skyUv(normalize(bounce.add(unit.mul(max(dot(bounce, unit).negate(), 0).add(0.02)))), view)).rgb, skylight, smoothstep(20000, 200000, far));
        const half = normalize(view.sun.sub(dir)), nh = max(dot(n, half), 1e-3), rough = float(0.035), t2 = nh.mul(nh).reciprocal().sub(1);
        const glint = exp(t2.negate().div(rough)).div(rough.mul(Math.PI).mul(nh.mul(nh).mul(nh).mul(nh))).mul(float(0.02).add(pow(max(dot(half, view.sun), 0).oneMinus(), 5).mul(0.98))).div(cos.mul(4)).mul(smoothstep(-0.02, 0.05, sunUp));
        colour.assign(mix(colour, under.mul(fresnel.oneMinus()).add(mirror.mul(fresnel)).add(sunlight.mul(min(glint, 40))), sea));
      });
      void pixel;
      return vec4(colour.mul(vLeft).add(vLight), far.mul(0.001));
    })();
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
