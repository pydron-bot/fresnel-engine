/** Drag on the picture to look round. One finger at a time, and never stuck: a finger whose release got lost is gone. */
export class LookDrag {
  private finger = -1;
  private x = 0;
  private y = 0;

  constructor(private readonly on: HTMLElement, private readonly turn: (dx: number, dy: number) => void) {
    on.addEventListener('pointerdown', this.down);
    on.addEventListener('pointermove', this.move);
    for (const type of RELEASES) on.addEventListener(type, this.up);
  }

  /** Let go, whatever is still down. */
  reset(): void {
    this.finger = -1;
  }

  dispose(): void {
    this.on.removeEventListener('pointerdown', this.down);
    this.on.removeEventListener('pointermove', this.move);
    for (const type of RELEASES) this.on.removeEventListener(type, this.up);
  }

  private readonly down = (e: PointerEvent): void => {
    if (this.finger !== -1 && this.on.hasPointerCapture(this.finger)) return;
    this.finger = e.pointerId;
    this.x = e.clientX;
    this.y = e.clientY;
    this.on.setPointerCapture(e.pointerId);
  };

  private readonly move = (e: PointerEvent): void => {
    if (e.pointerId !== this.finger) return;
    this.turn(e.clientX - this.x, e.clientY - this.y);
    this.x = e.clientX;
    this.y = e.clientY;
  };

  private readonly up = (e: PointerEvent): void => {
    if (e.pointerId === this.finger) this.finger = -1;
  };
}

const RELEASES = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
