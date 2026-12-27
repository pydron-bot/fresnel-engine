/**
 * How a flock is drawn: one draw for all of them, each a few triangles whose wings beat or whose tail swings in the vertex
 * shader. What is smaller than a pixel is drawn a pixel large and that much fainter, so that a far flock is smoke and
 * never flickers.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
// (Whole numbers and pointers go through these too, which their types leave out.)
const {
  abs, attribute, pow, cameraPosition, cameraProjectionMatrix, clamp, cos, cross, dot, exp, float, Fn, length, max, min, mix, normalize, positionGeometry,
  reflect, screenSize, select, sin, smoothstep, varying, vec3, vec4,
} = TSL as N;

/** What the drawing reads from the flock: how long ago the step was that is shown, the time, and their size. */
export interface FlockUniforms { back: N; time: N; size: N; tint: N; haze: N; thin: N }

function geometry(position: number[], index: number[], extra: Record<string, [number[], number]>, buffers: { place: THREE.InstancedBufferAttribute; way: THREE.InstancedBufferAttribute }, count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  for (const [name, [data, size]] of Object.entries(extra)) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  g.setIndex(index);
  g.setAttribute('aPlace', buffers.place);
  g.setAttribute('aWay', buffers.way);
  g.instanceCount = count;
  // They are everywhere: never left out for where the mesh stands.
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
}

/** A starling, 1 m from wing tip to wing tip: x to its right, y up, z ahead. Six triangles. */
export function birdGeometry(buffers: { place: THREE.InstancedBufferAttribute; way: THREE.InstancedBufferAttribute }, count: number): THREE.InstancedBufferGeometry {
  // Body and tail flat, and once upright to be seen from the side; a wing: shoulder, wrist, tip, and where it ends at the body.
  const p = [0, 0, 0.3, 0.085, 0, -0.3, -0.085, 0, -0.3, 0, 0.055, 0.02, 0, -0.06, 0.06, 0, 0, -0.26,
    0.03, 0, 0.13, 0.25, 0, 0.12, 0.5, 0, -0.12, 0.03, 0, -0.1, -0.03, 0, 0.13, -0.25, 0, 0.12, -0.5, 0, -0.12, -0.03, 0, -0.1];
  return geometry(p, [0, 1, 2, 3, 4, 5, 6, 7, 9, 7, 8, 9, 10, 13, 11, 11, 13, 12], {}, buffers, count);
}

/** A sardine 1 m long: twenty triangles, with a normal and how far down its flank each corner is. */
export function fishGeometry(buffers: { place: THREE.InstancedBufferAttribute; way: THREE.InstancedBufferAttribute }, count: number): THREE.InstancedBufferGeometry {
  const p: number[] = [0, 0, 0.5], n: number[] = [0, 0, 1], index: number[] = [];
  for (const [z, up, wide] of [[0.27, 0.085, 0.045], [-0.05, 0.1, 0.05], [-0.33, 0.035, 0.018]]) for (const [x, y] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    p.push(x * wide, y * up, z);
    n.push(x * 0.95, y * 0.8, 0.1);
  }
  for (let k = 0; k < 4; k++) {
    const m = (k + 1) % 4;
    index.push(0, 1 + k, 1 + m);
    for (const r of [1, 5]) index.push(r + k, r + 4 + k, r + m, r + m, r + 4 + k, r + 4 + m);
  }
  // The tail, upright.
  const t = p.length / 3;
  p.push(0, 0, -0.3, 0, 0.12, -0.5, 0, 0, -0.42, 0, -0.12, -0.5);
  for (let k = 0; k < 4; k++) n.push(1, 0, 0);
  index.push(t, t + 1, t + 2, t, t + 2, t + 3);
  return geometry(p, index, { aNormal: [n, 3] }, buffers, count);
}

/** Where they look and lean, as drawn: ahead, right and up of each, and how far it is in a wave (0 to 1). */
function pose(u: FlockUniforms, roll: number): { at: N; ahead: N; right: N; up: N; wave: N; speed: N } {
  const place: N = attribute('aPlace', 'vec4'), way: N = attribute('aWay', 'vec4'), speed: N = length(way.xyz).toVar(), ahead: N = way.xyz.div(max(speed, 1e-4)).toVar();
  const flat: N = normalize(vec3(ahead.z.negate(), 0, ahead.x)).toVar(), above: N = cross(flat, ahead).toVar(), wave: N = sin(max(0, way.w).mul(Math.PI)).toVar(), lean: N = place.w.add(wave.mul(roll)).toVar(), c: N = cos(lean).toVar(), s: N = sin(lean).toVar();
  return { at: place.xyz.sub(way.xyz.mul(u.back)).toVar(), ahead, right: flat.mul(c).sub(above.mul(s)).toVar(), up: above.mul(c).add(flat.mul(s)).toVar(), wave, speed };
}

/** Metres a pixel covers that far from the eye. */
const pixelAt = (far: N): N => far.mul(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y));

/** Dark against the sky. `mirror`: as seen in still water that high, laid on it so that what stands in the water covers it. */
export function birdMaterial(u: FlockUniforms, mirror?: N): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const ink: N = varying(float(0), 'vFlockInk'), far: N = varying(float(0), 'vFlockFar');
  m.positionNode = Fn(() => {
    const { at, ahead, right, up, wave, speed } = pose(u, 1.25), g: N = positionGeometry, own: N = attribute('aPlace', 'vec4').w;
    const eye: N = (mirror ? vec3(cameraPosition.x, (mirror as N).mul(2).sub(cameraPosition.y), cameraPosition.z) : cameraPosition) as N, d: N = length(at.sub(eye)).toVar();
    // Sitting birds fold their wings. Flying, they beat them, now and then holding still.
    const sits: N = float(1).sub(smoothstep(0.05, 1.5, speed)).toVar(), id: N = at.x.mul(0).add((attribute('aSeed', 'float') as N)).toVar();
    const beat: N = u.time.mul(id.mul(9).add(62)).add(id.mul(700)).toVar(), rest: N = smoothstep(-0.55, -0.15, sin(u.time.mul(id.mul(2).add(2.2)).add(id.mul(90)))).toVar();
    const wing: N = abs(g.x).toVar(), lift: N = wing.mul(sin(beat.sub(wing.mul(1.5))).mul(0.95).mul(rest).add(0.12)).mul(float(1).sub(sits)).toVar();
    // Never smaller than about a pixel and a half: that much fainter instead.
    const px: N = pixelAt(d).toVar(), size: N = u.size.toVar(), big: N = max(size, px.mul(u.thin)).toVar();
    ink.assign(min(1, size.div(big).pow(2).mul(wave.mul(1.6).add(1))));
    far.assign(d);
    const local: N = vec3(g.x.mul(mix(1, 0.3, sits)), g.y.add(lift), g.z.sub(wing.mul(sits).mul(0.5))).mul(big).mul(wave.mul(0.25).add(1)).toVar();
    const p: N = at.add(right.mul(local.x)).add(up.mul(local.y)).add(ahead.mul(local.z)).add(own.mul(0)).toVar();
    if (!mirror) return p;
    const seen: N = vec3(p.x, (mirror as N).mul(2).sub(p.y), p.z).toVar(), e: N = cameraPosition, k: N = e.y.sub(mirror).div(max(1e-3, e.y.sub(seen.y))).toVar(), on: N = mix(e, seen, k).toVar();
    // Small waves pull it about, up and down more than sideways.
    const ripple: N = sin(on.z.mul(1.9).add(on.x.mul(0.6)).add(u.time.mul(1.7))).add(sin(on.z.mul(4.3).sub(on.x.mul(1.1)).sub(u.time.mul(2.3))).mul(0.6)).toVar(), loose: N = pixelAt(length(on.sub(e))).mul(3).toVar();
    return on.add(vec3(ripple.mul(loose).mul(0.7), 0.01, ripple.mul(loose).mul(2)));
  })() as N;
  m.colorNode = Fn(() => vec4(mix(u.tint, u.haze, float(1).sub(exp(far.mul(-0.0011)))), 1))() as N;
  m.opacityNode = (mirror ? ink.mul(0.55) : ink.mul(0.94)) as N;
  return m;
}

/** Silver under water: a flank is a mirror, dark or blinding by what it turns to. `water`: the colour of far water by direction. */
export function fishMaterial(u: FlockUniforms, water: (way: N) => N, bright: N): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  const normal: N = varying(vec3(0), 'vFishNormal'), at4: N = varying(vec3(0), 'vFishAt'), high: N = varying(float(0), 'vFishHigh');
  m.positionNode = Fn(() => {
    const { at, ahead, right, up, speed } = pose(u, 1.1), g: N = positionGeometry, id: N = attribute('aSeed', 'float'), size: N = u.size.mul(id.mul(0.3).add(0.85)).toVar();
    const tail: N = clamp(float(0.35).sub(g.z), 0, 1).toVar(), swing: N = sin(u.time.mul(speed.mul(3).add(9)).add(id.mul(60)).add(g.z.mul(5))).mul(tail.mul(tail)).mul(0.16).toVar();
    const n: N = attribute('aNormal', 'vec3');
    normal.assign(right.mul(n.x).add(up.mul(n.y)).add(ahead.mul(n.z.add(swing.mul(n.x).mul(2)))));
    high.assign(g.y.mul(10));
    const far: N = length(at.sub(cameraPosition)).toVar(), big: N = max(size, pixelAt(far).mul(3)).toVar();
    const p: N = at.add(right.mul(g.x.add(swing)).add(up.mul(g.y)).add(ahead.mul(g.z)).mul(big)).toVar();
    at4.assign(p);
    return p;
  })() as N;
  m.colorNode = Fn(() => {
    const to: N = at4.sub(cameraPosition).toVar(), far: N = length(to).toVar(), v: N = to.div(far).toVar(), n0: N = normalize(normal).toVar(), n: N = select(dot(n0, v).greaterThan(0), n0.negate(), n0).toVar();
    const r: N = reflect(v, n).toVar(), light: N = bright;
    const mirror: N = water(r).mul(1.35).add(light.mul(0.025)).add(light.mul(pow(smoothstep(0.18, 0.9, r.y), 2).mul(2.1))).toVar();
    // A dark back, a line along the flank, a pale belly.
    const back: N = smoothstep(0.35, 0.85, high).toVar(), body: N = mix(mirror, light.mul(vec3(0.05, 0.13, 0.16)).mul(n.y.mul(0.5).add(0.6)), back).add(light.mul(0.05).mul(float(1).sub(smoothstep(-0.8, -0.2, high))));
    return vec4(mix(water(v), body, exp(far.mul(u.haze.x.negate()))), 1);
  })() as N;
  return m;
}
