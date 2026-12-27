/** What the buildings stand on, as one mesh, and the light of the lamps that stand there, as another. */
import * as T from 'three/webgpu';
import { attribute, cameraWorldMatrix, cameraPosition, Fn, mix, smoothstep, uniform, vec3, vec4, vertexColor } from 'three/tsl';
import type { Lot } from '../../../src/experimental/buildings/district';
import { tone, type Parts } from '../../../src/experimental/buildings/parcel';

export type Lamp = [number, number, number];
/** This colour shines, at night too. */
export const LAMP = 0xffe2a0;

/** The shadow map asks for a normal, and these meshes have none: take each face's own. */
export const facets = <M extends T.Material>(m: M): M => Object.assign(m, { flatShading: true });
const shining = new Set([1, 0.74, 0.84, 0.65, 0.51, 1.16].map((k) => tone(LAMP, k)));
/** Every painted face as one mesh. Dusk keeps the colours and takes the light away. */
export function groundMesh(m: Parts, night: boolean, shade: T.Node<'vec3'>) {
  let corners = 0;
  for (const f of m.faces) corners += (f.p.length - 2) * 3;
  const pos = new Float32Array(corners * 3),
    rgb = new Uint8Array(corners * 4),
    c = new T.Color(),
    dim = night ? [0.27, 0.25, 0.42] : [1, 1, 1];
  let at = 0;
  for (const f of m.faces) {
    const lit = shining.has(f.color);
    c.setHex(lit ? LAMP : f.color);
    const r = Math.round(255 * Math.sqrt(c.r * (lit ? 1 : dim[0]))),
      g = Math.round(255 * Math.sqrt(c.g * (lit ? 1 : dim[1]))),
      b = Math.round(255 * Math.sqrt(c.b * (lit ? 1 : dim[2])));
    for (let j = 2; j < f.p.length; j++)
      for (let k = 0; k < 3; k++) {
        const p = f.p[k === 0 ? 0 : j - 2 + k];
        pos.set(p, at * 3);
        rgb[at * 4] = r;
        rgb[at * 4 + 1] = g;
        rgb[at * 4 + 2] = b;
        rgb[at * 4 + 3] = 255;
        at++;
      }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  // Square roots, so that eight bits are enough in the dark.
  g.setAttribute('color', new T.BufferAttribute(rgb, 4, true));
  const mat = facets(new T.MeshBasicNodeMaterial({ side: T.DoubleSide }));
  const paint = vertexColor().rgb;
  mat.colorNode = paint.mul(paint).mul(shade);
  const mesh = new T.Mesh(g, mat);
  mesh.receiveShadow = mesh.castShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** A soft dark edge under every wall, where the sky cannot reach. */
export function contactShade(lots: readonly Lot[], night: boolean) {
  const pos: number[] = [],
    dark: number[] = [],
    index: number[] = [],
    wide = 2.6;
  for (const { building, x, y = 0, z, turn = 0 } of lots)
    for (const { min, max } of building.floors) {
      const cs = Math.cos(turn),
        sn = Math.sin(turn),
        base = pos.length / 3;
      const spot = (a: number, b: number, k: number) => {
        pos.push(x + cs * a + sn * b, y + 0.035, z + cs * b - sn * a);
        dark.push(k);
      };
      for (const [out, k] of [
        [0, 1],
        [wide * 0.36, 0.42],
        [wide, 0],
      ]) {
        spot(min[0] - out, max[2] + out, k);
        spot(max[0] + out, max[2] + out, k);
        spot(max[0] + out, min[2] - out, k);
        spot(min[0] - out, min[2] - out, k);
      }
      for (let ring = 0; ring < 2; ring++)
        for (let i = 0; i < 4; i++) {
          const a = base + ring * 4 + i,
            b = base + ring * 4 + ((i + 1) % 4);
          index.push(a, b, b + 4, a, b + 4, a + 4);
        }
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('dark', new T.Float32BufferAttribute(dark, 1));
  g.setIndex(index);
  const mat = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide });
  mat.colorNode = vec3(0.03, 0.04, 0.09);
  mat.opacityNode = attribute<'float'>('dark', 'float').mul(night ? 0.62 : 0.42);
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  const mesh = new T.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

/** The glow in the air round each lamp and the pool on the ground below it, in one draw. No light is added. */
export function lampLight(lamps: readonly Lamp[]) {
  const at: number[] = [],
    corner: number[] = [],
    index: number[] = [];
  for (const [x, y, z] of lamps)
    for (const pool of [0, 1]) {
      const base = at.length / 4;
      if (pool && y < 3) continue;
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        at.push(x, y, z, pool);
        corner.push(u, v);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(new Float32Array((at.length / 4) * 3), 3));
  g.setAttribute('lamp', new T.Float32BufferAttribute(at, 4));
  g.setAttribute('corner', new T.Float32BufferAttribute(corner, 2));
  g.setIndex(index);
  const mat = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    fog: false,
  });
  const lamp = attribute<'vec4'>('lamp', 'vec4'),
    c = attribute<'vec2'>('corner', 'vec2'),
    on = uniform(1);
  mat.positionNode = Fn(() => {
    const far = cameraPosition.sub(lamp.xyz).length(),
      size = far.mul(0.006).add(1.15).min(3.4);
    // A little towards the eye, clear of the lamp's own glass.
    const halo = lamp.xyz
      .add(cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.mul(c.x.mul(size)))
      .add(cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz.mul(c.y.mul(size)))
      .add(cameraPosition.sub(lamp.xyz).normalize().mul(0.5));
    const pool = vec3(lamp.x.add(c.x.mul(6.4)), 0.07, lamp.z.add(c.y.mul(6.4)));
    return mix(halo, pool, lamp.w);
  })();
  mat.colorNode = Fn(() => {
    const d = c.length().oneMinus().max(0).toVar();
    const halo = d.pow(3.2).mul(0.85).add(smoothstep(0.86, 1, d).mul(0.8)),
      pool = d.mul(d).mul(0.34);
    return vec3(1, 0.62, 0.27).mul(mix(halo, pool, lamp.w)).mul(on);
  })();
  const mesh = new T.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}
