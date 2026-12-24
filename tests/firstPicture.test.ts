import { afterEach, describe, expect, it, vi } from 'vitest';
import { FirstPicture, looksFlat } from '../src/core/firstPicture';

afterEach(() => vi.unstubAllGlobals());

const BLACK = [0, 0, 0, 255, 0, 0, 0, 255];
const SCENE = [10, 20, 30, 255, 90, 80, 70, 255];

function setup(refresh: 'always' | 'if-blank') {
  const doc = { hidden: false };
  vi.stubGlobal('document', doc);
  const seen = { pixels: BLACK as number[] | null, reads: 0 };
  const onBlank = vi.fn();
  const view = new FirstPicture({
    canvas: () => ({}) as HTMLCanvasElement,
    refresh,
    onBlank,
    read: () => (seen.reads++, seen.pixels),
  });
  view.start();
  const resize = vi.fn();
  const paint = (w = 393, h = 648) => view.beforeFrame(w, h, resize);
  return { view, doc, seen, onBlank, resize, paint, t0: performance.now() + 1500 };
}

describe('first picture', () => {
  it('allocates an uncovered surface again once, and ends at the real size even if the phone turns meanwhile', () => {
    const { doc, paint, resize } = setup('always');
    doc.hidden = true;
    paint();
    doc.hidden = false;
    paint(0, 0);
    paint();
    expect(resize).not.toHaveBeenCalled();
    paint();
    paint(852, 330);
    paint();
    expect(resize.mock.calls).toEqual([
      [391, 648],
      [852, 330],
    ]);
  });

  it('leaves the buffer alone when the picture is there, and stops reading', () => {
    const { view, seen, paint, resize, onBlank, t0 } = setup('if-blank');
    seen.pixels = SCENE;
    paint();
    view.afterFrame(t0);
    view.afterFrame(t0 + 5000);
    expect(view.active).toBe(false);
    expect(seen.reads).toBe(1);
    expect(resize).not.toHaveBeenCalled();
    expect(onBlank).not.toHaveBeenCalled();
  });

  it('refreshes a blank canvas before saying so, and says it once', () => {
    const { view, paint, resize, onBlank, t0 } = setup('if-blank');
    paint();
    for (let i = 0; i < 3; i++) view.afterFrame(t0 + i * 900);
    expect(onBlank).not.toHaveBeenCalled();
    paint();
    paint();
    expect(resize).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 6; i++) view.afterFrame(t0 + 10_000 + i * 900);
    expect(onBlank).toHaveBeenCalledTimes(1);
    expect(view.active).toBe(false);
  });

  it('looks again when asked to after a blank canvas, and stops once the picture is back', () => {
    const { view, seen, paint, resize, onBlank, t0 } = setup('always');
    const show = () => {
      for (let i = 0; i < 3; i++) paint();
    };
    show();
    for (let i = 0; i < 2; i++) view.afterFrame(t0 + i * 900);
    expect(onBlank).not.toHaveBeenCalled();
    view.afterFrame(t0 + 1800);
    expect(onBlank).toHaveBeenCalledTimes(1);
    view.start();
    expect(view.active).toBe(true);
    show();
    expect(resize).toHaveBeenCalledTimes(4);
    seen.pixels = SCENE;
    view.afterFrame(t0 + 3000);
    view.afterFrame(t0 + 5000);
    expect(onBlank).toHaveBeenCalledTimes(1);
    expect(seen.reads).toBe(4);
    expect(view.active).toBe(false);
  });

  it('raises nothing where the browser refuses to read the canvas back', () => {
    const { view, seen, paint, onBlank, t0 } = setup('if-blank');
    seen.pixels = null;
    paint();
    view.afterFrame(t0);
    expect(view.active).toBe(false);
    expect(onBlank).not.toHaveBeenCalled();
  });

  it('tells a dark scene from a cleared canvas', () => {
    expect(looksFlat(BLACK)).toBe(true);
    expect(looksFlat([0, 0, 0, 0, 90, 80, 70, 0])).toBe(true);
    // One colour all over is flat, whatever the colour: a cleared sky-blue canvas is not a picture.
    expect(looksFlat([11, 12, 16, 255, 11, 12, 16, 255])).toBe(true);
    expect(looksFlat([100, 150, 200, 255, 101, 150, 201, 255])).toBe(true);
    expect(looksFlat([2, 3, 6, 255, 5, 9, 12, 255])).toBe(false);
  });
});
