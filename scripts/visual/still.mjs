/**
 * Hold a page still. A game's picture depends on when it was taken: how long loading took, how many frames were drawn,
 * what `Math.random` said. This takes the clock and the dice over from outside, so no game needs a special mode.
 *
 *  - While the page loads, time stands still: frames run (loaders wait for them) but none of them advances the game.
 *  - Frames stop with the first one after which the page is `ready`. A game does a little on every frame, whatever the
 *    clock says (it puts one more car on the road), so how many it has drawn must not depend on the machine either.
 *  - `step(page, 90)` then plays exactly 90 frames of 1/60 s each, one at a time.
 *  - `Math.random` is a seeded sequence, started again by `reseed(page)` once loading is over: how many numbers were
 *    drawn before that depends on which file arrived first.
 *
 *   await holdStill(page, { ready: () => window.game?.frames >= 1 });
 *   await page.goto(url);
 *   await held(page);
 *   …put it where the picture is taken…
 *   await reseed(page);
 *   await step(page, 90);
 *   const picture = await grab(page, 480);
 */

/** Before `page.goto`: every page and reload of this tab gets the held clock. `ready` runs in the page. */
export async function holdStill(page, { ready, seed = 1 }) {
  await page.addInitScript({ content: `window.__stillReady = ${ready};` });
  await page.addInitScript((seed0) => {
    // Any fixed moment will do. It decides the moon and the stars where a page asks for today's date.
    const EPOCH = Date.UTC(2026, 5, 21, 12);
    let now = 1000;
    let state = seed0 >>> 0;
    const native = window.requestAnimationFrame.bind(window);
    const RealDate = Date;
    performance.now = () => now;
    class HeldDate extends RealDate {
      constructor(...args) {
        if (args.length) super(...args);
        else super(EPOCH + now);
      }
      static now() {
        return Math.floor(EPOCH + now);
      }
    }
    window.Date = HeldDate;
    // mulberry32, as in src/core/random.ts.
    Math.random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    let queue = new Map();
    let id = 0;
    let held = false;
    window.requestAnimationFrame = (callback) => {
      queue.set(++id, callback);
      return id;
    };
    window.cancelAnimationFrame = (n) => void queue.delete(n);
    const runFrame = () => {
      const due = queue;
      queue = new Map();
      for (const [n, callback] of due) {
        // A callback may cancel one that is due after it in the same frame.
        due.delete(n);
        try {
          callback(now);
        } catch (e) {
          reportError(e);
        }
      }
    };
    const pump = () => {
      if (held) return;
      runFrame();
      held = !!window.__stillReady();
      native(pump);
    };
    native(pump);

    /** Every canvas with a GPU context, and which renderer that is. */
    const canvases = new Map();
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const context = getContext.call(this, type, ...rest);
      if (context && /^webg/.test(type)) canvases.set(this, type === 'webgpu' ? 'webgpu' : 'webgl');
      return context;
    };
    /** The canvas the scene is drawn on: the biggest one showing. */
    const sceneCanvas = () => {
      let best = null;
      let area = 0;
      for (const c of canvases.keys()) {
        const r = c.getBoundingClientRect();
        if (c.isConnected && r.width * r.height > area) {
          area = r.width * r.height;
          best = c;
        }
      }
      return best;
    };

    window.__still = {
      reseed(value) {
        state = value >>> 0;
      },
      get held() {
        return held;
      },
      /** Called before each frame: for a page that only draws when something changed. */
      redraw: null,
      /** Play `count` frames of `ms` each. With a width, returns the last one's picture, shrunk to it. */
      async step(count, ms, width) {
        let picture = null;
        for (let i = 0; i < count; i++) {
          now += ms;
          // In a real frame, so the browser presents it and collects what the GPU has finished with.
          await new Promise((done) =>
            native(() => {
              this.redraw?.();
              runFrame();
              // The drawn picture is only there to read until this task ends.
              if (width && i === count - 1) picture = read(width);
              done();
            }),
          );
          // Finished loads, compiles and readbacks get their turn between frames.
          await new Promise((done) => setTimeout(done, 0));
        }
        return picture;
      },
    };
    function read(width) {
      const from = sceneCanvas();
      if (!from) return null;
      const height = Math.round((width * from.height) / from.width);
      const to = document.createElement('canvas');
      to.width = width;
      to.height = height;
      const g = to.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      // Behind the canvas the page is black: a see-through canvas looks the way it does on screen.
      g.fillRect(0, 0, width, height);
      g.drawImage(from, 0, 0, width, height);
      const { data } = g.getImageData(0, 0, width, height);
      let text = '';
      for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
      return { data: btoa(text), width, height, backend: canvases.get(from) };
    }
  }, seed);
}

/** Wait until the page is ready and its frames have stopped, and what it still had on its way has arrived. */
export async function held(page) {
  await page.waitForFunction(() => window.__still.held, null, { polling: 250 });
  await page.waitForLoadState('networkidle');
  // Decoding and workers go on after the last byte. This is real time: only the page's own clock stands still.
  await page.waitForTimeout(1000);
}

/** Start the random sequence again. */
export const reseed = (page, seed = 1) => page.evaluate((n) => window.__still.reseed(n), seed);

/** Play `frames` frames of `ms` milliseconds each. */
export async function step(page, frames, ms = 1000 / 60) {
  // In parts: one long evaluate would hide which frame a page hung on.
  for (let left = frames; left > 0; left -= 30) await page.evaluate(([n, t]) => window.__still.step(n, t), [Math.min(30, left), ms]);
}

/** What a page does before each frame, for one that only draws when something changed. Runs in the page. */
export const redrawWith = (page, fn) => page.evaluate(`void (window.__still.redraw = ${fn ? String(fn) : 'null'})`);

/**
 * Draw one more frame without letting time pass (or `ms` of it), and read the scene's canvas from it, `width` pixels
 * wide: `{ data, width, height, backend }`, RGBA. The HUD is not in it.
 */
export async function grab(page, width, ms = 0) {
  const picture = await page.evaluate(([w, t]) => window.__still.step(1, t, w), [width, ms]);
  if (!picture) throw new Error('no 3D canvas on the page');
  return { ...picture, data: new Uint8ClampedArray(Buffer.from(picture.data, 'base64')) };
}
