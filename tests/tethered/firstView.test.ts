import { afterEach, it, vi, expect } from 'vitest';
import { FirstView } from '../../examples/tethered/src/client/firstView.ts';
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const pixels = new Uint8ClampedArray([0, 0, 0, 255]);
  const context = { drawImage: vi.fn(), clearRect: vi.fn(), getImageData: () => ({ data: pixels }) };
  const visibility = { hidden: false, createElement: () => ({ getContext: () => context }) };
  vi.stubGlobal('document', visibility);
  const warning = { hidden: true };
  const view = new FirstView({} as HTMLCanvasElement, warning as HTMLElement);
  view.start();
  const resize = vi.fn();
  const paint = (w = 393, h = 648) => view.beforeFrame(w, h, resize);
  return { view, warning, pixels, context, visibility, resize, paint };
}

it('refreshes an exposed surface once and restores the actual dimensions even if the phone rotates', () => {
  const { visibility, paint, resize } = setup();
  visibility.hidden = true;
  paint();
  visibility.hidden = false;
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
it('offers a non-destructive retry only after sustained blank frames and stops sampling on recovery', () => {
  const { view, paint, pixels, warning, context } = setup();
  paint();
  paint();
  paint();
  const now = performance.now() + 1500;
  view.afterFrame(now);
  view.afterFrame(now + 850);
  expect(warning.hidden).toBe(true);
  view.afterFrame(now + 1700);
  expect(warning.hidden).toBe(false);
  view.start();
  paint();
  paint();
  paint();
  pixels[1] = 60;
  view.afterFrame(now + 3000);
  view.afterFrame(now + 5000);
  expect(warning.hidden).toBe(true);
  expect(context.drawImage).toHaveBeenCalledTimes(4);
});
