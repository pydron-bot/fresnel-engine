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
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import { Rng } from '../sim/rng.ts';
import { gasGiant } from './textures.ts';

export type SceneMood = 'twilight' | 'dust' | 'storm';

const MOOD_PALETTES: Record<SceneMood, {
  horizonA: number;
  horizonB: number;
  upperA: number;
  upperB: number;
  glow: number;
  giantScale: number;
  starsOpacity: number;
}> = {
  twilight: {
    horizonA: 0x1e405e,
    horizonB: 0x8f563e,
    upperA: 0x09192e,
    upperB: 0x03060f,
    glow: 0x3b2416,
    giantScale: 0.86,
    starsOpacity: 0.88,
  },
  dust: {
    horizonA: 0x4f4036,
    horizonB: 0x8f6647,
    upperA: 0x241d19,
    upperB: 0x0e0c0b,
    glow: 0x4a311e,
    giantScale: 0.72,
    starsOpacity: 0.25,
  },
  storm: {
    horizonA: 0x213142,
    horizonB: 0x3b536b,
    upperA: 0x0b1521,
    upperB: 0x050a11,
    glow: 0x1b2c3d,
    giantScale: 0.58,
    starsOpacity: 0.06,
  },
};

const NIGHT_PALETTES: Record<SceneMood, {
  horizonA: number;
  horizonB: number;
  upperA: number;
  upperB: number;
  glow: number;
  giantScale: number;
  starsOpacity: number;
}> = {
  twilight: {
    horizonA: 0x0a1829,
    horizonB: 0x2b2c3d,
    upperA: 0x030710,
    upperB: 0x010205,
    glow: 0x111926,
    giantScale: 0.44,
    starsOpacity: 1.0,
  },
  dust: {
    horizonA: 0x1a1715,
    horizonB: 0x382820,
    upperA: 0x090809,
    upperB: 0x030304,
    glow: 0x1c140e,
    giantScale: 0.36,
    starsOpacity: 0.35,
  },
  storm: {
    horizonA: 0x0c1622,
    horizonB: 0x192838,
    upperA: 0x04080e,
    upperB: 0x020408,
    glow: 0x0c1520,
    giantScale: 0.32,
    starsOpacity: 0.04,
  },
};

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

type ColorUniform = ReturnType<typeof uniform<'color'>>;

function giantMaterial(uTint: ColorUniform) {
  const m = new T.MeshBasicNodeMaterial({ fog: false });
  const view = cameraPosition.sub(positionWorld).normalize();
  const edge = dot(normalWorld, view).clamp(0, 1).oneMinus();
  const lit = dot(normalLocal, vec3(0.84, 0.34, 0.33).normalize());
  const sunset = smoothstep(-0.22, 0.88, lit);
  const bands = texture(gasGiant(), uv()).rgb;
  const limb = mix(vec3(0.08, 0.27, 0.44), vec3(1.55, 0.92, 0.56), sunset);
  m.colorNode = bands
    .mul(sunset.mul(1.08).add(0.06))
    .add(vec3(0.015, 0.040, 0.090))
    .add(limb.mul(edge.pow(3.9)))
    .add(vec3(0.09, 0.23, 0.36).mul(edge.pow(1.9)))
    .mul(uTint);
  return m;
}

function firmament(
  uHorizonA: ColorUniform,
  uHorizonB: ColorUniform,
  uUpperA: ColorUniform,
  uUpperB: ColorUniform,
  uGlow: ColorUniform,
) {
  const material = new T.MeshBasicNodeMaterial({ side: T.BackSide, depthWrite: false, fog: false });
  const d = positionLocal.normalize();
  const twilight = smoothstep(-0.5, 0.8, d.x.negate().add(d.z.mul(0.29)));
  const horizon = mix(uHorizonA, uHorizonB, twilight);
  const upper = mix(uUpperA, uUpperB, smoothstep(0.1, 0.88, d.y));
  const glow = dot(d, vec3(giant.x, giant.y, giant.z)).clamp(0, 1);
  material.colorNode = mix(horizon, upper, smoothstep(-0.1, 0.43, d.y).pow(0.69)).add(
    uGlow.mul(glow.pow(13)),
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
  private starMat: T.MeshBasicMaterial | null = null;
  private readonly uHorizonA = uniform(new T.Color(MOOD_PALETTES.twilight.horizonA));
  private readonly uHorizonB = uniform(new T.Color(MOOD_PALETTES.twilight.horizonB));
  private readonly uUpperA = uniform(new T.Color(MOOD_PALETTES.twilight.upperA));
  private readonly uUpperB = uniform(new T.Color(MOOD_PALETTES.twilight.upperB));
  private readonly uGlow = uniform(new T.Color(MOOD_PALETTES.twilight.glow));
  private readonly uGiantTint = uniform(new T.Color(1, 1, 1));

  constructor(detailed: boolean, mood: SceneMood = 'twilight', night = false) {
    this.group.name = 'Cassius orbit';
    const pivot = new T.Group(),
      tilt = new T.Group();
    pivot.position.copy(giant).multiplyScalar(525);
    pivot.quaternion.setFromUnitVectors(axis, giant.clone().negate());
    tilt.rotation.set(0.23, 0, 0.28, 'ZXY');
    const body = (this.body = new T.Mesh(
      new T.SphereGeometry(125, detailed ? 80 : 48, detailed ? 56 : 28),
      giantMaterial(this.uGiantTint),
    ));
    tilt.add(body, ring(detailed));
    pivot.add(tilt);
    this.group.add(firmament(this.uHorizonA, this.uHorizonB, this.uUpperA, this.uUpperB, this.uGlow), pivot);
    if (detailed) {
      const s = stars(720);
      this.starMat = s.material as T.MeshBasicMaterial;
      this.starMat.transparent = true;
      this.group.add(s);
      const moon = new T.Mesh(new T.SphereGeometry(51, 40, 24), body.material);
      moon.position.set(510, 188, 221);
      moon.quaternion.setFromUnitVectors(axis, moon.position.clone().normalize().negate());
      moon.rotateZ(2.7);
      this.group.add(moon);
    }
    this.setMood(mood, night);
  }
  setMood(mood: SceneMood, night = false): void {
    const p = (night ? NIGHT_PALETTES : MOOD_PALETTES)[mood];
    this.uHorizonA.value.setHex(p.horizonA);
    this.uHorizonB.value.setHex(p.horizonB);
    this.uUpperA.value.setHex(p.upperA);
    this.uUpperB.value.setHex(p.upperB);
    this.uGlow.value.setHex(p.glow);
    this.uGiantTint.value.setScalar(p.giantScale);
    if (this.starMat) this.starMat.opacity = p.starsOpacity;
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
