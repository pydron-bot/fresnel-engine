import { describe, expect, it } from 'vitest';
import { LookDrag } from '../external/storm-rescue/src/drag';

function picture() {
  const held = new Set<number>();
  const turned: [number, number][] = [];
  const el = Object.assign(new EventTarget(), {
    setPointerCapture: (id: number) => void held.add(id),
    hasPointerCapture: (id: number) => held.has(id),
  }) as unknown as HTMLElement;
  const drag = new LookDrag(el, (dx, dy) => turned.push([dx, dy]));
  const send = (type: string, pointerId: number, clientX = 0, clientY = 0): void => {
    if (type !== 'pointerdown' && type !== 'pointermove') held.delete(pointerId);
    el.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX, clientY }));
  };
  return { drag, held, turned, send };
}

describe('Storm Rescue: dragging to look round', () => {
  it('follows the first finger and ignores a second', () => {
    const p = picture();
    p.send('pointerdown', 1, 10, 10);
    p.send('pointerdown', 2, 300, 50);
    p.send('pointermove', 2, 340, 50);
    p.send('pointermove', 1, 14, 9);
    expect(p.turned).toEqual([[4, -1]]);
  });

  it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('lets go on %s', (type) => {
    const p = picture();
    p.send('pointerdown', 1);
    p.send(type, 1);
    p.send('pointermove', 1, 50);
    expect(p.turned).toEqual([]);
  });

  it('a finger whose release never came makes way for the next one', () => {
    const p = picture();
    p.send('pointerdown', 1);
    p.held.delete(1); // the browser let go of it and said nothing
    p.send('pointerdown', 2, 100, 100);
    p.send('pointermove', 2, 103, 100);
    expect(p.turned).toEqual([[3, 0]]);
  });

  it('a pause lets go', () => {
    const p = picture();
    p.send('pointerdown', 1);
    p.drag.reset();
    p.send('pointermove', 1, 50);
    expect(p.turned).toEqual([]);
  });
});
