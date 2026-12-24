/** The chart: the coast drawn once from the same heights as the land, with the boat and the people over it. */
import { BUOYS, heightAt, LIGHTHOUSE, STACKS, type Spot } from './layout';

const SPAN = 1330;

export class Chart {
  private readonly land: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private pulse = 0;
  constructor(private readonly canvas: HTMLCanvasElement, private readonly size = 280) {
    canvas.width = canvas.height = size;
    this.g = canvas.getContext('2d')!;
    this.land = this.drawLand();
  }

  private px(v: number): number {
    return (v / SPAN + 0.5) * this.size;
  }

  private drawLand(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    const n = (c.width = c.height = this.size);
    const g = c.getContext('2d')!;
    const img = g.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const h = heightAt(((x + 0.5) / n - 0.5) * SPAN, ((y + 0.5) / n - 0.5) * SPAN);
        // Land in buff, drying rock in green, then the blue of a chart lightening offshore.
        const [r, gr, b, a] = h > 0.6 ? [214, 190, 134, 235] : h > -1.2 ? [122, 150, 112, 220] : h > -6 ? [70, 134, 158, 190] : h > -14 ? [40, 96, 122, 150] : [22, 62, 84, 120];
        img.data.set([r, gr, b, a], (y * n + x) * 4);
      }
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#d6be86';
    for (const s of STACKS) g.fillRect(this.px(s.x) - 1.2, this.px(s.z) - 1.2, 2.6, 2.6);
    for (const b of BUOYS) {
      g.fillStyle = b.kind === 'buoy_port' ? '#ff5a44' : '#4be07f';
      g.fillRect(this.px(b.x) - 1, this.px(b.z) - 1, 2.4, 2.4);
    }
    return c;
  }

  draw(dt: number, boat: Spot & { yaw: number }, marks: readonly (Spot & { urgent: boolean })[], beam: number | null): void {
    const { g, size: n } = this;
    this.pulse = (this.pulse + dt) % 1.6;
    g.clearRect(0, 0, n, n);
    g.drawImage(this.land, 0, 0);
    const lx = this.px(LIGHTHOUSE.x), ly = this.px(LIGHTHOUSE.z);
    if (beam !== null) {
      g.fillStyle = 'rgb(255 236 170 / 0.34)';
      g.beginPath();
      g.moveTo(lx, ly);
      g.arc(lx, ly, n * 0.42, Math.PI / 2 - beam - 0.07, Math.PI / 2 - beam + 0.07);
      g.fill();
    }
    g.fillStyle = beam !== null ? '#ffe9a8' : '#51626b';
    g.beginPath();
    g.arc(lx, ly, 4, 0, 7);
    g.fill();
    for (const m of marks) {
      const x = this.px(m.x), y = this.px(m.z);
      g.strokeStyle = m.urgent ? '#ff8a5c' : '#ffd15c';
      g.lineWidth = 2.4;
      g.globalAlpha = 1 - this.pulse / 1.6;
      g.beginPath();
      g.arc(x, y, 5 + this.pulse * 11, 0, 7);
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = g.strokeStyle;
      g.beginPath();
      g.arc(x, y, 4.6, 0, 7);
      g.fill();
    }
    g.save();
    g.translate(this.px(boat.x), this.px(boat.z));
    g.rotate(Math.PI - boat.yaw);
    g.fillStyle = '#fff';
    g.strokeStyle = '#0b1a26';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -11);
    g.lineTo(6.5, 8);
    g.lineTo(0, 4.5);
    g.lineTo(-6.5, 8);
    g.closePath();
    g.stroke();
    g.fill();
    g.restore();
    this.canvas.dataset.ready = 'true';
  }
}
