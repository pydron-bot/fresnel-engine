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
  readonly uLevel = uniform(0.75);
  readonly uColor = uniform(new THREE.Color(0xffe0b0));

  constructor(color: THREE.ColorRepresentation = 0xffe0b0, shaftLength = 13, peakOpacity = 0.24) {
    this.group.name = 'tether-floodlight-shafts';
    this.uColor.value.set(color);
    this.shaftGeo = new THREE.CylinderGeometry(0.36, 3.6, shaftLength, 20, 1, true);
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

    const along = pow(uv().y, float(1.7));
    const axisW = normalize(modelWorldMatrix.mul(vec4(0, -1, 0, 0)).xyz);
    const viewW = normalize(cameraPosition.sub(positionWorld));
    const offAxis = length(cross(axisW, viewW));
    const facing = mix(float(1), pow(abs(dot(normalView, positionViewDirection)), float(1.4)), offAxis.mul(offAxis));
    const nearFade = smoothstep(0.8, 5.0, distance(positionWorld, cameraPosition));
    mat.colorNode = vec4(this.uColor, 1);
    mat.opacityNode = max(along.mul(facing).mul(nearFade).mul(this.uLevel).mul(float(peakOpacity)), float(0));
    this.shaftMat = mat;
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

  clear(): void {
    this.group.clear();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    this.shaftGeo.dispose();
    this.shaftMat.dispose();
  }
}
