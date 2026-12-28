/** The sky round the planet: air, sun and stars, from a beach as from orbit. */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraProjectionMatrixInverse, cameraWorldMatrix, clamp, cos, cross, dot, exp, float, floor, Fn, If, length, max, mix, normalize, positionGeometry, pow, screenSize, select, smoothstep, sqrt, uv, varying, varyingProperty, vec3, vec4,
} from 'three/tsl';
import { decodeStarCatalog } from '../../webgpu/sky/starCatalog';
import { AIR_KM, GROUND_KM, SKY_H, SKY_W, skyPicture, skyUv, type AirNodes } from './air';
import { read, square } from './read';
import { noiseAt } from './shapeNodes';
import { townHaze, type PlanetView } from './view';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Distance written for what is not on the planet, km: about the most a half float holds. */
export const SKY_FAR = 60000;

/** Sunlight that comes from a direction through all the air there is on the way, from a camera in or above it. */
export function starlight(air: AirNodes, view: PlanetView, dir: N): N {
  const mu: N = dot(dir, view.up), low: N = length(cross(dir, view.up)).mul(view.alt.add(GROUND_KM)).sub(GROUND_KM);
  // From outside a ray dips to `low` and comes out again: twice the way from its lowest point.
  const half = air.sun(clamp(low, 0, AIR_KM), float(0.001)).toVar(), rim = half.mul(half).mul(smoothstep(-0.5, 0.5, low));
  return select(view.out.greaterThan(0.5), select(mu.greaterThan(0).or(low.greaterThan(AIR_KM)), vec3(1), rim), air.sun(view.alt, mu));
}

/**
 * The blue hour: with the sun just under the horizon the eye sees far more of the sky's last light than one exposure for
 * the lamps shows. As bright as it is shown, and gone with the air above the camera. In the sky's picture, so the sea
 * mirrors it and the stars wait for it to go.
 */
function blueHour(view: PlanetView, mu: N): N {
  const sunUp = dot(view.sun, view.up), amount = smoothstep(-0.34, -0.04, sunUp).mul(smoothstep(0.16, -0.04, sunUp)).mul(exp(view.alt.div(-8)));
  return mix(vec3(0.18, 0.12, 0.14), vec3(0.022, 0.082, 0.26), smoothstep(0, 0.34, max(mu.add(view.dip), 0))).mul(amount.div(view.exposure));
}

export class PlanetSky {
  /** The whole sky seen from the camera, drawn anew when camera or sun have moved. */
  readonly target = new THREE.RenderTarget(SKY_W, SKY_H, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  readonly dome: THREE.Mesh;
  readonly stars: THREE.Mesh;
  private readonly quad: THREE.QuadMesh;

  constructor(view: PlanetView, air: AirNodes, options: { steps: number; stars: number; size: number }) {
    this.target.texture.name = 'planet: sky';
    const draw = new THREE.NodeMaterial();
    draw.name = 'planet: sky picture';
    draw.depthTest = draw.depthWrite = false;
    draw.blending = THREE.NoBlending;
    draw.fragmentNode = vec4(skyPicture(uv(), view, air, options.steps, (mu) => blueHour(view, mu)), 1);
    this.quad = new THREE.QuadMesh(draw);

    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const dome = new THREE.NodeMaterial();
    dome.name = 'planet: sky';
    dome.depthWrite = false;
    dome.depthFunc = THREE.LessEqualDepth;
    dome.blending = THREE.NoBlending;
    dome.fog = false;
    const p = cameraProjectionMatrixInverse.mul(vec4(positionGeometry.xy, 0.5, 1));
    const way: N = varying(cameraWorldMatrix.mul(vec4(p.xyz.div(p.w), 0)).xyz, 'vWay');
    dome.vertexNode = vec4(positionGeometry.xy, 1, 1);
    dome.fragmentNode = Fn(() => {
      const dir = normalize(way).toVar(), light = read(this.target.texture, skyUv(dir, view)).rgb.toVar();
      const away = length(dir.sub(view.sun)).toVar();
      // Out to where the halo is nought even to an eye opened wide.
      If(away.lessThan(0.3), () => {
        const through = starlight(air, view, dir).toVar();
        // Drawn half as large again as it is; its brightness is kept where a half float still holds it.
        const disc = smoothstep(0.0078, 0.0068, away).mul(sqrt(max(float(1).sub(away.div(0.0079).mul(away.div(0.0079))), 0)).mul(0.5).add(0.5));
        light.addAssign(through.mul(disc.mul(900).add(exp(away.mul(-46)).mul(0.6))));
      });
      // The Milky Way, where the sky is dark enough: a band of far stars with dust in front of it.
      const behind = dot(light, vec3(0.3, 0.6, 0.1)).mul(view.exposure).toVar();
      If(behind.lessThan(0.05), () => {
        const through = starlight(air, view, dir).toVar();
        const pole = vec3(-0.868, 0.456, 0.198), off = dot(dir, pole).toVar(), cloud = (k: number): N => {
          const q = dir.mul(k).add(40).toVar(), whole = floor(q);
          return noiseAt(whole, q.sub(whole)).w;
        };
        If(abs(off).lessThan(0.42), () => {
          const a = cloud(5), b = cloud(13), c = cloud(37), rough = a.mul(0.6).add(b.mul(0.35)).add(c.mul(0.2)).toVar();
          const band = exp(square(off.add(a.mul(0.05)).div(0.13)).negate()).mul(rough.add(0.75)), dust = smoothstep(0.1, 0.0, abs(off.add(b.mul(0.07)).add(0.012))).mul(smoothstep(-0.35, 0.35, rough)).mul(0.75).oneMinus();
          const core = exp(dot(dir, vec3(-0.055, -0.484, 0.873)).oneMinus().mul(-2.2)).mul(1.1).add(0.45);
          light.addAssign(mix(vec3(0.62, 0.72, 1), vec3(1, 0.84, 0.66), clamp(core.sub(0.5), 0, 1)).mul(max(band, 0).mul(dust).mul(core).mul(through).mul(smoothstep(0.05, 0.002, behind)).mul(0.08).div(view.exposure)));
        });
      });
      // The glow of a town on its sky.
      const skyElev = max(dot(dir, view.up).add(view.dip), 0).toVar();
      light.addAssign(vec3(0.24, 0.145, 0.085).mul(view.town).mul(exp(skyElev.mul(-3.2))).mul(0.065).div(view.exposure));
      // Over a town: brightest low down, gone overhead.
      light.addAssign(townHaze(view, float(7000).mul(exp(skyElev.mul(-5.5)))));
      return vec4(light as N, SKY_FAR);
    })();
    this.dome = new THREE.Mesh(triangle, dome);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 10;
    this.stars = this.starField(view, air, options);
  }

  private starField(view: PlanetView, air: AirNodes, { stars, size }: { stars: number; size: number }): THREE.Mesh {
    const { dir, mag, temp } = decodeStarCatalog(stars), n = mag.length, g = new THREE.InstancedBufferGeometry(), tint = new Float32Array(n * 4), way = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      way.set([dir[i * 3], dir[i * 3 + 2], -dir[i * 3 + 1]], i * 3);
      // Colour by temperature, paler than it is, as an eye sees it; brightness by magnitude, the span drawn together.
      const k = Math.min(1, Math.max(0, (temp[i] - 3000) / 9000)), b = 10 ** (-0.4 * 0.62 * mag[i]);
      tint.set([b * (1.15 - 0.4 * k), b * (0.86 + 0.06 * k), b * (0.62 + 0.62 * k), Math.min(2.2, 1 + 0.35 * Math.max(0, 2.5 - mag[i]))], i * 4);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.setAttribute('way', new THREE.InstancedBufferAttribute(way, 3));
    g.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 4));
    g.instanceCount = n;
    const m = new THREE.NodeMaterial();
    m.name = 'planet: stars';
    m.transparent = true;
    m.depthWrite = false;
    m.depthFunc = THREE.LessEqualDepth;
    m.side = THREE.DoubleSide;
    m.fog = false;
    m.blending = THREE.CustomBlending;
    m.blendSrc = m.blendDst = THREE.OneFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
    const light: N = varyingProperty('vec3', 'vStar'), to: N = attribute('way', 'vec3'), t: N = attribute('tint', 'vec4');
    m.vertexNode = Fn(() => {
      const c = view.clip(to.mul(1e6)).toVar(), radius = t.w.mul(size);
      // Only against a dark sky, and dimmed by the air it shines through.
      const behind = dot(read(this.target.texture, skyUv(to, view)).rgb, vec3(0.3, 0.6, 0.1)).mul(view.exposure);
      const seen = smoothstep(0.075, 0.004, behind).mul(pow(max(starlight(air, view, to).y, 0), 0.6));
      const twinkle = mix(cos(view.time.mul(t.x.mul(13).add(7)).add(to.x.mul(900))).mul(0.22).add(1), 1, clamp(view.alt.div(30), 0, 1));
      light.assign(t.xyz.mul(seen).mul(twinkle).mul(2.3).div(view.exposure));
      return (select as N)(seen.lessThan(0.002), vec4(0, 0, 2, 1), vec4(c.xy.add(positionGeometry.xy.mul(radius).div(screenSize).mul(2).mul(c.w)), c.w, c.w));
    })();
    const across: N = varying(positionGeometry.xy, 'vStarAt');
    m.fragmentNode = vec4(light.mul(exp(dot(across, across).mul(-4.5))), 0);
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 11;
    mesh.name = 'planet: stars';
    return mesh;
  }

  draw(renderer: THREE.WebGPURenderer): void {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.target.dispose();
    for (const m of [this.dome, this.stars]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    (this.quad.material as THREE.Material).dispose();
  }
}
