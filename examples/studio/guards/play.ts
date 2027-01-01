import type { PlaySession } from '../../../tools/editor/play';
import type { Item } from '../shell/document';
import { dressModel } from './model';
import type { ModelCatalog } from '../../../tools/editor/models';
import { simulation } from './simulation';

export function watch(
  items: Item[],
  play: PlaySession,
  canvas: HTMLCanvasElement,
  editing: boolean,
  focus?: string,
  dress?: typeof import('./person').dress,
  publishedDetails = false,
  models?: ModelCatalog,
) {
  if (!items.some((n) => n.guard)) return;
  const { player, collision } = play.sim;
  const spawn = { ...player };
  const sim = simulation(items, collision);
  const rigs = sim.guards.map(({ state }, index) => {
    const object = (id: string) => play.object(id);
    const actor = (models && dressModel(state.item, items, object, models)) ??
      dress?.(state.item, items, object, state.angle, (index * 0.618) % 1);
    const root = play.object(state.item.id)!;
    const limbs = actor
      ? []
      : items
          .filter((n) => n.parent === state.item.id && n.visualOf && (n.name === 'Boot' || n.name === 'Sleeve'))
          .map((n) => ({
            part: play.object(n.id)!,
            z: n.position[2],
            sign: Math.sign(n.position[0]) * (n.name === 'Boot' ? 1 : -1),
          }));
    return { state, root, limbs, actor, phase: 0 };
  });
  const panel = document.createElement('section');
  panel.setAttribute('aria-label', editing ? 'Guard inspector' : 'Watch');
  panel.style.cssText =
    'position:absolute;left:max(10px,env(safe-area-inset-left));top:max(10px,env(safe-area-inset-top));z-index:4;max-width:min(310px,90%);max-height:42%;overflow:auto;display:grid;gap:5px;padding:9px 12px;color:#e1f2fa;background:#0b1b2eef;border:1px solid #415369;border-radius:12px;font:13px/1.45 system-ui;overflow-wrap:anywhere';
  const position = document.createElement('div');
  const pick = document.createElement('select');
  pick.setAttribute('aria-label', 'Inspect guard');
  const info = document.createElement('strong'),
    route = document.createElement('div'),
    why = document.createElement('div');
  info.style.color = '#77eac8';
  why.style.color = '#b9cde3';
  // Component games with a Watch HUD retain it. Scene patrol details are opt-in.
  const detailsOn = editing || publishedDetails;
  const visible = detailsOn || items.some(n => n.guard && !n.patrolPath);
  if (detailsOn) {
    sim.guards.forEach(({ state: { item } }, i) =>
      pick.add(new Option(item.name || 'Guard ' + (i + 1), item.id, false, item.id === focus)),
    );
    if (sim.guards.length === 1) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Guard route';
      summary.style.cssText = 'cursor:pointer;padding:10px 0';
      details.append(summary, pick, route, why, position);
      panel.append(info, details);
    } else panel.append(pick, info, route, why, position);
  } else {
    panel.style.pointerEvents = 'none';
    panel.append(info);
  }
  if (visible) canvas.parentElement!.append(panel);
  let clock = 0,
    alarm = '',
    until = 0;
  function refresh() {
    if (!visible) return;
    const g = sim.guards[Math.max(0, pick.selectedIndex)];
    const details = detailsOn ? g.inspect() : undefined;
    const alert = sim.guards.some((g) => g.state.seen);
    info.textContent =
      clock < until
        ? alarm
        : detailsOn
          ? details!.decision + ' · Target ' + details!.target
          : alert
            ? 'Spotted · break sight'
            : sim.guards.some((g) => g.state.returning)
              ? 'Searching'
              : 'Unseen';
    info.style.color = clock < until || alert ? '#ffb88e' : '#77eac8';
    if (!details) return;
    const { reason, route: path, why: checks } = details;
    const pos = (p: { x: number; z: number }) => p.x.toFixed(1) + ', ' + p.z.toFixed(1);
    position.textContent = 'Player · ' + pos(player);
    route.textContent = 'Route · ' + [pos(g.state.agent), ...path.map(pos)].join(' → ') + ' · ' + reason;
    why.textContent = 'Why · ' + checks.join(' · ');
  }
  pick.onchange = refresh;
  return {
    sees: sim.sees,
    refresh,
    step() {
      clock++;
      const caught = sim.step(player);
      if (caught) {
        if (caught === 'reset') Object.assign(player, spawn);
        alarm = caught === 'reset' ? 'Caught · back at start' : 'Caught · alarm raised';
        until = clock + 100;
      }
      for (const rig of rigs) {
        const { agent, angle } = rig.state;
        const travelled = Math.hypot(agent.x - rig.root.position.x, agent.z - rig.root.position.z);
        rig.root.position.set(agent.x, agent.y, agent.z);
        rig.root.rotation.set(0, angle, 0);
        const speed = Math.hypot(agent.vx, agent.vz);
        if (rig.actor) {
          rig.actor.step(rig.state.item.figure ? travelled * 60 : speed, angle, 1 / 60, rig.state.seen);
          continue;
        }
        rig.phase += speed * 0.08;
        for (const l of rig.limbs) {
          const swing = Math.sin(rig.phase) * Math.min(1, speed) * l.sign;
          l.part.rotation.x = swing * 0.45;
          l.part.position.z = l.z - swing * 0.14;
        }
      }
      if (clock === 1 || clock % 8 === 0 || caught) refresh();
      return caught === 'reset';
    },
    dispose() {
      for (const rig of rigs) rig.actor?.dispose();
      panel.remove();
    },
  };
}
