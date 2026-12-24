/**
 * Volumetric additive TSL floodlight cones for TETHER (`examples/tethered/src/client/floodlights.ts`).
 * Adapted from `examples/tether-arena/floodlights.ts`, pairing shaft visuals with
 * `ClusteredLightManager` spot lights so zero unclustered `SpotLight`s are created.
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  cross,
  distance,
  dot,
  float,
  length,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  normalView,
  positionViewDirection,
  positionWorld,
  pow,
  smoothstep,
  uniform,
  uv,
  vec4,
} from 'three/tsl';

export class FloodlightShafts {
  readonly group = new THREE.Group();
  readonly shaftGeo: THREE.CylinderGeometry;
  readonly shaftMat: THREE.MeshBasicNodeMaterial;
  readonly fixtureGroup = new THREE.Group();
  private fixtureGeo: THREE.BoxGeometry;
  private fixtureMat: THREE.MeshStandardMaterial;
  private lensGeo: THREE.CircleGeometry;
  private lensMat: THREE.MeshBasicNodeMaterial;
  private mastGeo: THREE.CylinderGeometry;
  private mastMat: THREE.MeshStandardMaterial;
  readonly uLevel = uniform(0.65);
  readonly uColor = uniform(new THREE.Color(0xffe0b0));

  constructor(color: THREE.ColorRepresentation = 0xffe0b0, shaftLength = 13, peakOpacity = 0.085) {
    this.group.name = 'tether-floodlight-shafts';
    this.fixtureGroup.name = 'tether-floodlight-fixtures';
    this.uColor.value.set(color);
    this.shaftGeo = new THREE.CylinderGeometry(0.28, 3.3, shaftLength, 20, 1, true);
    this.shaftGeo.translate(0, -shaftLength / 2, 0);

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    mat.name = 'tether-floodlight-shaft';
    mat.lights = false;

    const v = uv().y;
    // Soft fade at both ends so the cone apex never cuts off as a floating disc in mid-air.
    const topFade = smoothstep(1.0, 0.86, v);
    const along = pow(max(v, float(1e-4)), float(1.9)).mul(topFade);
    const axisW = normalize(modelWorldMatrix.mul(vec4(0, -1, 0, 0)).xyz);
    const viewW = normalize(cameraPosition.sub(positionWorld));
    const offAxis = length(cross(axisW, viewW));
    const ndv = max(abs(dot(normalView, positionViewDirection)), float(1e-4));
    const facing = mix(float(1), pow(ndv, float(1.6)), offAxis.mul(offAxis));
    const nearFade = smoothstep(0.8, 5.0, distance(positionWorld, cameraPosition));
    mat.colorNode = vec4(this.uColor, 1);
    mat.opacityNode = max(along.mul(facing).mul(nearFade).mul(this.uLevel).mul(float(peakOpacity)), float(0));
    this.shaftMat = mat;

    this.fixtureGeo = new THREE.BoxGeometry(0.86, 0.18, 0.48);
    this.fixtureMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.55, metalness: 0.72 });
    this.lensGeo = new THREE.CircleGeometry(0.24, 14);
    this.lensGeo.rotateX(Math.PI / 2);
    this.lensMat = new THREE.MeshBasicNodeMaterial({ fog: false });
    this.lensMat.name = 'tether-floodlight-lens';
    this.lensMat.lights = false;
    this.lensMat.colorNode = vec4(this.uColor.mul(1.8), 1);
    this.mastGeo = new THREE.CylinderGeometry(0.06, 0.08, 1, 8);
    this.mastMat = new THREE.MeshStandardMaterial({ color: 0x353b44, roughness: 0.65, metalness: 0.6 });
  }

  add(head: THREE.Vector3, target: THREE.Vector3): THREE.Mesh {
    const shaft = new THREE.Mesh(this.shaftGeo, this.shaftMat);
    shaft.position.copy(head);
    const dir = new THREE.Vector3().subVectors(target, head).normalize();
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    shaft.castShadow = false;
    shaft.receiveShadow = false;
    shaft.renderOrder = 2;
    this.group.add(shaft);
    return shaft;
  }

  /** Build instanced industrial housings, glowing lenses, and anchor masts for every active lamp. */
  setFixtures(items: ReadonlyArray<{ head: THREE.Vector3; target: THREE.Vector3; mastToY: number | null }>): void {
    this.fixtureGroup.clear();
    if (!items.length) return;
    const heads = new THREE.InstancedMesh(this.fixtureGeo, this.fixtureMat, items.length);
    const lenses = new THREE.InstancedMesh(this.lensGeo, this.lensMat, items.length);
    heads.name = 'tether-lamp-housings';
    lenses.name = 'tether-lamp-lenses';
    heads.castShadow = false;
    heads.receiveShadow = true;
    lenses.castShadow = false;
    lenses.receiveShadow = false;
    const mastsData = items.filter((i) => i.mastToY !== null && Math.abs(i.mastToY - i.head.y) > 0.25);
    const masts = mastsData.length ? new THREE.InstancedMesh(this.mastGeo, this.mastMat, mastsData.length) : null;
    if (masts) {
      masts.name = 'tether-lamp-masts';
      masts.castShadow = false;
      masts.receiveShadow = true;
    }

    const q = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    const down = new THREE.Vector3(0, -1, 0);
    const dir = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3(1, 1, 1);

    items.forEach((it, idx) => {
      dir.subVectors(it.target, it.head).normalize();
      q.setFromUnitVectors(down, dir);
      pos.copy(it.head).addScaledVector(dir, -0.09);
      m.compose(pos, q, scl);
      heads.setMatrixAt(idx, m);
      pos.copy(it.head).addScaledVector(dir, 0.01);
      m.compose(pos, q, scl);
      lenses.setMatrixAt(idx, m);
    });
    heads.instanceMatrix.needsUpdate = true;
    lenses.instanceMatrix.needsUpdate = true;
    heads.computeBoundingSphere();
    lenses.computeBoundingSphere();
    this.fixtureGroup.add(heads, lenses);

    if (masts) {
      const idQ = new THREE.Quaternion();
      mastsData.forEach((it, idx) => {
        const yEnd = it.mastToY!;
        const len = Math.abs(it.head.y - yEnd);
        const offsetX = yEnd < it.head.y ? 0.34 : 0;
        pos.set(it.head.x + offsetX, (it.head.y + yEnd) / 2, it.head.z);
        scl.set(1, len, 1);
        m.compose(pos, idQ, scl);
        masts.setMatrixAt(idx, m);
      });
      masts.instanceMatrix.needsUpdate = true;
      masts.computeBoundingSphere();
      this.fixtureGroup.add(masts);
    }
  }

  clear(): void {
    this.group.clear();
    this.fixtureGroup.clear();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    this.fixtureGroup.removeFromParent();
    this.fixtureGroup.clear();
    this.shaftGeo.dispose();
    this.shaftMat.dispose();
    this.fixtureGeo.dispose();
    this.fixtureMat.dispose();
    this.lensGeo.dispose();
    this.lensMat.dispose();
    this.mastGeo.dispose();
    this.mastMat.dispose();
  }
}
