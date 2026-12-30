/** The planet's ground and sea, drawn in one go: every picked square is one copy of the same small grid. */
import * as THREE from 'three/webgpu';
import {
  attribute, clamp, dFdx, dFdy, dot, exp, float, floor, Fn, fract, If, int, length, max, min, mix, normalize, positionGeometry, pow, reflect, smoothstep, sqrt, step, varying, varyingProperty, vec3, vec4,
} from 'three/tsl';
import { skyUv, throughAir, type AirNodes } from './air';
import type { Square, SquarePicker } from './quadtree';
import type { SunMap } from './standing';
import { fifth, read } from './read';
import { FREQUENCY, latticeIndex, PLANET_RADIUS, type LatticeName } from './shape';
import { Bases, noiseAt } from './shapeNodes';
import { faceArrays, overBall, type GroundPictures } from './tiles';
import { townHaze, type PlanetView } from './view';
import { froth, type PlanetWaves } from './water';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface SurfaceParts {
  view: PlanetView;
  air: AirNodes;
  pictures: GroundPictures;
  sky: THREE.Texture;
  /** The clouds of the last picture, and the sea's waves. */
  clouds: THREE.Texture;
  waves: PlanetWaves;
  sunMap: SunMap;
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
      let p: Square = s.parent!, scale = 0.5, ox = (s.ix & 1) * 0.5, oy = (s.iy & 1) * 0.5;
      while (p.slot < 0 && p.parent) {
        ox = (p.ix & 1) * 0.5 + ox * 0.5;
        oy = (p.iy & 1) * 0.5 + oy * 0.5;
        scale *= 0.5;
        p = p.parent;
      }
      const own = s.slot >= 0 ? s : p, step = pictures.step;
      b[o + 3] = own.base;
      c[o] = pictures.cornerX(own.slot) + (own === s ? 0 : ox * step);
      c[o + 1] = pictures.cornerY(own.slot) + (own === s ? 0 : oy * step);
      c[o + 2] = own === s ? step : step * scale;
      c[o + 3] = own === s ? s.fade : 0;
      d[o] = pictures.cornerX(p.slot) + ox * step;
      d[o + 1] = pictures.cornerY(p.slot) + oy * step;
      d[o + 2] = step * scale;
      d[o + 3] = p.base;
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
    const { parts } = this, { view, air, pictures, sky, shade, steps } = parts, { grid, bases } = this;
    const lattice = (name: LatticeName, rel: N, times = 1): N => {
      const i = latticeIndex(name), q = bases.parts.element(i).xyz.add(rel.mul(vec3(FREQUENCY[i * 3], FREQUENCY[i * 3 + 1], FREQUENCY[i * 3 + 2]))).mul(times).toVar(), whole = floor(q);
      return noiseAt(bases.cells.element(i).xyz.mul(times).add(whole), q.sub(whole));
    };
    const s0: N = attribute('square0', 'vec4'), s1: N = attribute('square1', 'vec4'), s2: N = attribute('square2', 'vec4'), s3: N = attribute('square3', 'vec4');
    const faces = faceArrays();
    const vRel: N = varyingProperty('vec3', 'vRel'), vAt: N = varyingProperty('vec3', 'vAt'), vUv: N = varyingProperty('vec2', 'vUv'), vMorph: N = varyingProperty('float', 'vMorph');
    const vLight: N = varyingProperty('vec3', 'vLight'), vLeft: N = varyingProperty('vec3', 'vLeft');
    const own: N = varying(s2, 'vOwn').setInterpolation('flat'), wider: N = varying(s3, 'vWider').setInterpolation('flat'), ownBase: N = varying(s1.w, 'vBase').setInterpolation('flat');
    /** The way out of the ground and metres above the sea, from a picture that counts its heights from `base`. */
    const shapeAt = (uv: N, base: N): N => read(pictures.shape, uv).add(vec4(0, 0, 0, base));

    material.vertexNode = Fn(() => {
      const face = faces(int(s1.z.add(0.5))), g = positionGeometry.xy;
      const place = (at: N): N => s0.xyz.add(overBall(face, s1.xy, at.mul(2 / grid).sub(1).mul(s0.w)));
      const up = view.up, lift = view.altitude.sub(view.ground);
      // How far away, at the height of the ground under the camera: the same for every square that shares this corner.
      const flat = place(g).toVar(), dist0 = length(flat.add(flat.mul(view.ground.div(PLANET_RADIUS))).sub(up.mul(lift))).toVar();
      const morph = smoothstep(0.8, 0.98, dist0.div(view.spread.mul(s0.w).mul(2 * PLANET_RADIUS))).toVar();
      const odd = fract(g.mul(0.5)).mul(2), at = g.sub(odd.mul(morph)).toVar(), rel = place(at).toVar();
      const unit = normalize(up.mul(PLANET_RADIUS).add(rel)).toVar();
      const dist = length(rel.add(rel.mul(view.ground.div(PLANET_RADIUS))).sub(up.mul(lift))).toVar();
      // Height and slope come from the square's picture: far cheaper than all octaves of the land at every corner.
      const stV = clamp(at.div(grid), 0, 1).toVar(), uvOV = s2.xy.add(stV.mul(s2.z)), uvWV = s3.xy.add(stV.mul(s3.z));
      const vBlend = s2.w.mul(smoothstep(0.35, 1, morph).oneMinus()).toVar();
      const shapeV = vec4(0).toVar();
      If(vBlend.greaterThan(0.999), () => {
        shapeV.assign(shapeAt(uvOV, s1.w));
      }).ElseIf(vBlend.lessThan(0.001), () => {
        shapeV.assign(shapeAt(uvWV, s3.w));
      }).Else(() => {
        shapeV.assign(mix(shapeAt(uvWV, s3.w), shapeAt(uvOV, s1.w), vBlend));
      });
      const landH = shapeV.w.toVar(), landSlope = unit.sub(shapeV.xyz).toVar();
      // The swell, lower towards the beach, and the line of water that runs up it. Further off the sea lies still, at nought.
      const water = float(0).toVar();
      If(landH.lessThan(1.5).and(dist.lessThan(900)), () => {
        const uneven = lattice('tide', rel).w.toVar();
        const swell = float(0).toVar();
        If(landH.lessThan(-0.2), () => {
          swell.assign(parts.waves.lift(rel, dist.mul(2 / grid).div(view.spread), uneven).mul(smoothstep(-0.2, -7, landH)));
        });
        const near = smoothstep(900, 250, dist).toVar();
        const phase = view.time.mul(0.62).add(uneven.mul(2.6)).add(landH.negate().clamp(-0.3, 2.4).mul(-2.6)).toVar();
        const level = max(phase.sin().mul(0.5).add(0.5), 0).pow(1.6).mul(0.26).add(uneven.mul(0.08)).sub(0.05).mul(near);
        water.assign(swell.add(level));
      });
      const height = max(landH, water).toVar();
      // The outer corners reach a hair on, along the slope, over the next square; on the side towards the camera under it.
      // So rounding leaves no gap to see the sky through, from whichever side one looks.
      const middle = g.mul(2 / grid).sub(1), rim = max(middle.x.abs(), middle.y.abs()).greaterThan(0.999), cell = s0.w.mul(PLANET_RADIUS * 2 / grid);
      const flat0 = rel.add(unit.mul(height)).sub(up.mul(view.altitude)).toVar(), out0 = normalize(rel.sub(s0.xyz).add(vec3(0, 1e-6, 0))).toVar();
      const climbs = (dot(landSlope, out0) as N).mul(step(0.01, landH)).sub(step(dot(out0, flat0), 0).mul(0.5));
      const out = out0.add(unit.mul(climbs)).mul(rim.select(cell.mul(0.025), 0)), from = flat0.add(out).toVar(), far = length(from).toVar();
      vRel.assign(rel);
      vAt.assign(from);
      vUv.assign(at.div(grid));
      vMorph.assign(morph);
      // The air between here and the camera, summed at the corners: the mesh is finest where it changes quickly.
      const dir = from.div(max(far, 1e-3)).toVar(), km = throughAir(view, dir).toVar(), end = far.mul(0.001).toVar();
      const sum = air.along(view.alt, dot(dir, up), dot(view.sun, up), dot(dir, view.sun), min(km.x, end), end, steps, smoothstep(1, 12, view.alt.sub(height.mul(0.001))));
      // Thinner than it is where one can see through it, or the land would drown in blue from a few kilometres up.
      const lost = sum.left.oneMinus().toVar(), share = mix(view.haze, 1, lost.y.mul(lost.y));
      vLight.assign(sum.light.mul(share));
      vLeft.assign(lost.mul(share).oneMinus());
      return view.clip(from);
    })();

    material.fragmentNode = Fn(() => {
      const far = length(vAt).toVar(), dir = vAt.div(far).toVar(), unit = normalize(view.up.mul(PLANET_RADIUS).add(vRel)).toVar();
      // Where a pixel holds more than one texel its own picture would sparkle: there the wider one, too.
      const many = sqrt((length(dFdx(vUv)) as N).mul(length(dFdy(vUv)))).mul(pictures.texels);
      const blend = own.w.mul(smoothstep(0.35, 1, vMorph).oneMinus()).mul(smoothstep(2.2, 1.1, many)).toVar();
      // At a square's rim a pixel's middle can lie outside of it: held in, or it would read the picture next to its own.
      const st = clamp(vUv, 0, 1).toVar(), uvO = own.xy.add(st.mul(own.z)), uvW = wider.xy.add(st.mul(wider.z));
      const shape: N = vec4(0).toVar(), paint: N = vec4(0).toVar();
      If(blend.greaterThan(0.999), () => {
        shape.assign(shapeAt(uvO, ownBase));
        paint.assign(read(pictures.colour, uvO));
      }).ElseIf(blend.lessThan(0.001), () => {
        shape.assign(shapeAt(uvW, wider.w));
        paint.assign(read(pictures.colour, uvW));
      }).Else(() => {
        shape.assign(mix(shapeAt(uvW, wider.w), shapeAt(uvO, ownBase), blend));
        paint.assign(mix(read(pictures.colour, uvW), read(pictures.colour, uvO), blend));
      });
      const height = shape.w.toVar(), normal = normalize(shape.xyz).toVar(), albedo = paint.xyz.mul(paint.xyz).toVar();
      const sunUp = dot(unit, view.sun).toVar(), alt = max(height, 0).mul(0.001);
      const pixel = far.mul(view.pixel).toVar(), cos = max(dot(dir, unit).negate(), 0.015).toVar(), wide = pixel.div(sqrt(sqrt(cos))).toVar();
      const cloudLit = float(1).toVar();
      // High ground is still lit a little after the sun has set at the shore.
      If(sunUp.greaterThan(-0.07), () => {
        cloudLit.assign(shade(vRel, unit));
      });
      const sunlight = air.sun(alt, sunUp).mul(cloudLit).mul(parts.sunMap.share(vAt)).toVar(), skylight = air.sky(alt, sunUp).toVar();
      const colour = vec3(0).toVar();
      const level = float(0).toVar(), tidePhase = float(0).toVar(), tideNear = float(0).toVar(), tideUneven = float(0).toVar();
      If(far.lessThan(900).and(height.lessThan(1.5)), () => {
        const uneven = lattice('tide', vRel).w.toVar(), near = smoothstep(900, 250, far).toVar();
        const phase = view.time.mul(0.62).add(uneven.mul(2.6)).add(height.negate().clamp(-0.3, 2.4).mul(-2.6)).toVar();
        level.assign(max(phase.sin().mul(0.5).add(0.5), 0).pow(1.6).mul(0.26).add(uneven.mul(0.08)).sub(0.05).mul(near));
        tidePhase.assign(phase);
        tideNear.assign(near);
        tideUneven.assign(uneven);
      });
      const sea = smoothstep(wide.mul(0.02).add(0.012), wide.mul(-0.02).sub(0.012), height.sub(level)).toVar();
      const mirror = (n: N, blur: N): N => {
        const b = reflect(dir, n).toVar(), low = dot(b, unit);
        b.assign(normalize(b.add(unit.mul(max(low.negate(), 0).mul(1.6).add(0.015)))));
        const plain = read(sky, skyUv(b, view)).rgb.toVar();
        // Clouds of the last picture, where the mirrored way lies in it.
        const at = view.seen(b).toVar(), inside = smoothstep(0, 0.12, at.x).mul(smoothstep(1, 0.88, at.x)).mul(smoothstep(0, 0.12, at.y)).mul(at.z);
        const c = read(parts.clouds, at.xy);
        plain.assign(mix(plain, plain.mul(c.w).add(c.rgb), inside));
        return mix(plain, skylight, blur);
      };
      const glint = (n: N, rough: N, f0: number): N => {
        const half = normalize(view.sun.sub(dir)).toVar(), nh = clamp(dot(n, half), 1e-3, 1), t2 = nh.mul(nh).reciprocal().sub(1), c4 = nh.mul(nh).mul(nh).mul(nh);
        const f = float(f0).add(fifth(dot(half, view.sun).oneMinus()).mul(1 - f0));
        return min(exp(t2.negate().div(rough)).div(rough.mul(Math.PI).mul(c4)).mul(f).div(max(dot(dir, n).negate(), 0.12).mul(4)), 60).mul(smoothstep(-0.01, 0.04, sunUp));
      };

      If(sea.lessThan(1), () => {
        // Land. Close by, finer relief than any picture holds: grains, pebbles and small ridges.
        const n = normal.toVar(), snow = smoothstep(0.55, 0.7, albedo.y).toVar(), wet = smoothstep(0.42, 0.02, height.sub(level.mul(0.4))).mul(smoothstep(400, 60, far)).toVar();
        const green: N = smoothstep(0.02, 0.09, albedo.y.sub(albedo.z.mul(1.3))).mul(smoothstep(0.02, -0.02, albedo.x.sub(albedo.y))).toVar();
        // Further off the crowns of a wood, or the lie of a meadow: a grain of about ten metres where something grows.
        If(green.greaterThan(0.02).and(wide.lessThan(7)), () => {
          const crowns = lattice('tide', vRel, 4).mul(smoothstep(7, 2, wide)).mul(green).toVar(), trees = smoothstep(0.105, 0.085, albedo.y).toVar(), wood = trees.mul(smoothstep(40, 300, far)).toVar();
          n.subAssign(crowns.xyz.mul(wood.mul(0.5).add(0.04)));
          n.assign(normalize(n));
          albedo.mulAssign(mix(vec3(1), vec3(1.25, 1.02, 0.7), clamp(crowns.w.mul(0.9), -0.8, 1)).mul(crowns.w.mul(wood.mul(0.95).add(0.16)).add(1)).max(0.2));
          // Between the trees that stand here it is dim; further off the picture is of their crowns.
          albedo.mulAssign(trees.mul(smoothstep(700, 250, far)).mul(-0.35).add(1));
        });
        If((far.lessThan(420) as N).and(wide.lessThan(0.4)), () => {
          const lean = dot(n, unit).oneMinus().toVar(), hard = mix(0.35, 1.3, smoothstep(0.03, 0.2, lean)).mul(wet.mul(0.85).oneMinus()).mul(snow.mul(0.6).oneMinus()).toVar();
          const a = lattice('grain', vRel).mul(smoothstep(0.4, 0.1, wide)).toVar();
          const b = vec4(0).toVar();
          If(wide.lessThan(0.085), () => { b.assign(lattice('grit', vRel).mul(smoothstep(0.085, 0.025, wide))); });
          const c = vec4(0).toVar();
          If(wide.lessThan(0.02), () => { c.assign(lattice('dust', vRel).mul(smoothstep(0.02, 0.006, wide))); });
          // Blades and stalks where something grows: darker between them, and their tips catch the light.
          n.subAssign(a.xyz.mul(0.22).add(b.xyz.mul(0.2)).add(c.xyz.mul(0.22)).mul(mix(hard, 0.9, green)));
          n.assign(normalize(n));
          albedo.mulAssign(a.w.mul(0.3).add(b.w.mul(0.34)).add(c.w.mul(0.4)).mul(mix(hard.max(0.55).min(1), 1.9, green)).add(1).max(0.25));
        });
        albedo.mulAssign(wet.mul(-0.55).add(1));
        const facing = max(dot(n, view.sun), 0), open = dot(n, unit).mul(0.5).add(0.5);
        const from = sunlight.mul(facing).div(Math.PI).add(skylight.mul(open)).add(sunlight.mul(max(sunUp, 0)).mul(albedo).mul(open.oneMinus()).div(Math.PI));
        colour.assign(albedo.mul(from));
        If(wet.greaterThan(0.01), () => {
          const f = float(0.025).add(fifth(max(dot(dir, n).negate(), 0).oneMinus()).mul(0.7)).mul(wet).mul(wet);
          colour.assign(mix(colour, mirror(normalize(mix(n, unit, 0.7)), smoothstep(20000, 200000, far)), f).add(sunlight.mul(glint(normalize(mix(n, unit, 0.6)), float(0.012), 0.025)).mul(wet).mul(0.6)));
        });
      });

      If(sea.greaterThan(0), () => {
        const depth = max(level.sub(height), 0).toVar(), calm = smoothstep(0.1, 4, depth).mul(0.8).add(0.2);
        // From high up: breezes ruffle some of it and leave slicks between, so that the sun's path is no even sheet.
        const gust = float(0).toVar();
        If(far.greaterThan(150), () => {
          If(wide.lessThan(12000), () => { gust.addAssign(lattice('hilly', vRel, 14).w.mul(0.5).mul(smoothstep(12000, 3500, wide))); });
          If(wide.lessThan(6000), () => { gust.addAssign(lattice('cover', vRel).w.mul(0.42).mul(smoothstep(6000, 1500, wide))); });
          If(wide.lessThan(500), () => { gust.addAssign(lattice('dunes', vRel).w.mul(0.2).mul(smoothstep(500, 120, wide))); });
        });
        const uneven = tideUneven.toVar();
        If(far.greaterThanEqual(900), () => { uneven.assign(lattice('tide', vRel).w); });
        If(wide.lessThan(2.5), () => { uneven.addAssign(lattice('tide', vRel, 5).w.mul(smoothstep(2.5, 0.6, wide)).mul(0.4)); });
        const w = parts.waves.normal(vRel, unit, wide, calm.mul(mix(1, exp(gust.mul(1.1)), smoothstep(150, 1500, far))), uneven), n = w.normal.toVar();
        const rough = w.rough.mul(exp(gust.mul(1.5).mul(smoothstep(300, 5000, far)))).toVar();
        // Ripples of a hand's width, blown over the waves.
        If(wide.lessThan(0.12), () => {
          const i = latticeIndex('froth'), q = bases.parts.element(i).xyz.add(vRel.mul(FREQUENCY[i * 3])), ripple = (k: number, x: number, y: number): N => {
            const p = q.mul(k).add(vec3(view.time.mul(x), view.time.mul(y), view.time.mul(-x))).toVar(), whole = floor(p);
            return noiseAt(whole.add(512), p.sub(whole)).xyz;
          };
          n.assign(normalize(n.add(ripple(1, 0.5, 0.3).mul(0.045).add(ripple(3, -0.7, 0.9).mul(0.04)).mul(smoothstep(0.12, 0.02, wide)).mul(calm))));
        });
        const face = max(dot(dir, n).negate(), 0.02).toVar(), fresnel = float(0.02).add(fifth(face.oneMinus()).mul(0.98).div(rough.mul(55).add(1))).toVar();
        // The bottom seen through the water, and what the water itself sends back.
        const lost = exp(vec3(0.42, 0.075, 0.06).mul(depth).mul(1.9).negate()).toVar();
        const light = sunlight.mul(max(sunUp, 0)).div(Math.PI).add(skylight).toVar();
        const under = albedo.mul(lost).add(vec3(0.0016, 0.0105, 0.0215).mul(lost.oneMinus())).mul(light);
        // From orbit a small bright core in a wide warm gleam.
        const high = smoothstep(3, 60, view.alt).toVar(), path = glint(n, rough.mul(mix(1.7, 0.3, high)).add(0.001), 0.02).mul(mix(1, 0.8, high)).mul(mix(vec3(1), vec3(1, 0.9, 0.74), high)).add(glint(n, rough.mul(0.95).add(0.001), 0.02).mul(high).mul(0.2).mul(vec3(1, 0.84, 0.6)));
        const water = under.mul(fresnel.oneMinus()).add(mirror(n, smoothstep(20000, 200000, far)).mul(fresnel)).add(sunlight.mul(path)).toVar();
        // Froth: at the edge, along each crest as it breaks, and what it leaves behind. From afar a pale hem.
        If(depth.lessThan(3).and(far.lessThan(30000)), () => {
          const crest = max(tidePhase.sin().mul(0.5).add(0.5), 0), breaking = pow(crest, 7).mul(smoothstep(1.7, 0.7, depth)).mul(smoothstep(0.05, 0.3, depth));
          const edge = smoothstep(0.16, 0.01, depth), left = pow(max(tidePhase.add(1.1).sin().mul(0.5).add(0.5), 0), 3).mul(smoothstep(1.1, 0.2, depth)).mul(0.55);
          const amount = clamp(max(max(breaking.mul(1.1), edge.mul(0.85)), left), 0, 1).mul(tideNear).toVar(), i = latticeIndex('froth');
          const close = float(0).toVar();
          If(wide.lessThan(0.5), () => { close.assign(froth(bases.cells.element(i).xyz, bases.parts.element(i).xyz, vRel, amount, view.time)); });
          const f = mix(amount.mul(0.55), close, smoothstep(0.5, 0.12, wide)).add(smoothstep(1.6, 0.1, depth).mul(tideNear.oneMinus()).mul(0.3).mul(smoothstep(12000, 3000, far)));
          water.assign(mix(water, light.mul(0.82), clamp(f, 0, 1)));
        });
        colour.assign(mix(colour, water, sea));
      });
      // In a town at night the light of its lamps hangs in the air.
      colour.addAssign(albedo.mul(vec3(1, 0.62, 0.34)).mul(view.town.mul(view.lamps).mul(0.12)));
      // Lamps come on as the sun goes: warm, some of them white.
      const lamps = paint.w.mul(paint.w).mul(smoothstep(0.06, -0.06, sunUp)).toVar(), tone = fract(paint.x.mul(37).add(paint.y.mul(91)));
      // Fainter from over the roofs than from the street; from orbit a whole town is one light.
      const height0 = view.alt.sub(view.ground.mul(0.001)), strong = mix(1, 0.7, smoothstep(0.5, 4, height0)).mul(smoothstep(15, 300, height0).mul(17).add(1));
      colour.addAssign(mix(vec3(1, 0.5, 0.19), vec3(1, 0.8, 0.58), tone).mul(lamps).mul(view.lamps).mul(strong));
      return vec4(colour.mul(vLeft).add(vLight).add(townHaze(view, far)), far.mul(0.001));
    })();
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
