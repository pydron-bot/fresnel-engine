/** Where the fox sits: a mossy clearing against the light, or the same in snow; all drawn by shaders, no pictures. */
import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, cos, dot, float, floor, Fn, fract, instanceIndex, length, max, mix, mod, mx_noise_float, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, step, uniform, vec2, vec3, vec4, varyingProperty, cross,
} from 'three/tsl';
import { SeededRandom } from '../../../src/core/random';

type N<T extends string> = THREE.Node<T>;
type F = N<'float'>;
type V3 = N<'vec3'>;

/** From behind, over the fox's shoulder. */
export const SUN = new THREE.Vector3(-0.62, 0.62, -1).normalize();

export interface Place {
  /** 0 a late summer evening, 1 snow. */
  winter: { value: number };
  update(dt: number, wind: THREE.Vector3): void;
  readonly sun: THREE.DirectionalLight;
}

const hash2 = (p: N<'vec2'>, s: number): F => fract(sin(dot(p, vec2(127.1, 311.7)).add(s)).mul(43758.5453));

/** Out of focus lights: one soft disc in some of the cells of a grid. */
function discs(p: N<'vec2'>, seed: number, share: number): { on: F; hue: F } {
  const cell = floor(p), at = fract(p).sub(0.5), r = hash2(cell, seed), off = vec2(hash2(cell, seed + 7.1).sub(0.5), hash2(cell, seed + 13.7).sub(0.5)).mul(0.42), size = mix(0.13, 0.27, hash2(cell, seed + 23.3)), d = length(at.sub(off)).div(size);
  const disc = smoothstep(1, 0.86, d).mul(mix(0.72, 1, smoothstep(0.4, 0.95, d)));
  return { on: disc.mul(step(1 - share, r)).mul(mix(0.35, 1, hash2(cell, seed + 31.9))), hue: hash2(cell, seed + 41.3) };
}

export function makePlace(scene: THREE.Scene, small: boolean): Place {
  const winter = uniform(0), time = uniform(0), wind = uniform(new THREE.Vector3()), sunWay = vec3(SUN.x, SUN.y, SUN.z);

  // ---- The wood behind, far out of focus.
  const wood = Fn(() => {
    const d = normalize(positionWorld.sub(cameraPosition)).toVar(), a = atan(d.x, d.z.negate()).toVar(), e = d.y.toVar(), flat = normalize(vec3(d.x, 0.12, d.z)), g = max(dot(d, normalize(vec3(SUN.x, 0.34, SUN.z))), 0).toVar(), g2 = max(dot(flat, normalize(vec3(SUN.x, 0.12, SUN.z))), 0);
    const high = smoothstep(-0.1, 0.62, e);
    const summer = mix(vec3(0.052, 0.062, 0.022), vec3(0.03, 0.05, 0.03), high).add(vec3(0.3, 0.2, 0.05).mul(pow(g2, 3)).mul(smoothstep(-0.25, 0.12, e)).mul(mix(1, 0.6, high)));
    const snow = mix(vec3(0.34, 0.4, 0.5), vec3(0.16, 0.22, 0.32), high).add(vec3(0.4, 0.3, 0.22).mul(pow(g2, 3)).mul(smoothstep(-0.2, 0.1, e)));
    // Trunks, soft as shadows.
    const trunk = mx_noise_float(vec2(a.mul(5.2), e.mul(0.35))).mul(0.5).add(0.5), trunk2 = mx_noise_float(vec2(a.mul(12).add(9), e.mul(0.5))).mul(0.5).add(0.5), dark = mix(1, smoothstep(0.32, 0.62, trunk).mul(0.72).add(0.28).mul(smoothstep(0.25, 0.55, trunk2).mul(0.4).add(0.6)), smoothstep(-0.06, 0.05, e));
    let c = mix(summer, snow, winter).mul(dark).toVar() as unknown as V3;
    const sunny = vec3(1.0, 0.56, 0.17), leaf = vec3(0.4, 0.44, 0.1), cold = vec3(0.75, 0.86, 1);
    const p = vec2(a, e), over = smoothstep(-0.02, 0.1, e);
    const layers: [number, number, number, number][] = small ? [[6.5, 0.5, 0.42, 0.3], [11, 9.2, 0.5, 0.34]] : [[5, 0.5, 0.34, 0.24], [7.5, 5.5, 0.45, 0.3], [12, 9.2, 0.5, 0.36]];
    for (const [k, s, share, bright] of layers) {
      const q = p.mul(k).add(s), o = discs(q as unknown as N<'vec2'>, s, share);
      const tint = mix(mix(leaf, sunny, smoothstep(0.25, 0.8, o.hue.mul(0.5).add(g2.mul(0.6)))), cold, winter.mul(0.8));
      c = c.add(tint.mul(o.on).mul(bright).mul(pow(g2, 2).mul(1.9).add(0.1)).mul(over).mul(smoothstep(0.75, 0.3, e))) as unknown as V3;
    }
    // The low sun through the leaves.
    c = c.add(mix(vec3(1.5, 0.82, 0.3), vec3(1.1, 0.9, 0.75), winter).mul(pow(g, 14).mul(0.75).add(pow(g, 90).mul(1.6))).mul(over)) as unknown as V3;
    return vec4(c, 1);
  });
  const back = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  back.colorNode = wood();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), back);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // ---- The ground: moss and earth, or snow, lost in the distance.
  const ground = new THREE.MeshStandardNodeMaterial({ roughness: 1, transparent: true, depthWrite: true });
  const p = positionWorld.xz, n1 = mx_noise_float(p.mul(3.1)), n2 = mx_noise_float(p.mul(17)), n3 = mx_noise_float(p.mul(71));
  const moss = mix(vec3(0.05, 0.075, 0.018), vec3(0.11, 0.14, 0.03), n2.mul(0.6).add(n3.mul(0.5)).add(0.45).clamp(0, 1)), earth = mix(vec3(0.05, 0.034, 0.02), vec3(0.1, 0.066, 0.036), n3.mul(0.5).add(0.5)), snowy = vec3(0.72, 0.77, 0.86).mul(n1.mul(0.06).add(n3.mul(0.05)).add(0.95));
  ground.colorNode = mix(mix(earth, moss, smoothstep(-0.25, 0.2, n1.add(n2.mul(0.4)))), snowy, smoothstep(0, 0.4, winter.mul(1.4).sub(n1.mul(0.2).add(0.2))));
  ground.opacityNode = smoothstep(4.2, 1.1, length(p));
  const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(4.3, 48).rotateX(-Math.PI / 2), ground);
  floorMesh.receiveShadow = true;
  floorMesh.renderOrder = -5;
  scene.add(floorMesh);

  // ---- Grass, lit through from behind.
  const blades = small ? 2600 : 15_000, segments = small ? 2 : 4, random = new SeededRandom(5), spots = new Float32Array(blades * 4), looks = new Float32Array(blades * 4);
  for (let i = 0; i < blades; i++) {
    // Thicker near the middle, in tufts, and short where the fox sits.
    const r = 0.1 + 2.3 * Math.pow(random.next(), 0.8), a = random.next() * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, bare = Math.hypot((x - 0.02) / 0.2, (z - 0.01) / 0.24);
    const tuft = 0.5 + 0.5 * Math.sin(x * 9.1 + Math.sin(z * 7.3) * 2) * Math.sin(z * 8.7 + 1.3);
    spots.set([x, z, a * 7, (0.018 + 0.055 * tuft * random.next() + 0.022 * random.next()) * Math.min(1, Math.max(0.12, (bare - 0.75) * 1.1))], i * 4);
    looks.set([random.next(), random.next(), random.next(), 0.0016 + 0.0016 * random.next()], i * 4);
  }
  const blade = new THREE.InstancedBufferGeometry(), bp: number[] = [], bi: number[] = [];
  for (let i = 0; i < segments; i++) { bp.push(-1, i / segments, 0, 1, i / segments, 0); const a = i * 2; if (i < segments - 1) bi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else bi.push(a, a + 1, a + 2); }
  bp.push(0, 1, 0);
  blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  blade.setIndex(bi);
  blade.setAttribute('spot', new THREE.InstancedBufferAttribute(spots, 4));
  blade.setAttribute('look', new THREE.InstancedBufferAttribute(looks, 4));
  blade.instanceCount = blades;
  const grass = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide }), spot = attribute<'vec4'>('spot', 'vec4'), look = attribute<'vec4'>('look', 'vec4'), vGrass = varyingProperty('vec3', 'vGrass');
  grass.positionNode = Fn(() => {
    const t = positionGeometry.y, high = spot.w.mul(mix(1, 0.55, winter)), root = vec3(spot.x, 0, spot.y), way = vec3(cos(spot.z), 0, sin(spot.z)), side = vec3(sin(spot.z).negate(), 0, cos(spot.z));
    const sway = wind.mul(sin(time.mul(2.6).sub(root.x.mul(7)).add(look.x.mul(2))).mul(0.35).add(0.6)).mul(0.9);
    const bend = way.mul(look.y.mul(0.75).add(0.15)).add(sway).mul(high).mul(t.mul(t));
    vGrass.assign(vec3(t, look.x, look.z));
    return root.add(vec3(0, high.mul(t).mul(float(1).sub(t.mul(0.18))), 0)).add(bend).add(side.mul(positionGeometry.x).mul(look.w).mul(float(1).sub(t.mul(t).mul(0.75))));
  })();
  const green = mix(vec3(0.075, 0.115, 0.022), vec3(0.19, 0.2, 0.035), vGrass.y), dry = vec3(0.34, 0.24, 0.09), tip = mix(green, dry, step(0.8, vGrass.z).mul(0.8));
  grass.colorNode = mix(tip.mul(mix(0.2, 1.5, vGrass.x)), vec3(0.62, 0.68, 0.78).mul(mix(0.7, 1.05, vGrass.x)), smoothstep(0.1, 0.9, winter.mul(1.5).sub(float(1).sub(vGrass.x).mul(0.3))));
  const up = new Float32Array((segments * 2 + 1) * 3);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;
  blade.setAttribute('normal', new THREE.BufferAttribute(up, 3));
  (grass as unknown as { emissiveNode: THREE.Node }).emissiveNode = tip.mul(vec3(1.5, 1.1, 0.4)).mul(vGrass.x.mul(vGrass.x)).mul(float(1).sub(winter)).mul(0.9);
  const field = new THREE.Mesh(blade, grass);
  field.frustumCulled = false;
  field.receiveShadow = true;
  scene.add(field);

  // ---- Specks in the light: seeds in summer, flakes in winter.
  const specks = small ? 130 : 420, dots = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(specks * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random.next();
  dots.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  dots.setIndex([0, 1, 2, 1, 3, 2]);
  dots.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  dots.instanceCount = specks;
  const speck = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), seed = attribute<'vec4'>('seed', 'vec4'), vSpeck = varyingProperty('vec3', 'vSpeck');
  speck.positionNode = Fn(() => {
    const few = step(float(instanceIndex).div(specks), mix(0.3, 1, winter)), box = vec3(2.6, 1.5, 2.6);
    const drift = vec3(0.02, mix(0.012, -0.2, winter), 0.015).add(wind.mul(mix(0.16, 0.3, winter))).mul(time).add(vec3(sin(time.mul(0.6).add(seed.w.mul(30))), sin(time.mul(0.45).add(seed.z.mul(50))), cos(time.mul(0.5).add(seed.w.mul(70)))).mul(0.03));
    const at = mod(seed.xyz.mul(box).add(drift), box).sub(vec3(1.3, 0, 1.3)).toVar(), view = cameraPosition.sub(at), away = length(view), side = normalize(cross(vec3(0, 1, 0), view)), over = normalize(cross(view, side));
    const size = mix(0.0016, 0.0034, seed.w).mul(few).mul(mix(1, 0.8, winter)), blur = abs(away.sub(1.7)).mul(0.0032), whole = size.add(blur.mul(few));
    vSpeck.assign(vec3(positionGeometry.xy, pow(size.div(max(whole, 1e-5)), 1.5).mul(smoothstep(0.35, 0.7, away)).mul(smoothstep(0, 0.12, at.y)).mul(smoothstep(1.5, 1.2, at.y))));
    return at.add(side.mul(positionGeometry.x).add(over.mul(positionGeometry.y)).mul(whole));
  })();
  const toSun = pow(max(dot(normalize(positionWorld.sub(cameraPosition)), sunWay), 0), 3);
  speck.colorNode = mix(vec3(1.5, 0.95, 0.4).mul(toSun.mul(2.2).add(0.25)), vec3(0.75, 0.85, 1).mul(0.8), winter);
  speck.opacityNode = smoothstep(1, 0.55, length(vSpeck.xy)).mul(vSpeck.z);
  const air = new THREE.Mesh(dots, speck);
  air.frustumCulled = false;
  air.renderOrder = 5;
  scene.add(air);

  // ---- Light.
  const sun = new THREE.DirectionalLight(0xffc98a, 7.5), sky2 = new THREE.HemisphereLight(0xc9d6ff, 0x6a5630, 1.25), front = new THREE.DirectionalLight(0xfff1de, 1.15);
  sun.position.copy(SUN).multiplyScalar(4).add(new THREE.Vector3(0, 0.25, 0));
  sun.target.position.set(0, 0.25, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -0.62, right: 0.62, top: 0.62, bottom: -0.62, near: 2.4, far: 6 });
  sun.shadow.radius = small ? 3 : 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.002;
  front.position.set(1.1, 0.95, 1.7);
  scene.add(sun, sun.target, sky2, front);
  const warm = [new THREE.Color(0xffc98a), new THREE.Color(0xfff0dd)], over = [new THREE.Color(0xc9d6ff), new THREE.Color(0xd6e4ff)], under = [new THREE.Color(0x6a5630), new THREE.Color(0xb9c6da)];
  return {
    winter, sun,
    update(dt, w) {
      time.value += dt;
      wind.value.copy(w);
      const k = winter.value;
      sun.color.lerpColors(warm[0], warm[1], k);
      sun.intensity = 7.5 - 1.5 * k;
      sky2.color.lerpColors(over[0], over[1], k);
      sky2.groundColor.lerpColors(under[0], under[1], k);
      sky2.intensity = 1.25 + 0.75 * k;
    },
  };
}
