import { PerspectiveCamera, Mesh, BoxGeometry, MeshStandardNodeMaterial, Scene } from 'three/webgpu';
import { allAtOnce } from 'fresnel-engine';
import * as x from 'fresnel-engine/experimental';

const crate = () => new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardNodeMaterial({ color: 0x9a6b3f }));

/** Break a crate where it was hit, a little in each frame, and let its pieces fall. */
export async function breakCrate() {
  const scene = new Scene(), camera = new PerspectiveCamera(), box = crate();
  box.position.y = 0.5;
  box.updateMatrixWorld();
  const pieces = new x.BrokenPieces(x.brokenPiecesFor('phone')), work = new x.InFrames();
  scene.add(box, pieces.mesh);
  const making = work.add(x.breakModel(x.meshArrays(box), { pieces: 12, impact: [0.5, 0, 0], apart: false }));
  let frames = 0;
  while (work.waiting) {
    work.frame(1);
    frames++;
  }
  const model = await making;
  box.visible = false;
  const count = pieces.add(model, box.matrixWorld, { impact: [0.5, 0.5, 0] });
  for (let i = 0; i < 60; i++) pieces.update(1 / 60, camera.position);
  const hit = pieces.hit({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 });
  pieces.dispose();
  return { count, frames: frames > 0, how: model.how, lies: hit ? hit.point.y < 1.5 : null };
}

/** Cut a crate in two, and one half again. */
export function cutCrate() {
  const halves = allAtOnce(x.sliceModel(x.meshArrays(crate()), [0, 1, 0], 0.1));
  const again = allAtOnce(x.breakModel(x.pieceMesh(halves, 0), { pieces: 4 }));
  return { halves: halves.pieces.map((p) => Math.round(p.volume * 100) / 100), again: again.pieces.length };
}

/** Break it while building the game, and keep the pieces in a file beside the model. */
export function keepPieces() {
  const file = x.packBroken(allAtOnce(x.breakModel(x.meshArrays(crate()), { pieces: 8 })));
  const back = x.unpackBroken(file);
  return { kilobytes: Math.round(file.byteLength / 1024), pieces: back.pieces.length };
}
