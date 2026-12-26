import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

let prePassSlimInstalled = false;
/**
 * The normals pre-pass writes only `normalView` (+ optional `albedo` / `reflectivity`), yet three's `NodeMaterial`
 * still evaluates `emissiveNode` (e.g. street-lamp loops), `fogNode`, `aoMap`, and — for opt-in opaque materials
 * tagged `userData.prePassSkipColor = true` (no `Discard` in `colorNode`, no `roughnessNode` reading `colorNode`
 * properties) — the entire `colorNode` (56 noise fetches on Curbside's ground, 35 on its paving) and throws them away.
 * Only activates when `renderer.getMRT()` carries `slimPrePass`.
 */
export function installPrePassSlim(): void {
  if (prePassSlimInstalled) return;
  prePassSlimInstalled = true;
  type NMP = {
    userData: Record<string, unknown>;
    alphaTest: number;
    alphaHash: boolean;
    alphaTestNode: N;
    opacityNode: N;
    colorNode: N;
    vertexColors: boolean;
    map: THREE.Texture | null;
    setupDiffuseColor(b: THREE.NodeBuilder): void;
    setupAmbientOcclusion(b: THREE.NodeBuilder): N;
    setupLighting(b: THREE.NodeBuilder): N;
    setupFog(b: THREE.NodeBuilder, out: N): N;
  };
  const proto = THREE.NodeMaterial.prototype as unknown as NMP;
  const slimMrt = (b: THREE.NodeBuilder): { slimPrePass?: boolean; needAlbedo?: boolean } | null => {
    const m = (b as unknown as { renderer?: { getMRT?(): { userData?: { slimPrePass?: boolean; needAlbedo?: boolean } } | null } }).renderer?.getMRT?.();
    return m?.userData?.slimPrePass ? m.userData : null;
  };
  const origDiffuse = proto.setupDiffuseColor;
  proto.setupDiffuseColor = function (this: NMP, b: THREE.NodeBuilder): void {
    const s = slimMrt(b);
    if (
      s && !s.needAlbedo
      && this.userData?.prePassSkipColor === true
      && !this.alphaTest && !this.alphaHash && !this.alphaTestNode && !this.opacityNode
    ) {
      const self = this as unknown as { colorNode: N; vertexColors: boolean; map: THREE.Texture | null };
      const saved = self.colorNode;
      const savedVc = self.vertexColors;
      const savedMap = self.map;
      self.colorNode = null;
      self.vertexColors = false;
      self.map = null;
      try {
        origDiffuse.call(this, b);
      } finally {
        self.colorNode = saved;
        self.vertexColors = savedVc;
        self.map = savedMap;
      }
      return;
    }
    origDiffuse.call(this, b);
  };
  const origAo = proto.setupAmbientOcclusion;
  proto.setupAmbientOcclusion = function (this: NMP, b: THREE.NodeBuilder): N {
    if (slimMrt(b)) return undefined;
    return origAo.call(this, b);
  };
  const origLight = proto.setupLighting;
  proto.setupLighting = function (this: NMP, b: THREE.NodeBuilder): N {
    if (slimMrt(b)) return vec3(0);
    return origLight.call(this, b);
  };
  const origFog = proto.setupFog;
  proto.setupFog = function (this: NMP, b: THREE.NodeBuilder, out: N): N {
    if (slimMrt(b)) return out;
    return origFog.call(this, b, out);
  };
}
