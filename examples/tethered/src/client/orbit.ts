import * as T from 'three/webgpu';
import {
  cameraPosition,
  dot,
  mix,
  normalLocal,
  normalWorld,
  positionLocal,
  positionWorld,
  smoothstep,
  texture,
  uv,
  vec3,
} from 'three/tsl';
import { Rng } from '../sim/rng.ts';
import { gasGiant } from './textures.ts';

const axis = new T.Vector3(0, 0, 1);
const giant = new T.Vector3(-1, 0.445, -0.79).normalize();

/** The ring plane is inclined to both the viewer and the sun. A single annulus carries all the bands. */
function ring(detailed: boolean) {
  const segments = detailed ? 128 : 64;
  const bands = detailed ? 48 : 22;
  const geometry = new T.RingGeometry(146, 238, segments, bands);
  const tint = new Float32Array(geometry.attributes.position.count * 4);
  const sand = new T.Color(0xeeba89),
    ice = new T.Color(0x99cfeb);
  for (let j = 0; j <= bands; j++) {
    const t = j / bands;
    const a =
      t < 0.04 || t > 0.96 || Math.abs(t - 0.61) < 0.04 || Math.abs(t - 0.81) < 0.015
        ? 0
        : (0.46 + 0.12 * Math.sin(47 * t) + 0.13 * Math.cos(163 * t)) * (t > 0.68 ? 0.62 : 1);
    const color = sand.clone().lerp(ice, t);
    for (let i = 0; i <= segments; i++) {
      const k = (j * (segments + 1) + i) * 4;
      const shadow = T.MathUtils.smoothstep(geometry.attributes.position.getX(k / 4), -209, 74);
      tint[k] = color.r * (0.19 + shadow);
      tint[k + 1] = color.g * (0.32 + shadow);
      tint[k + 2] = color.b * (0.5 + shadow);
      tint[k + 3] = a;
    }
  }
  geometry.setAttribute('color', new T.BufferAttribute(tint, 4));
  const material = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    fog: false,
  });
  material.forceSinglePass = true;
  const mesh = new T.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = -100;
  return mesh;
}

function giantMaterial() {
  const m = new T.MeshBasicNodeMaterial({ fog: false });
  const view = cameraPosition.sub(positionWorld).normalize();
  const edge = dot(normalWorld, view).clamp(0, 1).oneMinus();
  const lit = dot(normalLocal, vec3(0.84, 0.34, 0.33).normalize());
  const sunset = smoothstep(-0.22, 0.88, lit);
  const bands = texture(gasGiant(), uv()).rgb;
  const limb = mix(vec3(0.09, 0.31, 0.48), vec3(2.6, 1.24, 0.52), sunset);
  m.colorNode = bands
    .mul(sunset.mul(1.34).add(0.065))
    .add(vec3(0.018, 0.046, 0.102))
    .add(limb.mul(edge.pow(3.9)))
    .add(vec3(0.11, 0.28, 0.41).mul(edge.pow(1.8)));
  return m;
}

function firmament() {
  const material = new T.MeshBasicNodeMaterial({ side: T.BackSide, depthWrite: false, fog: false });
  const d = positionLocal.normalize();
  const twilight = smoothstep(-0.5, 0.8, d.x.negate().add(d.z.mul(0.29)));
  const horizon = mix(vec3(0.15, 0.36, 0.5), vec3(0.99, 0.4, 0.16), twilight);
  const upper = mix(vec3(0.036, 0.106, 0.215), vec3(0.006, 0.014, 0.047), smoothstep(0.1, 0.88, d.y));
  const glow = dot(d, vec3(giant.x, giant.y, giant.z)).clamp(0, 1);
  material.colorNode = mix(horizon, upper, smoothstep(-0.1, 0.43, d.y).pow(0.69)).add(
    vec3(0.45, 0.18, 0.08).mul(glow.pow(13)),
  );
  const sky = new T.Mesh(new T.SphereGeometry(790, 32, 20), material);
  sky.renderOrder = -1000;
  return sky;
}

/** Distant stars use one indexed mesh with no transparent sprite sorting. */
function stars(count: number) {
  const rng = new Rng(170);
  const vertices: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  const up = new T.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, Math.PI * 2),
      h = rng.range(0.16, 0.99),
      r = Math.sqrt(1 - h * h);
    const direction = new T.Vector3(Math.cos(a) * r, h, Math.sin(a) * r);
    const scale = rng.range(0.42, 1.05);
    const right = direction.clone().cross(up).normalize().multiplyScalar(scale);
    const vertical = right.clone().cross(direction);
    const c = new T.Color(rng.next() < 0.16 ? 0xffca8f : 0xc7eaff).multiplyScalar(rng.range(0.47, 1.4) * h);
    for (const offset of [right, vertical, right.clone().negate(), vertical.clone().negate()]) {
      vertices.push(...offset.addScaledVector(direction, 762).toArray());
      colors.push(c.r, c.g, c.b);
    }
    const n = i * 4;
    indices.push(n, n + 1, n + 2, n + 2, n + 3, n);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  const mesh = new T.Mesh(
    g,
    new T.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false, side: T.DoubleSide }),
  );
  mesh.renderOrder = -999;
  return mesh;
}

/** Camera-relative geometry avoids parallax and never enters the arena, even on Basin. */
export class OrbitalBackdrop {
  readonly group = new T.Group();
  private body: T.Mesh;
  constructor(detailed: boolean) {
    this.group.name = 'Cassius orbit';
    const pivot = new T.Group(),
      tilt = new T.Group();
    pivot.position.copy(giant).multiplyScalar(525);
    pivot.quaternion.setFromUnitVectors(axis, giant.clone().negate());
    tilt.rotation.set(0.23, 0, 0.28, 'ZXY');
    const body = (this.body = new T.Mesh(
      new T.SphereGeometry(125, detailed ? 80 : 48, detailed ? 56 : 28),
      giantMaterial(),
    ));
    tilt.add(body, ring(detailed));
    pivot.add(tilt);
    this.group.add(firmament(), pivot);
    if (detailed) {
      this.group.add(stars(720));
      const moon = new T.Mesh(new T.SphereGeometry(51, 40, 24), body.material);
      moon.position.set(510, 188, 221);
      moon.quaternion.setFromUnitVectors(axis, moon.position.clone().normalize().negate());
      moon.rotateZ(2.7);
      this.group.add(moon);
    }
    this.group.traverse((o) => {
      o.userData.noAO = true;
    });
  }
  update(camera: T.Camera, time: number) {
    this.group.position.copy(camera.position);
    this.body.rotation.y = time * 0.003;
  }
  dispose() {
    this.group.removeFromParent();
    const materials = new Set<T.Material>();
    this.group.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        materials.add(o.material);
      }
    });
    for (const m of materials) m.dispose();
  }
}
