import {
  canonicalGraph,
  graphType,
  MAX_SURFACE_NODES,
  starterGraph,
  type SurfaceGraph,
  type SurfaceNode,
} from '../../src/experimental/shaderGraph';

const kinds: Record<SurfaceNode['kind'], string> = {
  color: 'Color',
  scalar: 'Number',
  bands: 'Bands',
  checker: 'Checker',
  invert: 'Invert',
  multiply: 'Multiply',
  mix: 'Mix colors',
};

function control(text: string, click: () => void) {
  const button = document.createElement('button');
  button.textContent = text;
  button.onclick = click;
  return button;
}

/** Typed connections by ID allow forward references and touch editing without cable dragging. */
export function graphPanel(
  initial: SurfaceGraph | undefined,
  save: (graph?: SurfaceGraph) => Promise<void>,
  preview: (graph: SurfaceGraph) => void,
) {
  const draft = initial ? structuredClone(initial) : starterGraph();
  const card = document.createElement('details');
  card.className = 'shader';
  card.open = !!initial;
  const summary = document.createElement('summary');
  summary.textContent = initial ? 'Shader graph · ' + draft.nodes.length + ' nodes' : '＋ Add shader graph';
  const help = document.createElement('small');
  help.textContent = 'Outputs multiply the base color and roughness. Apply before switching tools.';
  const nodes = document.createElement('div');
  const outputs = document.createElement('div');
  const status = document.createElement('output');
  status.setAttribute('aria-live', 'polite');
  const op = document.createElement('select');
  op.setAttribute('aria-label', 'New shader node');
  for (const [id, name] of Object.entries(kinds)) op.add(new Option(name, id));
  const apply = control('Apply graph', async () => {
    status.textContent = 'Checking shader…';
    status.classList.remove('invalid');
    try {
      await save(canonicalGraph(draft));
    } catch (error) {
      status.textContent = (error as Error).message;
      status.classList.add('invalid');
    }
  });
  apply.id = 'graphApply';
  function validate() {
    try {
      canonicalGraph(draft);
      status.textContent = 'Valid · Apply to save';
      apply.disabled = false;
    } catch (error) {
      status.textContent = (error as Error).message;
      apply.disabled = true;
    }
    status.classList.toggle('invalid', apply.disabled);
  }
  function label(name: string, field: HTMLElement) {
    const line = document.createElement('label');
    line.append(name, field);
    return line;
  }
  function port(
    owner: string,
    name: string,
    type: 'color' | 'scalar',
    value: string,
    update: (value: string) => void,
    optional = false,
  ) {
    const select = document.createElement('select');
    select.setAttribute('aria-label', owner + ' ' + name);
    select.add(new Option(optional ? 'Base only' : 'Connect…', ''));
    for (const n of draft.nodes) if (graphType(n.kind) === type) select.add(new Option(n.id, n.id));
    select.value = value;
    if (select.selectedIndex === -1) select.selectedIndex = 0;
    select.onchange = () => {
      update(select.value);
      validate();
    };
    return label(name, select);
  }
  function buildNode(kind: SurfaceNode['kind']): SurfaceNode {
    let i = 1;
    while (draft.nodes.some((n) => n.id === kind + i)) i++;
    const id = kind + i;
    const sources = (type: 'scalar' | 'color') =>
      draft.nodes.filter((n) => graphType(n.kind) === type).map((n) => n.id);
    const [s = '', t = s] = sources('scalar'),
      [a = '', b = a] = sources('color');
    switch (kind) {
      case 'color':
        return { id, kind, value: '#ef644a' };
      case 'scalar':
        return { id, kind, value: 0.5 };
      case 'checker':
      case 'bands':
        return { id, kind, scale: 6 };
      case 'invert':
        return { id, kind, input: s };
      case 'multiply':
        return { id, kind, a: s, b: t };
      case 'mix':
        return { id, kind, a, b, mask: s };
    }
  }
  const add = control('＋ Add node', () => {
    draft.nodes.push(buildNode(op.value as SurfaceNode['kind']));
    draw();
    nodes.lastElementChild?.scrollIntoView({ block: 'nearest' });
  });
  add.id = 'graphAdd';
  function draw() {
    nodes.replaceChildren();
    draft.nodes.forEach((n, i) => {
      const block = document.createElement('section');
      block.className = 'graphNode ' + graphType(n.kind);
      const remove = control('×', () => {
        draft.nodes.splice(i, 1);
        draw();
      });
      remove.setAttribute('aria-label', 'Delete ' + n.id);
      block.append(remove, n.id + ' · ' + kinds[n.kind]);
      if ('value' in n || 'scale' in n) {
        const field = document.createElement('input');
        const name = 'scale' in n ? 'Scale' : 'Value';
        field.setAttribute('aria-label', n.id + ' ' + name);
        field.type = n.kind === 'color' ? 'color' : 'number';
        field.step = 'any';
        field.value = String('scale' in n ? n.scale : n.value);
        field.oninput = () => {
          if ('scale' in n) n.scale = field.valueAsNumber;
          else if (n.kind === 'color') n.value = field.value;
          else n.value = field.valueAsNumber;
          validate();
          if (!apply.disabled) preview(draft);
        };
        block.append(label(name, field));
      } else if (n.kind === 'invert') {
        block.append(port(n.id, 'Input', 'scalar', n.input, (x) => (n.input = x)));
      } else {
        const type = graphType(n.kind);
        block.append(
          port(n.id, 'A', type, n.a, (x) => (n.a = x)),
          port(n.id, 'B', type, n.b, (x) => (n.b = x)),
        );
        if (n.kind === 'mix') block.append(port(n.id, 'Mask', 'scalar', n.mask, (x) => (n.mask = x)));
      }
      nodes.append(block);
    });
    outputs.replaceChildren(
      '↓ Material outputs',
      port('Output', 'Color', 'color', draft.color, (x) => (draft.color = x)),
      port(
        'Output',
        'Roughness',
        'scalar',
        draft.roughness ?? '',
        (x) => {
          if (x) draft.roughness = x;
          else delete draft.roughness;
        },
        true,
      ),
    );
    add.disabled = draft.nodes.length >= MAX_SURFACE_NODES;
    validate();
  }
  card.append(summary, help, nodes, op, add, outputs, status, apply);
  if (initial) card.append(control('Remove graph', () => save()));
  draw();
  return card;
}
