/**
 * Fresnel Engine — virtual-controller skins (`src/input/skin.ts`). A skin is plain CSS over the
 * controller's DOM (`.touch-layer`, `.stick-zone/.stick-base/.stick-knob/.stick-arrow`,
 * `.aim-zone/.aim-base/.aim-knob`, `.pedal-pad/.pedal/.pedal-gas|brake|hand/.pedal-chord`, `.tbtn`),
 * keyed by the layer's `data-mode`, `data-hand` (`left` mirrors), `data-steer` and the tuned
 * `--stick-r`, `--aim-r`, `--pedal-scale`. Games ship their own (Curbside's is its original
 * `touch.css`); `DEFAULT_CONTROLLER_SKIN` is a neutral one with six button slots (`vc-slot-1..6`)
 * fanned round the bottom-right corner (bottom-left left-handed).
 */

/** Install `css` once per `id` (a `<style data-fresnel-skin=id>` in `<head>`). Returns the element. */
export function installControllerSkin(css: string = DEFAULT_CONTROLLER_SKIN, id = 'default'): HTMLStyleElement | null {
  if (typeof document === 'undefined') return null;
  const existing = document.head.querySelector<HTMLStyleElement>(`style[data-fresnel-skin="${id}"]`);
  if (existing) return existing;
  const style = document.createElement('style');
  style.dataset.fresnelSkin = id;
  style.textContent = css;
  document.head.append(style);
  return style;
}

/** A neutral skin: grey sticks, white-rimmed buttons, green/red/amber pedals. Visible while the layer has `data-visible="true"`. */
export const DEFAULT_CONTROLLER_SKIN = `
:root {
  --safe-t: env(safe-area-inset-top, 0px); --safe-r: env(safe-area-inset-right, 0px);
  --safe-b: env(safe-area-inset-bottom, 0px); --safe-l: env(safe-area-inset-left, 0px);
  --edge-t: max(8px, var(--safe-t)); --edge-r: max(12px, var(--safe-r));
  --edge-b: max(10px, var(--safe-b)); --edge-l: max(12px, var(--safe-l));
}
.touch-layer { display: none; position: fixed; inset: 0; z-index: 10; touch-action: none; -webkit-user-select: none; user-select: none;
  --pad-w: 204px; --pad-h: 178px; font: 800 10px/1 system-ui, sans-serif; }
.touch-layer[data-visible='true'] { display: block; }
.stick-zone, .aim-zone { position: fixed; top: 0; bottom: 0; width: 50%; touch-action: none; }
.stick-zone { left: 0; } .aim-zone { right: 0; }
.touch-layer[data-hand='left'] .stick-zone { left: auto; right: 0; }
.touch-layer[data-hand='left'] .aim-zone { right: auto; left: 0; }
.stick-base, .aim-base { position: fixed; left: 0; top: 0; border-radius: 50%; pointer-events: none; will-change: transform; }
.stick-base { width: calc(2 * var(--stick-r, 58px)); height: calc(2 * var(--stick-r, 58px));
  margin: calc(-1 * var(--stick-r, 58px)) 0 0 calc(-1 * var(--stick-r, 58px));
  border: 2px solid rgb(255 255 255 / 0.4); background: rgb(0 0 0 / 0.2); opacity: 0.42; transition: opacity 0.15s; }
.stick-base.active { opacity: 1; transition: none; } .stick-base.active.over, .aim-base.active.over { opacity: 0.55; }
.stick-knob, .aim-knob { position: absolute; left: 50%; top: 50%; border-radius: 50%; will-change: transform; }
.stick-knob { width: 54px; height: 54px; margin: -27px 0 0 -27px; background: #d9dde6; opacity: 0.85; }
.stick-arrow { position: absolute; inset: -15px; border-radius: 50%; transform: rotate(var(--dir, 0rad)); opacity: 0; }
.stick-arrow::before { content: ''; position: absolute; left: 50%; top: 0; margin-left: -9px; border: 9px solid transparent; border-top: 0; border-bottom: 12px solid #fff; }
.touch-layer[data-steer='point'] .stick-base.aiming .stick-arrow { opacity: 1; }
.aim-base { width: calc(2 * var(--aim-r, 52px)); height: calc(2 * var(--aim-r, 52px));
  margin: calc(-1 * var(--aim-r, 52px)) 0 0 calc(-1 * var(--aim-r, 52px)); border: 2px dashed rgb(255 255 255 / 0.6); opacity: 0; }
.aim-base.resting { left: auto; top: auto; right: calc(var(--edge-r) + 172px); bottom: calc(var(--edge-b) + 6px); margin: 0; transform: none !important; opacity: 0.38; }
.touch-layer[data-hand='left'] .aim-base.resting { right: auto; left: calc(var(--edge-l) + 172px); }
.aim-base.active { opacity: 1; } .aim-base.firing { border-style: solid; border-color: #ff6a3d; }
.aim-knob { width: 46px; height: 46px; margin: -23px 0 0 -23px; padding: 9px; color: #fff; background: rgb(0 0 0 / 0.5); border: 2px solid #fff; }
.tbtn, .pedal { --accent: #fff; position: fixed; display: grid; place-items: center; align-content: center; border-radius: 50%; color: #fff;
  border: 2.5px solid var(--accent); background: rgb(10 10 14 / 0.5); touch-action: none; transition: transform 0.08s; }
.tbtn svg, .pedal svg { display: block; width: 24px; height: 24px; }
.tbtn.pressed, .pedal.pressed { transform: scale(0.9); background: color-mix(in srgb, var(--accent) 70%, rgb(0 0 0 / 0.4)); transition: none; }
.tbtn.vc-slot-1 { right: var(--edge-r); bottom: var(--edge-b); width: 92px; height: 92px; }
.tbtn.vc-slot-2 { right: calc(var(--edge-r) + 106px); bottom: calc(var(--edge-b) + 8px); width: 54px; height: 54px; }
.tbtn.vc-slot-3 { right: calc(var(--edge-r) + 18px); bottom: calc(var(--edge-b) + 106px); width: 60px; height: 60px; }
.tbtn.vc-slot-4 { right: calc(var(--edge-r) + 106px); bottom: calc(var(--edge-b) + 74px); width: 56px; height: 56px; }
.tbtn.vc-slot-5 { right: calc(var(--edge-r) + var(--pad-w) + 14px); bottom: calc(var(--edge-b) + 4px); width: 66px; height: 66px; }
.tbtn.vc-slot-6 { right: calc(var(--edge-r) + var(--pad-w) + 20px); bottom: calc(var(--edge-b) + 82px); width: 54px; height: 54px; }
.touch-layer[data-hand='left'] .tbtn.vc-slot-1 { right: auto; left: var(--edge-l); }
.touch-layer[data-hand='left'] .tbtn.vc-slot-2 { right: auto; left: calc(var(--edge-l) + 106px); }
.touch-layer[data-hand='left'] .tbtn.vc-slot-3 { right: auto; left: calc(var(--edge-l) + 18px); }
.touch-layer[data-hand='left'] .tbtn.vc-slot-4 { right: auto; left: calc(var(--edge-l) + 106px); }
.touch-layer[data-hand='left'] .tbtn.vc-slot-5 { right: auto; left: calc(var(--edge-l) + var(--pad-w) + 14px); }
.touch-layer[data-hand='left'] .tbtn.vc-slot-6 { right: auto; left: calc(var(--edge-l) + var(--pad-w) + 20px); }
.pedal-pad { position: fixed; right: var(--edge-r); bottom: var(--edge-b); width: var(--pad-w); height: var(--pad-h); touch-action: none;
  transform: scale(var(--pedal-scale, 1)); transform-origin: right bottom; }
.pedal-pad::before { content: ''; position: absolute; --k: calc(-1 / var(--pedal-scale, 1)); inset: -6px calc(var(--k) * var(--edge-r)) calc(var(--k) * var(--edge-b)) -6px; }
.pedal { position: absolute; pointer-events: none; }
.pedal-gas { --accent: #3ddc84; right: 0; bottom: 0; width: 98px; height: 98px; }
.pedal-brake { --accent: #ff4d5e; left: 0; bottom: 4px; width: 80px; height: 80px; }
.pedal-hand { --accent: #ffb02e; right: 16px; top: 0; width: 66px; height: 66px; }
.pedal-chord { position: absolute; right: 24px; top: 51px; width: 50px; height: 46px; display: grid; place-items: center; border-radius: 10px;
  pointer-events: none; border: 1.5px solid rgb(255 255 255 / 0.6); color: #fff; font-size: 8px; background: rgb(255 255 255 / 0.15); }
.pedal-chord.pressed { background: rgb(255 255 255 / 0.6); }
.touch-layer[data-hand='left'] .pedal-pad { right: auto; left: var(--edge-l); transform-origin: left bottom; }
.touch-layer[data-hand='left'] .pedal-pad::before { inset: -6px -6px calc(var(--k) * var(--edge-b)) calc(var(--k) * var(--edge-l)); }
.touch-layer[data-hand='left'] .pedal-gas { right: auto; left: 0; }
.touch-layer[data-hand='left'] .pedal-brake { left: auto; right: 0; }
.touch-layer[data-hand='left'] .pedal-hand { right: auto; left: 16px; }
.touch-layer[data-hand='left'] .pedal-chord { right: auto; left: 24px; }
`;
