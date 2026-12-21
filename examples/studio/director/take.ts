import type * as T from 'three/webgpu';
import { DirectorStage } from './stage';
import type { DirectorSequence } from '../../../src/experimental/directorSequence';
import { button, tag } from './ui';

export function playTake(
  root: HTMLElement,
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  ground: (x: number, z: number) => number,
  sequence: DirectorSequence,
  cue: (time: number, paused: boolean) => string,
  done: () => void,
) {
  const stage = new DirectorStage(scene, camera);
  const pose = camera.clone();
  let time = 0,
    paused = false;
  const caption = tag('div', '', 'subtitle');
  const pause = button('Pause shot', () => {
    paused = !paused;
    pause.textContent = paused ? 'Resume shot' : 'Pause shot';
  });
  const skip = button('Skip', finish);
  root.replaceChildren(caption, pause, skip);
  root.className = 'directorTake';
  document.body.classList.add('filming');
  function finish() {
    dispose();
    done();
  }
  function dispose() {
    document.body.classList.remove('filming');
    stage.dispose();
  }
  return {
    dispose,
    frame(dt: number) {
      if (time >= sequence.duration) {
        finish();
        return;
      }
      pose.position.copy(camera.position);
      pose.quaternion.copy(camera.quaternion);
      pose.up.copy(camera.up);
      pose.fov = camera.fov;
      caption.textContent = cue(time, paused || dt === 0);
      stage.show(sequence, time, ground);
      if (!paused) time += dt;
      return () => {
        camera.position.copy(pose.position);
        camera.quaternion.copy(pose.quaternion);
        camera.up.copy(pose.up);
        camera.fov = pose.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
      };
    },
  };
}
