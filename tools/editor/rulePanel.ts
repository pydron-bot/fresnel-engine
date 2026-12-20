import {
  MAX_RULE_STEPS,
  validateVisualRule,
  type VisualAction,
  type VisualRule,
  type VisualTrigger,
} from '../../src/experimental/visual';

/** A bounded timeline of blocks keeps runtime behavior portable in scene JSON. */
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
  const timeline = document.createElement('div');
  const status = document.createElement('output');
  status.setAttribute('aria-live', 'polite');
  const steps: { seconds: number; action: VisualAction }[] = structuredClone([
    { seconds: 0, action: rule?.action ?? { do: 'tint', color: '#ff922e' } },
    ...(rule?.then ?? []),
  ]);
  const add = document.createElement('button');
  add.id = 'ruleAdd';
  add.textContent = '＋ Wait and act';
  add.onclick = () => {
    steps.push({ seconds: 1, action: { do: 'glow', color: '#25d497' } });
    draw();
  };
  function draw() {
    status.textContent = '';
    timeline.replaceChildren();
    steps.forEach((step, i) => {
      const block = document.createElement('section');
      block.className = 'ruleStep';
      block.append('↓ Action ' + (i + 1));
      if (i) {
        const wait = document.createElement('input');
        wait.type = 'number';
        wait.min = '0.001';
        wait.max = '3600';
        wait.step = 'any';
        wait.value = String(step.seconds);
        wait.setAttribute('aria-label', 'Wait ' + (i + 1) + ' seconds');
        wait.oninput = () => (step.seconds = wait.valueAsNumber);
        const label = document.createElement('label');
        label.append('Wait (s)', wait);
        block.append(label);
      }
      const action = document.createElement('select');
      action.id = i ? 'ruleAction' + i : 'ruleAction';
      action.setAttribute('aria-label', i ? 'Action ' + (i + 1) : 'Then');
      action.add(new Option('Change color', 'tint'));
      action.add(new Option('Set glow', 'glow'));
      action.add(new Option('Open box + collider', 'open'));
      action.value = step.action.do;
      const color = document.createElement('input');
      color.id = i ? 'ruleTint' + i : 'ruleTint';
      color.type = 'color';
      color.value = step.action.do === 'open' ? '#ff922e' : step.action.color;
      color.setAttribute('aria-label', i ? 'Action ' + (i + 1) + ' color' : 'New color');
      color.hidden = action.value === 'open';
      const change = () => {
        color.hidden = action.value === 'open';
        step.action =
          action.value === 'open'
            ? { do: 'open' }
            : { do: action.value === 'tint' ? 'tint' : 'glow', color: color.value };
      };
      action.onchange = change;
      color.oninput = change;
      block.append(action, color);
      if (i) {
        const remove = document.createElement('button');
        remove.textContent = 'Delete step ' + (i + 1);
        remove.onclick = () => {
          steps.splice(i, 1);
          draw();
        };
        block.append(remove);
      }
      timeline.append(block);
    });
    add.disabled = steps.length >= MAX_RULE_STEPS;
  }
  draw();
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
    const value: VisualRule = { trigger, action: steps[0].action };
    if (steps.length > 1) value.then = steps.slice(1);
    try {
      validateVisualRule(value);
    } catch (error) {
      status.textContent = (error as Error).message;
      return;
    }
    save(value);
  };
  amount.required = true;
  card.append(summary, 'When', event, unit, timeline, add, status, button);
  if (rule) {
    const remove = document.createElement('button');
    remove.id = 'ruleRemove';
    remove.textContent = 'Remove rule';
    remove.onclick = () => save();
    card.append(remove);
  }
  const help = document.createElement('small');
  help.textContent =
    'Runs once per Play. Each wait starts after the prior action. Open hides this box and removes its collision. Black disables glow.';
  card.append(help);
  return card;
}
