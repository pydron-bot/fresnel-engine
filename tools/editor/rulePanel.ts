import type { VisualRule, VisualTrigger } from '../../src/experimental/visual';

/** A constrained pair of blocks keeps runtime behavior portable in scene JSON. */
export function rulePanel(rule: VisualRule | undefined, save: (value?: VisualRule) => void) {
  const card = document.createElement('details');
  card.className = 'rule';
  card.open = !!rule;
  const summary = document.createElement('summary');
  summary.textContent = rule ? 'Play rule · enabled' : '＋ Add Play rule';
  const event = document.createElement('select');
  event.id = 'ruleEvent';
  event.setAttribute('aria-label', 'When');
  for (const [value, name] of [
    ['near', 'Player approaches'],
    ['start', 'Play starts'],
    ['jump', 'Player jumps'],
    ['delay', 'Time elapses'],
  ])
    event.add(new Option(name, value));
  event.value = rule?.trigger.when ?? 'near';
  const amount = document.createElement('input');
  amount.id = 'ruleAmount';
  amount.type = 'number';
  amount.step = 'any';
  amount.min = '0.01';
  const unit = document.createElement('label');
  const configure = () => {
    unit.hidden = !['near', 'delay'].includes(event.value);
    unit.replaceChildren(event.value === 'near' ? 'Radius (m)' : 'Seconds', amount);
    amount.max = event.value === 'near' ? '1000' : '3600';
    amount.value = event.value === 'near' ? '3' : '1';
  };
  configure();
  if (rule?.trigger.when === 'near') amount.value = String(rule.trigger.meters);
  if (rule?.trigger.when === 'delay') amount.value = String(rule.trigger.seconds);
  event.onchange = configure;
  const action = document.createElement('select');
  action.id = 'ruleAction';
  action.setAttribute('aria-label', 'Then');
  action.add(new Option('Change color', 'tint'));
  action.add(new Option('Open box + collider', 'open'));
  action.value = rule?.action.do ?? 'tint';
  const color = document.createElement('input');
  color.id = 'ruleTint';
  color.type = 'color';
  color.value = rule?.action.do === 'tint' ? rule.action.color : '#ff922e';
  color.setAttribute('aria-label', 'New color');
  color.hidden = action.value !== 'tint';
  action.onchange = () => (color.hidden = action.value !== 'tint');
  const button = document.createElement('button');
  button.textContent = rule ? 'Update rule' : 'Apply rule';
  button.id = 'ruleApply';
  button.onclick = () => {
    if (!unit.hidden && !amount.reportValidity()) return;
    const trigger: VisualTrigger =
      event.value === 'near'
        ? { when: 'near', meters: amount.valueAsNumber }
        : event.value === 'delay'
          ? { when: 'delay', seconds: amount.valueAsNumber }
          : { when: event.value === 'jump' ? 'jump' : 'start' };
    save({ trigger, action: action.value === 'tint' ? { do: 'tint', color: color.value } : { do: 'open' } });
  };
  amount.required = true;
  card.append(summary, 'When', event, unit, '↓ Then', action, color, button);
  if (rule) {
    const remove = document.createElement('button');
    remove.id = 'ruleRemove';
    remove.textContent = 'Remove rule';
    remove.onclick = () => save();
    card.append(remove);
  }
  const help = document.createElement('small');
  help.textContent =
    'Fires once per Studio Play. Open hides this box and removes its collision. Children stay in place.';
  card.append(help);
  return card;
}
