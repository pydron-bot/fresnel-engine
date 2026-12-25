/**
 * Palmera's nights: searchlights over the casino, and fireworks off the end of the pier on some of them. Both are one
 * draw each and move in their shaders.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { powerAt, worldLight, type WorldLift } from '../../../src/kits/urban/index';
import { ubNoise, type N } from '../island/ubTsl';
import { SEARCHLIGHTS } from './layout';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, attribute, cameraPosition, cos, cross, float, floor, Fn, fract, max, mix, normalize, positionGeometry, pow, sin, smoothstep, step, uniform, uv, varying, vec2, vec3, vec4 } = TSL as any;

/** Four beams that feel about the sky, each a sheet turned to the eye. */
export function searchlights(lift: WorldLift): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(2, 1, 1, 10).translate(0, 0.5, 0);
  g.index = quad.index;
  g.attributes.position = quad.attributes.position;
  g.attributes.uv = quad.attributes.uv;
  g.setAttribute('aBeam', new THREE.InstancedBufferAttribute(new Float32Array(SEARCHLIGHTS.flatMap(([x, z], i) => [x, z, i * 1.7, i % 2 ? 1 : -1])), 4));
  g.instanceCount = SEARCHLIGHTS.length;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
  m.name = 'palmera-searchlights';
  m.userData.unlifted = true;
  const s: N = attribute('aBeam', 'vec4'), t = worldLight.time.mul(0.21).add(s.z);
  const foot = vec3(s.x, lift.liftNode(s.xy).add(2.6), s.y), way = normalize(vec3(sin(t).mul(0.5), 1, cos(t.mul(1.3)).mul(0.42).mul(s.w)));
  const side = normalize(cross(way, normalize(cameraPosition.sub(foot))));
  m.positionNode = foot.add(way.mul(positionGeometry.y.mul(230))).add(side.mul(positionGeometry.x.mul(positionGeometry.y.mul(9).add(0.6))));
  const own = varying(s.z, 'vBeam'), lit = varying(powerAt(s.xy), 'vBeamLit');
  m.colorNode = Fn(() => {
    const across = pow(float(1).sub(abs(uv().x.mul(2).sub(1))), 1.7), along = pow(float(1).sub(uv().y), 1.5).mul(float(1).sub(smoothstep(0.52, 0.99, uv().y)));
    const haze = ubNoise(vec2(uv().y.mul(7).sub(worldLight.time.mul(0.09)), own)).mul(0.5).add(0.7);
    return vec4(vec3(0.72, 0.8, 1).mul(across.mul(along).mul(haze).mul(worldLight.night).mul(worldLight.mist.mul(0.5).add(0.32)).mul(lit)), 1);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'palmera-searchlights';
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

/** How long the show goes on, and how long till the next on a clear night, s. */
const SHOW = 150, EVERY = 520;
/** A shell from its launch to its last spark, s. */
const LIFE = 5.2;
/** Where they go up from: a barge off the pier's head. */
export const BARGE = { x: -585, z: 60 } as const;

export interface Fireworks { mesh: THREE.Mesh; /** Whether one is in the air: for its sound and whoever watches. */ update(time: number, night: number): boolean; dispose(): void }

/** Peonies, rings, willows and palms: `shells` at once, each a cloud of streaks thrown, slowed and let fall. */
export function fireworks(shells: number, sparks: number, lift: WorldLift): Fireworks {
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), n = shells * sparks;
  g.index = quad.index;
  g.attributes.position = quad.attributes.position;
  g.attributes.uv = quad.attributes.uv;
  const at = new Float32Array(n * 4), own = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i % sparks, y = 1 - (2 * (k + 0.5)) / sparks, a = k * 2.39996, r = Math.sqrt(1 - y * y);
    at.set([Math.cos(a) * r, y, Math.sin(a) * r, Math.floor(i / sparks)], i * 4);
    own[i] = (Math.sin(k * 91.7) * 43758.5) % 1;
  }
  g.setAttribute('aSpark', new THREE.InstancedBufferAttribute(at, 4));
  g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(own, 1));
  g.instanceCount = n;
  const uTime = uniform(0), uOn = uniform(0);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
  m.name = 'palmera-fireworks';
  m.userData.unlifted = true;
  const s: N = attribute('aSpark', 'vec4'), o: N = abs(attribute('aOwn', 'float'));
  // Each shell slot fires over and over, never the same twice.
  const clock = uTime.div(LIFE).add(s.w.div(shells)), age = fract(clock).mul(LIFE), turn = floor(clock), id = turn.mul(7.31).add(s.w.mul(3.77));
  const h = (k: number): N => fract(sin(id.mul(12.9898).add(k * 78.233)).mul(43758.5453));
  const RISE = 1.35, kind = floor(h(1).mul(4)), isRing = step(abs(kind.sub(1)), 0.1), isWillow = step(abs(kind.sub(2)), 0.1), isPalm = step(abs(kind.sub(3)), 0.1);
  const high = h(2).mul(58).add(92), centre = vec3(h(3).sub(0.5).mul(40).add(BARGE.x), lift.liftNode(vec2(BARGE.x, BARGE.z), true), h(4).sub(0.5).mul(150).add(BARGE.z));
  const up = age.div(RISE).clamp(0, 1), rising = step(age, RISE), t = max(age.sub(RISE), 0);
  // A palm throws a few heavy arms; a ring lies in one plane.
  const arm = floor(s.x.add(1).mul(3.99)).mul(2.1), dirPalm = normalize(vec3(cos(arm).mul(0.8), 0.75, sin(arm).mul(0.8)));
  const dirRing = normalize(vec3(s.x, s.y.mul(0.1), s.z)), ball = vec3(s.x, s.y, s.z);
  const dir = normalize(mix(mix(ball, dirRing, isRing), dirPalm.add(ball.mul(0.12)), isPalm)), speed = mix(o.mul(0.25).add(0.85), float(1), isRing).mul(h(5).mul(22).add(34));
  const drag = mix(float(1.5), 1.05, isWillow), throwAt = (q: N): N => { const f = float(1).sub(pow(float(2.718), q.mul(drag).negate())).div(drag); return dir.mul(speed.mul(f)).sub(vec3(0, q.mul(q).mul(mix(float(2.1), 4.2, isWillow.add(isPalm.mul(0.6)))), 0)); };
  const top = centre.add(vec3(0, high.mul(float(1).sub(pow(float(1).sub(up), 2))), 0));
  const head = top.add(throwAt(t)), tail = mix(top.add(throwAt(max(t.sub(mix(float(0.13), 0.34, isWillow.max(isPalm))), 0))), top.sub(vec3(0, 7, 0)), rising);
  const spine = mix(tail, head, positionGeometry.y), side = normalize(cross(head.sub(tail).add(vec3(0, 0.01, 0)), cameraPosition.sub(head)));
  // Only one spark of each climbs with the shell.
  const seen = mix(float(1), step(s.y, float(-1).add(2 / sparks)), rising);
  m.positionNode = mix(vec3(0, -999, 0), spine.add(side.mul(positionGeometry.x.mul(0.42))), step(0.5, seen.mul(uOn)));
  const HUES = [[1, 0.25, 0.5], [0.3, 0.85, 1], [1, 0.76, 0.3], [0.66, 0.4, 1], [0.4, 1, 0.6], [1, 0.95, 0.85]] as const;
  const hue = (v: N): N => { const i = floor(fract(v).mul(6)); let c: N = vec3(...HUES[0]); for (let k = 1; k < 6; k++) c = mix(c, vec3(...HUES[k]), step(k - 0.5, i)); return c; };
  const colour = varying(mix(mix(hue(h(6)), hue(h(7)), step(0.6, o)), vec3(1, 0.72, 0.32), isWillow.add(rising).clamp(0, 1)), 'vSparkHue');
  const fade = varying(mix(pow(max(float(1).sub(t.div(LIFE - RISE)), 0), 1.6).mul(mix(float(1), step(0.35, fract(sin(o.mul(90).add(floor(age.mul(18)))).mul(43.7))), smoothstep(1.4, 2.6, t))), 0.6, rising), 'vSparkFade');
  const flash = varying(smoothstep(0.35, 0, t).mul(float(1).sub(rising)), 'vSparkFlash');
  m.colorNode = Fn(() => {
    const line = pow(float(1).sub(abs(uv().x.mul(2).sub(1))), 1.5).mul(smoothstep(0, 1, uv().y));
    return vec4(mix(colour, vec3(1), flash.mul(0.55)).mul(line.mul(fade).mul(flash.mul(1.0).add(2.0))), 1);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'palmera-fireworks';
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return {
    mesh,
    update(time, night) {
      const on = night > 0.85 && time % EVERY < SHOW;
      uTime.value = time % (LIFE * 997);
      uOn.value = on ? 1 : 0;
      return on;
    },
    dispose() { g.dispose(); m.dispose(); },
  };
}
