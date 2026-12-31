import { runGraph, type GraphActions } from '../../studio/logic/graph';
import { bellGate } from '../../studio/logic/sample';
import type { Example } from './panel';

const gate: Example = ({ range, steps, say, watch, button }) => {
  const threshold = range('Counts to open', 1, 6, 1, 3);
  let elapsed = 0;
  function draw() {
    const graph = bellGate();
    for (const block of graph.blocks) if (block.kind === 'condition') block.atLeast = threshold();
    const step = runGraph(graph);
    let height = 0,
      count = 0,
      event = '';
    const actions: GraphActions = {
      move(h) {
        height = h;
      },
      // This preview stays silent and does not open a second scene.
      sound(cue) {
        event = cue;
      },
      travel(change) {
        event = change.target;
      },
    };
    for (let second = 0; second <= elapsed; second++) count = step(second, 10, actions);
    steps(['Start', 'Timer', 'Count ' + count, height ? 'Open' : 'Shut'], height ? 3 : elapsed ? 2 : 1);
    say(
      elapsed +
        ' s · ' +
        (height
          ? 'Gate raised ' + height + ' m · ' + event
          : 'Waiting for ' + (threshold() - count) + ' more'),
    );
    next.disabled = height > 0;
  }
  const next = button('Advance 1 s', () => {
    elapsed++;
    draw();
  });
  watch(() => {
    elapsed = 0;
    draw();
  });
};
export default gate;
