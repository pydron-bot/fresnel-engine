import { canonicalStack, visibleStack, stackExamples } from '../../../src/experimental/materialsShelf/stack';
import type { Example } from './panel';

const layers: Example = ({ select, range, steps, watch, say }) => {
  const tier = select('Preview', ['High', 'Phone']);
  const amount = range('Rust amount (%)', 0, 100, 5, 80);
  const order = select('First overlay', ['Rust', 'Steel']);
  const pickup = stackExamples.find((s) => s.recipe === 'paint_plain')!;
  watch(() => {
    const stack = canonicalStack(pickup.stack);
    stack[0].amount = amount() / 100;
    if (order() === 'Steel') stack.reverse();
    const visible = visibleStack(stack, tier() === 'Phone');
    steps(
      ['Paint', ...visible.map((layer) => (layer.recipe === 'rust' ? 'Rust ' + amount() + '%' : 'Steel'))],
      1,
    );
    say(
      tier() +
        ' · ' +
        visible.length +
        (visible.length === 1 ? ' overlay' : ' overlays') +
        ' above the paint',
    );
  });
};
export default layers;
