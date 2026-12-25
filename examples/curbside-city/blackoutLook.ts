/**
 * What the night loses when the city's lights are off (`worldLight.cityGlow`): the sky's light on the world, the
 * moon's share of it, the fill, and what the surfaces mirror of the sky. At full power it touches nothing.
 */
import * as THREE from 'three/webgpu';
import { worldLight } from '../../src/kits/urban/index';

/** How much of each is gone when it is quite dark. */
const TAKES = { hemi: 0.86, sun: 0.58, fill: 0.9, sky: 0.5, mirrors: 0.88 } as const;

export class BlackoutLook {
  private readonly fill: number;
  /** The materials with a sky of their own to mirror, and how strongly each does. */
  private readonly mirrors = new Map<THREE.MeshStandardMaterial, number>();
  /** 0 to 1, as {@link apply} left it. */
  dark = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly sky: { readonly hemi: THREE.Light; readonly sun: THREE.Light },
    private readonly ambient: THREE.Light,
  ) {
    this.fill = ambient.intensity;
  }

  /** Each frame, after the sky's own update. Returns how dark it is, 0 to 1. */
  apply(night: number): number {
    const dark = (1 - (worldLight.cityGlow.value as number)) * night;
    if (dark > 0) {
      this.sky.hemi.intensity *= 1 - TAKES.hemi * dark;
      this.sky.sun.intensity *= 1 - TAKES.sun * dark;
      this.scene.environmentIntensity *= 1 - TAKES.sky * dark;
    }
    if (dark === this.dark) return dark;
    // Found when it begins: what has loaded by then.
    if (this.dark === 0) this.scene.traverse((o) => this.find((o as THREE.Mesh).material));
    this.dark = dark;
    this.ambient.intensity = this.fill * (1 - TAKES.fill * dark);
    for (const [m, own] of this.mirrors) m.envMapIntensity = own * (1 - TAKES.mirrors * dark);
    if (dark === 0) this.mirrors.clear();
    return dark;
  }

  private find(material: THREE.Material | THREE.Material[] | undefined): void {
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      const lit = m as THREE.MeshStandardMaterial;
      if (lit.envMap && typeof lit.envMapIntensity === 'number' && !m.userData.keepIbl) this.mirrors.set(lit, lit.envMapIntensity);
    }
  }
}
