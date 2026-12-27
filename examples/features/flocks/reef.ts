/** Under water: blue depth, light falling through the waves, and a shark. */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { sharkGeometry } from './shapes';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const { cameraPosition, dot, exp, float, Fn, length, max, mix, normalize, normalLocal, normalWorld, positionGeometry, positionWorld, pow, sin, smoothstep, texture, uniform, varying, vec2, vec3 } = TSL as N;

export interface Reef { scene: THREE.Scene; shark: THREE.Mesh; colour: (way: N) => N; light: N; update(time: number): void; dispose(): void }

/** `thick`: how much the water swallows a metre. */
export function buildReef(noise: THREE.Texture, thick: number): Reef {
  const scene = new THREE.Scene(), time: N = uniform(0), light: N = uniform(new THREE.Vector3(0.62, 1.05, 1.12));
  /** Far water by direction: black-blue below, bright above. */
  const colour = Fn(([d]: N[]) => mix(mix(vec3(0.002, 0.016, 0.034), vec3(0.008, 0.085, 0.14), smoothstep(-0.7, 0.05, d.y)), vec3(0.06, 0.42, 0.5), pow(smoothstep(-0.1, 0.95, d.y), 1.6)));
  const back = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 24), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
  (back.material as THREE.MeshBasicNodeMaterial).colorNode = Fn(() => {
    const d: N = normalize(positionWorld.sub(cameraPosition)).toVar(), c: N = colour(d).toVar(), up: N = max(0.03, d.y).toVar(), p: N = d.xz.div(up).toVar();
    // The surface from below: a bright round window in dancing light.
    const a: N = texture(noise, p.mul(0.21).add(vec2(time.mul(0.012), time.mul(0.009)))).y, b: N = texture(noise, p.mul(0.33).sub(vec2(time.mul(0.011), time.mul(0.015)))).y, net: N = pow(float(1).sub(a.sub(b).abs().mul(5.5)).clamp(0, 1), 5).toVar();
    c.addAssign(light.mul(net.mul(0.55).add(0.12)).mul(smoothstep(0.42, 0.95, d.y)));
    // Shafts of light: they fan out from where the sun stands.
    const sun: N = normalize(vec3(0.25, 0.92, -0.35)), side: N = normalize(vec3(sun.y, sun.x.negate(), 0)), other: N = vec3(0, sun.z.negate(), sun.y), u: N = dot(d, side), w: N = dot(d, other), way: N = TSL.atan(u, w).toVar() as N;
    const ray: N = texture(noise, vec2(way.mul(3 / Math.PI).add(0.4), time.mul(0.011).add(0.2))).level(0).x.mul(texture(noise, vec2(way.mul(5.5 / Math.PI).add(0.3), time.mul(0.017).add(0.5))).level(0).x).toVar();
    c.addAssign(light.mul(smoothstep(0.16, 0.42, ray).mul(0.36)).mul(pow(smoothstep(-0.35, 0.8, dot(d, sun)), 2)).mul(0.34));
    return c;
  })();
  back.renderOrder = -2;
  scene.add(back);

  const shark = new THREE.Mesh(sharkGeometry(), new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false })), m = shark.material as THREE.MeshBasicNodeMaterial, belly: N = varying(float(0), 'vBelly');
  m.positionNode = Fn(() => {
    const p: N = positionGeometry, t: N = max(0, float(0.3).sub(p.z)).toVar();
    belly.assign(p.y.add(normalLocal.y.mul(0.05)));
    return vec3(p.x.add(sin(time.mul(5).add(p.z.mul(5.5))).mul(t.mul(t).mul(0.13).add(0.002))), p.y, p.z);
  })();
  m.colorNode = Fn(() => {
    const to: N = positionWorld.sub(cameraPosition).toVar(), far: N = length(to).toVar(), v: N = to.div(far).toVar(), n: N = normalize(normalWorld).toVar();
    const net: N = texture(noise, positionWorld.xz.mul(0.16).add(time.mul(0.02))).y, skin: N = mix(vec3(0.42, 0.45, 0.46), vec3(0.075, 0.1, 0.125), smoothstep(-0.03, 0.015, belly)), lit: N = n.y.mul(0.5).add(0.5).toVar();
    const c: N = skin.mul(light.mul(lit.mul(lit).mul(smoothstep(0.35, 0.65, net).mul(0.6).add(0.7))).add(colour(n).mul(0.9)));
    return mix(colour(v), c, exp(far.mul(-thick)));
  })();
  shark.scale.setScalar(4.4);
  shark.frustumCulled = false;
  scene.add(shark);
  return { scene, shark, colour, light, update(t) { time.value = t; }, dispose() { for (const o of [back, shark]) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } } };
}
