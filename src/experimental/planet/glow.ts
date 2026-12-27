/** Light that spills in the eye: round the sun, along its path on the sea, over a town's lamps. A few small pictures. */
import * as THREE from 'three/webgpu';
import { dot, float, Fn, max, min, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { read } from './read';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const LEVELS = 5;

export class PlanetGlow {
  private readonly down: THREE.RenderTarget[] = [];
  private readonly up: THREE.RenderTarget[] = [];
  private readonly quads: [THREE.QuadMesh, THREE.RenderTarget][] = [];
  private readonly sizes: N[] = [];

  /** `scene` gives the light at a place in the picture, as bright as it is shown. */
  constructor(scene: (st: N) => N) {
    const target = (name: string): THREE.RenderTarget => {
      const t = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
      t.texture.name = 'planet: ' + name;
      return t;
    };
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(target('glow down ' + i));
      this.sizes.push(uniform(new THREE.Vector2(1, 1)));
      if (i < LEVELS - 1) this.up.push(target('glow up ' + i));
    }
    const pass = (to: THREE.RenderTarget, node: N): void => {
      const m = new THREE.NodeMaterial();
      m.name = to.texture.name;
      m.depthTest = m.depthWrite = false;
      m.blending = THREE.NoBlending;
      m.fragmentNode = node;
      this.quads.push([new THREE.QuadMesh(m), to]);
    };
    for (let i = 0; i < LEVELS; i++) {
      pass(this.down[i], Fn(() => {
        const st = uv(), step = vec2(1).div(this.sizes[i]).mul(0.5), sum = vec3(0).toVar(), total = float(0).toVar();
        for (let k = 0; k < 4; k++) {
          const at = st.add(step.mul(vec2(k & 1 ? 1 : -1, k >> 1 ? 1 : -1)).mul(i ? 1 : 0.5));
          let c: N = i ? read(this.down[i - 1].texture, at).rgb : scene(at);
          let w: N = float(1);
          if (!i) {
            // One bright speck must not flicker over half the picture: it counts for less the brighter it is.
            c = min(c, 24).toVar();
            const bright = dot(c, vec3(0.3, 0.55, 0.15)).toVar();
            c = c.mul(max(bright.sub(0.7), 0).div(max(bright, 1e-4)));
            w = float(1).div(bright.mul(0.25).add(1));
          }
          sum.addAssign((c as N).mul(w));
          total.addAssign(w);
        }
        return vec4(sum.div(total), 1);
      })());
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      const lower = i === LEVELS - 2 ? this.down[i + 1] : this.up[i + 1];
      pass(this.up[i], Fn(() => {
        const st = uv(), step = vec2(1).div(this.sizes[i + 1]).mul(0.8), sum = vec3(0).toVar();
        for (let k = 0; k < 9; k++) {
          const x = (k % 3) - 1, y = ((k / 3) | 0) - 1;
          sum.addAssign(read(lower.texture, st.add(step.mul(vec2(x, y)))).rgb.mul((2 - Math.abs(x)) * (2 - Math.abs(y)) / 16));
        }
        return vec4(sum.mul(0.85).add(read(this.down[i].texture, st).rgb), 1);
      })());
    }
  }

  /** What to add to the picture at a place. */
  at(st: N): N {
    return read(this.up[0].texture, st).rgb;
  }
  setSize(width: number, height: number): void {
    for (let i = 0; i < LEVELS; i++) {
      const w = Math.max(1, Math.round(width / 2 ** (i + 2))), h = Math.max(1, Math.round(height / 2 ** (i + 2)));
      this.down[i].setSize(w, h);
      this.up[i]?.setSize(w, h);
      this.sizes[i].value.set(w, h);
    }
  }
  draw(renderer: THREE.WebGPURenderer): void {
    for (const [quad, to] of this.quads) {
      renderer.setRenderTarget(to);
      quad.render(renderer);
    }
  }
  dispose(): void {
    for (const [quad, to] of this.quads) {
      (quad.material as THREE.Material).dispose();
      to.dispose();
    }
  }
}
