/** The air, the light and the water of the buildings page. All of it is made here, in code. */
import * as T from 'three/webgpu';
import {
  cameraPosition,
  dot,
  float,
  Fn,
  mix,
  positionLocal,
  positionWorld,
  reflector,
  screenUV,
  shadow,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { sample } from '../../../src/experimental/buildings/layout';

/** 1 below `low`, 0 above `high`: a smoothstep whose edges stand the other way round has no defined result. */
const fall = (high: number, low: number, x: any) => float(1).sub(smoothstep(low, high, x)); // eslint-disable-line @typescript-eslint/no-explicit-any

/** One picture of soft noise that repeats: clouds and ripples both read it. */
function noisePicture(side = 256) {
  const data = new Uint8Array(side * side * 4);
  const octave = (x: number, y: number, n: number, slot: number) => {
    const u = (x / side) * n,
      v = (y / side) * n,
      i = Math.floor(u),
      j = Math.floor(v);
    const ease = (t: number) => t * t * (3 - 2 * t),
      a = ease(u - i),
      b = ease(v - j);
    const at = (p: number, q: number) => sample(slot, (p % n) + (q % n) * n);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * a,
      low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * a;
    return top + (low - top) * b;
  };
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++)
      for (let c = 0; c < 2; c++) {
        let sum = 0,
          k = 0.5;
        for (let o = 0; o < 5; o++, k *= 0.55) sum += k * octave(x, y, 4 << o, 91 + o * 7 + c * 131);
        data[(y * side + x) * 4 + c] = Math.max(0, Math.min(255, (sum / 1.055) * 255));
      }
  const t = new T.DataTexture(data, side, side);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.magFilter = T.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Colours at noon and at dusk, linear light when used. */
const noon = {
  top: 0x2f78bd,
  middle: 0x7fb9de,
  low: 0xdcebea,
  glow: 0xfff1cf,
  cloud: 0xffffff,
  shade: 0xa9c0d2,
  sun: [-0.52, 0.62, 0.58],
  haze: 0xc6dde4,
  deep: 0x134a5c,
  strength: 0.22,
};
const dusk: typeof noon = {
  top: 0x101a3f,
  middle: 0x4c4680,
  low: 0xe0776a,
  glow: 0xffb066,
  cloud: 0xff9d84,
  shade: 0x3a3866,
  sun: [-0.62, 0.035, -0.78],
  haze: 0x8d6484,
  deep: 0x0b1830,
  strength: 1,
};
export const isDark = (hour: number) => hour >= 18 || hour < 7;

export function air(small: boolean) {
  const noise = noisePicture();
  const color = () => uniform(new T.Color());
  const u = {
    top: color(),
    middle: color(),
    low: color(),
    glow: color(),
    cloud: color(),
    shade: color(),
    deep: color(),
    haze: color(),
    sun: uniform(new T.Vector3(0, 1, 0)),
    strength: uniform(0),
    stars: uniform(0),
    time: uniform(0),
  };
  /** What the sky looks like that way. The water reads it too, where nothing stands in front of it. */
  const look = Fn(([way]: [T.Node<'vec3'>]) => {
    const d = way.normalize().toVar(),
      up = d.y.max(0).toVar();
    const base = mix(
      mix(u.low, u.middle, smoothstep(0, 0.2, up)),
      u.top,
      smoothstep(0.14, 0.72, up),
    ).toVar();
    const near = dot(d, u.sun).max(0).toVar();
    // The low sun warms one side of the sky and leaves the other blue.
    base.assign(mix(base, u.glow, near.pow(5).mul(0.55).mul(u.strength).mul(fall(0.5, 0, up))));
    base.addAssign(u.glow.mul(near.pow(1400).mul(0.9).add(near.pow(90).mul(0.2)).add(near.pow(14).mul(0.1))).mul(u.strength.mul(0.7).add(0.3)));
    // Two layers of cloud on a high flat ceiling, thinner towards the horizon.
    const plane = d.xz.div(up.add(0.09)).toVar();
    const broad = texture(noise, plane.mul(0.055).add(vec2(u.time.mul(0.0011), 0.31))).r,
      fine = texture(noise, plane.mul(vec2(0.19, 0.31)).add(vec2(u.time.mul(0.0019), 0))).g;
    const body = smoothstep(0.52, 0.8, broad.mul(0.72).add(fine.mul(0.36))).mul(smoothstep(0.02, 0.2, up)).toVar();
    const lit = mix(u.shade, u.cloud, fall(0.62, 0.3, fine).mul(0.55).add(near.pow(3).mul(0.6)).clamp(0, 1));
    base.assign(mix(base, lit, body.mul(0.72)));
    // Stars, where the sky is dark enough.
    const cell = d.xz.div(up.add(0.35)).mul(120).toVar();
    const pick = dot(cell.floor(), vec2(12.9898, 78.233)).sin().mul(43758.5453).fract();
    const spot = fall(0.32, 0.02, cell.fract().sub(0.5).length());
    base.addAssign(
      vec3(0.85, 0.9, 1).mul(
        spot
          .mul(smoothstep(0.986, 1, pick))
          .mul(smoothstep(0.24, 0.6, up))
          .mul(body.oneMinus())
          .mul(u.stars),
      ),
    );
    return base;
  });
  const dome = new T.Mesh(
    new T.SphereGeometry(1500, 32, 24),
    new T.MeshBasicNodeMaterial({ side: T.BackSide, depthWrite: false, fog: false }),
  );
  dome.material.colorNode = look(positionLocal);
  dome.renderOrder = -10;
  dome.frustumCulled = false;

  // The sun throws one shadow map, drawn again only when something is built. The paint of the buildings already knows
  // which side faces the light, so shade is all this adds.
  const sun = new T.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1536 : 3072);
  sun.shadow.autoUpdate = false;
  sun.shadow.bias = -0.0006;
  sun.shadow.radius = 1.6;
  const lightness = uniform(0);
  const inSun = shadow(sun) as unknown as T.Node<'float'>;
  // The pass that draws the shadow map also asks for a material's colour. It must not read the map it is drawing.
  const shade = (Fn as unknown as (make: (_: unknown, builder: T.NodeBuilder) => T.Node) => () => T.Node<'vec3'>)(
    (_, builder) =>
      (builder.material as { isShadowPassMaterial?: boolean }).isShadowPassMaterial
        ? vec3(1)
        : mix(vec3(1), mix(vec3(0.5, 0.56, 0.7), vec3(1), inSun), lightness),
  )();
  /** Fit the shadow map to what stands within `reach` metres of a point. */
  function aim(x: number, z: number, reach: number, high: number) {
    sun.target.position.set(x, 0, z);
    sun.position.copy(u.sun.value).multiplyScalar(reach + high * 1.4).add(sun.target.position);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    const c = sun.shadow.camera;
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.near = 1;
    c.far = 2.6 * reach + 2.8 * high;
    c.updateProjectionMatrix();
    sun.shadow.needsUpdate = true;
  }

  const fog = new T.FogExp2(0xffffff, 0.001);
  function set(hour: number, density: number) {
    const dark = isDark(hour),
      from = dark ? dusk : noon;
    for (const k of ['top', 'middle', 'low', 'glow', 'cloud', 'shade', 'deep', 'haze'] as const)
      u[k].value.setHex(from[k]);
    u.sun.value.fromArray(from.sun).normalize();
    u.strength.value = from.strength;
    // Later in the night the warm band goes and the stars come out.
    const late = dark ? Math.min(1, ((hour + 24 - 18) % 24) / 4) : 0;
    u.low.value.lerp(new T.Color(0x252a4c), late * 0.85);
    u.middle.value.lerp(new T.Color(0x141a38), late * 0.8);
    u.cloud.value.lerp(new T.Color(0x3a3a5c), late * 0.85);
    u.haze.value.lerp(new T.Color(0x20243f), late * 0.8);
    u.strength.value *= 1 - late * 0.9;
    u.stars.value = dark ? 0.25 + 0.75 * late : 0;
    lightness.value = dark ? 0 : 1;
    fog.color.copy(u.haze.value);
    fog.density = density;
  }
  return {
    dome,
    sun,
    shade,
    fog,
    aim,
    set,
    /** Water that mirrors the town. One more pass over the scene, at part of the picture's size. */
    sea(level: number, near: number) {
      const mirror = reflector({ resolutionScale: small ? 0.4 : 0.6, bounces: false });
      const mat = new T.MeshBasicNodeMaterial({ fog: false });
      mat.colorNode = Fn(() => {
        const at = positionWorld.xz.toVar(),
          eye = positionWorld.sub(cameraPosition).toVar(),
          far = eye.length().toVar();
        const t = u.time;
        // Ripples lie across the view: longer from side to side than towards the shore.
        const wave = (scale: number, dx: number, dz: number) =>
          texture(noise, at.mul(vec2(0.42, 1).mul(scale)).add(vec2(t.mul(dx), t.mul(dz)))).rg.sub(0.5);
        const slope = wave(0.013, 0.003, 0.004)
          .mul(0.5)
          .add(wave(0.06, -0.009, 0.012).mul(0.8))
          .add(wave(0.23, 0.02, 0.03).mul(fall(190, 30, far)).mul(0.9))
          .toVar();
        // Far water is seen edge on, so a mirrored light is drawn out into a long upright streak: a few looks into the
        // mirror above one another, all moved by the same ripple.
        const reach = smoothstep(0, 70, far).mul(0.7).add(0.3).toVar();
        const base = screenUV.flipX().add(vec2(slope.x.mul(0.022), slope.y.mul(0.085)).mul(reach));
        const peek = (k: number) =>
          mirror.sample(base.add(vec2(0, reach.mul(k))).clamp(vec2(0.002), vec2(0.998)) as unknown as T.Node<'vec2'>).rgb;
        const taps = small ? [-0.009, 0.013] : [-0.021, -0.007, 0.007, 0.024];
        const seen = taps
          .map(peek)
          .reduce((sum, c) => sum.add(c) as typeof sum)
          .div(taps.length);
        const grazing = eye.y.negate().div(far.max(0.001)).add(slope.y.mul(0.1)).clamp(0.01, 1);
        const fresnel = float(0.07).add(float(0.93).mul(grazing.oneMinus().pow(4.2)));
        const water = mix(u.deep, u.middle.mul(0.55), smoothstep(-0.2, 0.35, slope.x.add(slope.y)).mul(0.4));
        const lit = mix(water, seen, fresnel.clamp(0, 0.94)).toVar();
        return mix(lit, u.haze, float(1).sub(far.mul(-0.0011).exp()).mul(0.55));
      })();
      const mesh = new T.Mesh(new T.PlaneGeometry(3000, 1500).rotateX(-Math.PI / 2), mat);
      mesh.position.set(0, level, near + 750);
      mirror.target.position.set(0, level, near);
      mirror.target.rotation.x = -Math.PI / 2;
      const group = new T.Group();
      group.add(mesh, mirror.target);
      return Object.assign(group, {
        dispose() {
          mesh.geometry.dispose();
          mat.dispose();
          (mirror as unknown as { reflector: { dispose(): void } }).reflector.dispose();
        },
      });
    },
    update(camera: T.Camera, seconds: number) {
      u.time.value = seconds;
      dome.position.copy(camera.position);
      dome.updateMatrixWorld();
    },
  };
}
export type Air = ReturnType<typeof air>;
