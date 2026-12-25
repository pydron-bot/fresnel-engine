/**
 * `examples/curbside-city/ui/threats.ts` — 1:1 port of Original Curbside's `src/ui/threats.ts`:
 * off-screen red/orange edge chevrons pointing toward hostile peds/officers outside the camera view.
 */
import * as THREE from 'three';

const MAX_CHEVRONS = 6;
const RANGE = 60;
const EDGE_GAP = 26;

export interface ThreatSource {
  readonly x: number;
  readonly z: number;
  readonly shooter: boolean;
}

export class CurbsideThreatIndicators {
  private readonly els: HTMLElement[] = [];
  private readonly shown: boolean[] = [];
  private readonly p = new THREE.Vector3();

  constructor(parent: HTMLElement) {
    const layer = document.createElement('div');
    layer.id = 'threats';
    for (let i = 0; i < MAX_CHEVRONS; i++) {
      const el = document.createElement('div');
      el.className = 'threat';
      el.innerHTML = '<i></i>';
      el.hidden = true;
      layer.append(el);
      this.els.push(el);
      this.shown.push(false);
    }
    parent.append(layer);
  }

  update(
    camera: THREE.PerspectiveCamera,
    threats: readonly ThreatSource[],
    px: number,
    pz: number,
    w: number,
    h: number,
    enabled: boolean,
    /** How far the land there is drawn above the flat world the game plays in, m (hills). */
    land?: (x: number, z: number) => number,
  ): void {
    let n = 0;
    if (enabled && w > 0 && h > 0) {
      const cx = w / 2;
      const cy = h / 2;
      const hx = Math.max(16, cx - EDGE_GAP);
      const hy = Math.max(16, cy - EDGE_GAP);
      for (let i = 0; i < threats.length && n < MAX_CHEVRONS; i++) {
        const t = threats[i];
        if (Math.abs(t.x - px) > RANGE || Math.abs(t.z - pz) > RANGE) continue;
        this.p.set(t.x, 1 + (land?.(t.x, t.z) ?? 0), t.z).project(camera);
        if (this.p.z < 1 && Math.abs(this.p.x) < 0.96 && Math.abs(this.p.y) < 0.94) continue;
        let dx = this.p.x * cx;
        let dy = -this.p.y * cy;
        if (this.p.z > 1) {
          dx = -dx;
          dy = -dy;
        }
        const k = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hy / Math.max(1e-6, Math.abs(dy)));
        const x = cx + dx * k;
        const y = cy + dy * k;
        const angle = Math.atan2(dx, -dy);
        const el = this.els[n];
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${angle.toFixed(3)}rad)`;
        if (el.classList.contains('shooter') !== t.shooter) el.classList.toggle('shooter', t.shooter);
        if (!this.shown[n]) {
          this.shown[n] = true;
          el.hidden = false;
        }
        n++;
      }
    }
    for (let i = n; i < MAX_CHEVRONS; i++) {
      if (!this.shown[i]) continue;
      this.shown[i] = false;
      this.els[i].hidden = true;
    }
  }
}
