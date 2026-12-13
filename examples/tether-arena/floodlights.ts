/**
 * Tailings Basin floodlights on WebGPU / TSL: each `prop_floodlight` GLB gets a real `SpotLight` (no shadow map — the
 * sun owns the shadow budget) aimed down into the basin, plus a soft additive light-shaft cone (`MeshBasicNodeMaterial`)
 * so the lamps read at dusk and at night. Everything fades in with {@link floodlightLevel} (the sun's elevation) and is
 * switched off by day (`visible = false`: no light-loop cost and no shaft draws while the sun is up).
 *
 * The shaft shader: brightest at the lamp head, fading to nothing at the far end (no hard ground intersection), soft
 * silhouette edges (view-facing term), and faded out when the camera is inside or right next to the cone.
 */
import * as THREE from 'three/webgpu';
import { abs, cameraPosition, cross, distance, dot, float, length, max, mix, modelWorldMatrix, normalize, normalView, positionViewDirection, positionWorld, pow, smoothstep, uniform, uv, vec4 } from 'three/tsl';

/** Light level 0..1 for the floodlights from the sun's direction `y` (0 in daylight, 1 from late dusk on). */
export function floodlightLevel(sunDirY: number): number {
  return 1 - THREE.MathUtils.smoothstep(sunDirY, 0.02, 0.22);
}

export interface FloodlightOptions {
  /** Light colour (default warm sodium-white work light). */
  color?: THREE.ColorRepresentation;
  /** Peak spot intensity in candela at level 1 (default 520). */
  intensity?: number;
  /** Spot range in metres (default 46). */
  distance?: number;
  /** Shaft cone length in metres (default 15). */
  shaftLength?: number;
  /** Peak shaft opacity at level 1 (default 0.9). */
  shaftOpacity?: number;
}

export class FloodlightRig {
  readonly group = new THREE.Group();
  readonly lights: THREE.SpotLight[] = [];
  readonly shafts: THREE.Mesh[] = [];
  readonly shaftMaterial: THREE.MeshBasicNodeMaterial;
  /** Current level (0..1), see {@link update}. */
  level = 0;
  /** Peak shaft opacity at level 1 (a uniform: tweak live). */
  readonly shaftPeak = uniform(0.9);
  private readonly uShaft = uniform(0);
  private readonly shaftGeo: THREE.CylinderGeometry;
  private readonly color: THREE.Color;
  private readonly intensity: number;
  private readonly range: number;
  private readonly lampMaterials = new Set<THREE.MeshStandardMaterial>();
  private readonly lampBase = new Map<THREE.MeshStandardMaterial, number>();
  private active: boolean | null = null;

  constructor(opts: FloodlightOptions = {}) {
    this.group.name = 'tether-floodlights';
    this.color = new THREE.Color(opts.color ?? 0xffe2b4);
    this.intensity = opts.intensity ?? 520;
    this.range = opts.distance ?? 46;
    const len = opts.shaftLength ?? 15;
    // Open cone, apex (narrow end) at the origin, opening along -Y; uv.y = 1 at the lamp, 0 at the far end.
    this.shaftGeo = new THREE.CylinderGeometry(0.42, 3.8, len, 28, 1, true);
    this.shaftGeo.translate(0, -len / 2, 0);

    this.shaftPeak.value = opts.shaftOpacity ?? 0.9;
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    mat.lights = false;
    mat.name = 'tether-floodlight-shaft';
    const along = pow(uv().y, float(1.6));
    // Soft silhouette edges (view-facing term) — but a shaft seen along its axis is all grazing surface with a long
    // path through the light, so the edge term fades out as the view lines up with the axis.
    const axisW = normalize(modelWorldMatrix.mul(vec4(0, -1, 0, 0)).xyz);
    const viewW = normalize(cameraPosition.sub(positionWorld));
    const offAxis = length(cross(axisW, viewW));
    const facing = mix(float(1), pow(abs(dot(normalView, positionViewDirection)), float(1.4)), offAxis.mul(offAxis));
    const nearFade = smoothstep(0.6, 5.0, distance(positionWorld, cameraPosition));
    const a = along.mul(facing).mul(nearFade).mul(this.uShaft).mul(this.shaftPeak);
    // Additive blending scales by alpha: colour carries the hue, opacity the shaft density.
    mat.colorNode = vec4(uniform(this.color), 1);
    mat.opacityNode = max(a, float(0));
    this.shaftMaterial = mat;
  }

  /**
   * Add a floodlight whose lamp head is at `head`, aimed at `target`. `lampRoot` (the placed GLB) has its emissive
   * lamp panel (material `lampMaterialName`) brightened with the level.
   */
  add(head: THREE.Vector3, target: THREE.Vector3, lampRoot?: THREE.Object3D | null, lampMaterialName = 'worklight'): void {
    const spot = new THREE.SpotLight(this.color, 0, this.range, 0.62, 0.65, 1.4);
    spot.castShadow = false;
    spot.position.copy(head);
    spot.target.position.copy(target);
    spot.name = 'tether-floodlight';
    this.group.add(spot, spot.target);
    this.lights.push(spot);

    const shaft = new THREE.Mesh(this.shaftGeo, this.shaftMaterial);
    shaft.position.copy(head);
    const dir = new THREE.Vector3().subVectors(target, head).normalize();
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    shaft.castShadow = false;
    shaft.receiveShadow = false;
    shaft.renderOrder = 2;
    shaft.frustumCulled = true;
    this.group.add(shaft);
    this.shafts.push(shaft);

    lampRoot?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const sm = mat as THREE.MeshStandardMaterial;
        if (sm.name === lampMaterialName && sm.emissive && !this.lampMaterials.has(sm)) {
          this.lampMaterials.add(sm);
          this.lampBase.set(sm, sm.emissiveIntensity);
        }
      }
    });
    this.active = null;
  }

  /** Drive lights, shafts and lamp panels from the sun elevation (`sunDirY`). Cheap; call every frame. */
  update(sunDirY: number): void {
    const level = floodlightLevel(sunDirY);
    this.level = level;
    // Toggling light visibility changes every lit material's light set (a one-off pipeline rebuild), so only switch
    // when crossing the threshold, which happens on time-of-day changes, not during play.
    const on = level > 0.02;
    if (on !== this.active) {
      this.active = on;
      for (const l of this.lights) l.visible = on;
      for (const s of this.shafts) s.visible = on;
    }
    for (const l of this.lights) l.intensity = this.intensity * level;
    this.uShaft.value = level;
    for (const m of this.lampMaterials) m.emissiveIntensity = (this.lampBase.get(m) ?? 1) * (1 + 3.5 * level);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.shaftGeo.dispose();
    this.shaftMaterial.dispose();
    for (const l of this.lights) l.dispose();
  }
}
