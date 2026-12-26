import {
  setPowerGrid,
  clearPowerGrid,
  hasPower,
  headlightMode,
  setHeadlightMode,
  headlightWash,
  headlightWetStreak,
  deferredHeadlightsNode,
  lampFieldSteps,
  lampHeads,
} from 'fresnel-engine/urban';
import { allAtOnce } from 'fresnel-engine';
import { drawLaunchImages, watchOffline, offlineText } from 'fresnel-engine/offline';
import { PerspectiveCamera, DepthTexture, Texture } from 'three/webgpu';
import { texture, uniform, vec3 } from 'three/tsl';

/** Cut power to the first of two blocks and restore the previous mode when leaving the scene. */
export function lightsOut() {
  setPowerGrid(0, 0, 20, 2, 1, new Uint8Array([0, 255]));
  try {
    return [hasPower(10, 10), hasPower(30, 10)];
  } finally {
    clearPowerGrid();
  }
}

/** Look up which street lamps reach each square of a block. A running game can yield between the steps. */
export function lampTable() {
  const heads = lampHeads([{ x: 0, z: 0 }, { x: 40, z: 0, heading: Math.PI }]);
  const field = allAtOnce(lampFieldSteps(heads, -24, -24, 72, 24));
  return { cols: field.cols, rows: field.rows, numbers: field.slots.length };
}

/** Construct both lighting graphs. Supply the pass textures when drawing a deferred frame. */
export function lowBeams() {
  const camera = new PerspectiveCamera(),
    depth = new DepthTexture(16, 16),
    normals = new Texture();
  const previous = headlightMode();
  try {
    setHeadlightMode('surface');
    const wash = headlightWash(vec3(0), vec3(0, 1, 0));
    const streak = headlightWetStreak(vec3(0), uniform(camera.position));
    setHeadlightMode('deferred');
    const pass = deferredHeadlightsNode(
      texture(depth),
      texture(normals),
      uniform(camera.projectionMatrixInverse),
      uniform(camera.matrixWorld),
      uniform(camera.position),
    );
    return [wash.isNode, streak.isNode, pass.isNode];
  } finally {
    setHeadlightMode(previous);
    depth.dispose();
    normals.dispose();
  }
}

/** On devices that support launch pictures, prepare them before installation. Stop listening when leaving. */
export async function homeScreen() {
  const status = document.body.appendChild(document.createElement('output'));
  status.value = 'Checking offline status…';
  const stop = watchOffline((info) => (status.value = offlineText(info)));
  try {
    await drawLaunchImages({ background: '#12212b' });
    return {
      message: status.value,
      pictures: document.querySelectorAll('link[rel=apple-touch-startup-image]').length,
    };
  } finally {
    stop();
    status.remove();
  }
}
