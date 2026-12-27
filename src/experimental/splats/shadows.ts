/** Shadows of solid things on splats: the things alone, drawn as depths from the sun, for the splats to look up. */
import * as THREE from 'three/webgpu';
import { float, vec4 } from 'three/tsl';
import type { Splats } from './splats';

export class SplatShadows {
  readonly target: THREE.RenderTarget;
  /** Towards the sun. */
  readonly sun = new THREE.Vector3(0.5, 0.8, 0.3).normalize();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  private readonly scene = new THREE.Scene();
  private readonly pairs: { from: THREE.Mesh; to: THREE.Mesh }[] = [];
  private readonly toTexture = new THREE.Matrix4();
  private readonly material = new THREE.NodeMaterial();

  /** `size` texels cover `reach` metres each way round the spot that `render` is given. */
  constructor(size = 1024, private readonly reach = 2.5) {
    const depth = new THREE.DepthTexture(size, size, THREE.FloatType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.target = new THREE.RenderTarget(size, size, { depthTexture: depth, colorSpace: THREE.NoColorSpace, generateMipmaps: false });
    this.material.fragmentNode = vec4(float(1));
    this.material.side = THREE.DoubleSide;
    this.scene.matrixWorldAutoUpdate = false;
  }
  get depth(): THREE.DepthTexture {
    return this.target.depthTexture!;
  }
  /** Everything solid in `thing` casts from now on. */
  add(thing: THREE.Object3D): void {
    thing.traverse((o) => {
      const from = o as THREE.Mesh;
      if (!from.isMesh || from.userData.noShadow) return;
      const to = new THREE.Mesh(from.geometry, this.material);
      to.matrixAutoUpdate = false;
      to.frustumCulled = false;
      this.scene.add(to);
      this.pairs.push({ from, to });
    });
  }
  /** Draws the things as they stand now, round `middle`, and tells the splats. */
  render(renderer: THREE.WebGPURenderer, middle: THREE.Vector3, splats: Splats): void {
    const r = this.reach, c = this.camera;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: 24 });
    c.position.copy(this.sun).multiplyScalar(12).add(middle);
    c.lookAt(middle);
    c.updateMatrixWorld();
    c.coordinateSystem = renderer.coordinateSystem;
    c.updateProjectionMatrix();
    for (const { from, to } of this.pairs) {
      to.visible = from.visible;
      for (let p = from.parent; p && to.visible; p = p.parent) if (!p.visible) to.visible = false;
      to.matrixWorld.copy(from.matrixWorld);
    }
    // WebGPU counts rows from the top and depths from 0; WebGL rows from the bottom and depths from -1.
    const gpu = renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
    this.toTexture.set(0.5, 0, 0, 0.5, 0, gpu ? -0.5 : 0.5, 0, 0.5, 0, 0, gpu ? 1 : 0.5, gpu ? 0 : 0.5, 0, 0, 0, 1);
    splats.shadowMatrix.value.multiplyMatrices(this.toTexture, c.projectionMatrix).multiply(c.matrixWorldInverse);
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, c);
    renderer.setRenderTarget(was);
  }
  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }
}
