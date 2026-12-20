/** Declarative, single-fire Studio blocks. Only the host applies rendering side effects. */
export type VisualTrigger =
  { when: 'start' | 'jump' } | { when: 'near'; meters: number } | { when: 'delay'; seconds: number };
export type VisualAction = { do: 'open' } | { do: 'tint'; color: string };
export interface VisualRule {
  trigger: VisualTrigger;
  action: VisualAction;
}

export function validateVisualRule(rule: VisualRule) {
  const t = rule?.trigger,
    a = rule?.action;
  if (
    !t ||
    !['near', 'start', 'delay', 'jump'].includes(t.when) ||
    (t.when === 'near' && !(Number.isFinite(t.meters) && t.meters > 0 && t.meters <= 1000)) ||
    (t.when === 'delay' && !(Number.isFinite(t.seconds) && t.seconds > 0 && t.seconds <= 3600))
  )
    throw Error('Invalid rule trigger');
  if (
    !a ||
    (a.do !== 'open' && (a.do !== 'tint' || typeof a.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(a.color)))
  )
    throw Error('Invalid rule action');
}

/** A separate instance per Play session keeps the authored rules reusable. */
export class VisualRules {
  private pending = new Map<string, { rule: VisualRule; x: number; z: number }>();
  readonly fired = new Set<string>();
  constructor(entries: Iterable<{ id: string; rule: VisualRule; x: number; z: number }>) {
    for (const { id, rule, x, z } of entries) {
      validateVisualRule(rule);
      if (this.pending.has(id) || !Number.isFinite(x) || !Number.isFinite(z)) throw Error('Invalid rule target');
      this.pending.set(id, { rule: structuredClone(rule), x, z });
    }
  }
  step(
    tick: number,
    player: { x: number; z: number },
    jumped: boolean,
    apply: (id: string, action: VisualAction) => void,
  ) {
    for (const [id, { rule, x, z }] of this.pending) {
      const t = rule.trigger;
      if (t.when === 'jump' && !jumped) continue;
      if (t.when === 'near' && Math.hypot(player.x - x, player.z - z) > t.meters) continue;
      if (t.when === 'delay' && tick < Math.ceil(t.seconds * 60)) continue;
      this.pending.delete(id);
      this.fired.add(id);
      apply(id, rule.action);
    }
  }
}
