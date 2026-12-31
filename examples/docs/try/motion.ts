import { Animator } from '../../../src/animation/animator';
import { motions, walkingGraph } from '../../studio/motion/document';
import { element, type Example } from './panel';

const motion: Example = ({ range, view, say, watch }) => {
  const speed = range('Speed in m/s', 0, 5.5, 0.1, 1.6);
  const graph = walkingGraph();
  const clips = motions(graph);
  watch(() => {
    // Start at this speed so the diagram shows the settled mix, independent of the last drag.
    const player = new Animator(clips, { ...graph, params: { ...graph.params, speed: speed() } });
    player.update(1 / 60);
    const layer = player.inspect()[0];
    view.replaceChildren();
    for (const clip of ['Idle', 'Walk', 'Run']) {
      const weight = layer.motions.find((m) => m.name === clip)?.weight ?? 0;
      const label = element('label', clip),
        meter = element('meter');
      meter.value = weight;
      label.append(meter, element('b', Math.round(100 * weight) + '%'));
      view.append(label);
    }
    say(
      layer.state +
        ' · ' +
        layer.motions
          .filter((m) => m.weight > 0)
          .map((m) => m.name)
          .join(' + '),
    );
  });
};
export default motion;
