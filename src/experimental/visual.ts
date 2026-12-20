/** Declarative, single-fire Studio sequences. Only the host applies rendering side effects. */
export type VisualTrigger =
  { when: 'start' | 'jump' } | { when: 'near'; meters: number } | { when: 'delay'; seconds: number };
export type VisualAction = { do: 'open' } | { do: 'tint' | 'glow'; color: string };
export interface VisualStep {
  /** Wait after the previous action. Rounded up to a simulation tick. */
  seconds: number;
  action: VisualAction;
}
export interface VisualRule {
  trigger: VisualTrigger;
  action: VisualAction;
  then?: VisualStep[];
}
export const MAX_RULE_STEPS = 16;

function validWait(n: number) {
  return Number.isFinite(n) && n > 0 && n <= 3600;
}

function validateAction(a: VisualAction) {
  if (
    !a ||
    (a.do !== 'open' &&
      ((a.do !== 'tint' && a.do !== 'glow') || typeof a.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(a.color)))
  )
    throw Error('Invalid rule action');
}

export function validateVisualRule(rule: VisualRule) {
  const t = rule?.trigger;
  if (
    !t ||
    !['near', 'start', 'delay', 'jump'].includes(t.when) ||
    (t.when === 'near' && !(Number.isFinite(t.meters) && t.meters > 0 && t.meters <= 1000)) ||
    (t.when === 'delay' && !validWait(t.seconds))
  )
    throw Error('Invalid rule trigger');
  validateAction(rule.action);
  if (rule.then === undefined) return;
  if (!Array.isArray(rule.then) || rule.then.length >= MAX_RULE_STEPS) throw Error('Invalid rule sequence length');
  let previous = rule.action;
  for (const step of rule.then) {
    if (previous.do === 'open') throw Error('Open must be the last action');
    if (!validWait(step?.seconds)) throw Error('Step delay must be positive and at most 3600 seconds');
    validateAction(step.action);
    previous = step.action;
  }
}

/** A separate instance per Play session keeps the authored rules reusable. */
export class VisualRules {
  private pending = new Map<string, { rule: VisualRule; x: number; z: number; next: number; due: number }>();
  readonly fired = new Set<string>();
  executed = 0;
  constructor(entries: Iterable<{ id: string; rule: VisualRule; x: number; z: number }>) {
    for (const { id, rule, x, z } of entries) {
      validateVisualRule(rule);
      if (this.pending.has(id) || !Number.isFinite(x) || !Number.isFinite(z)) throw Error('Invalid rule target');
      this.pending.set(id, { rule: structuredClone(rule), x, z, next: 0, due: 0 });
    }
  }
  step(
    tick: number,
    player: { x: number; z: number },
    jumped: boolean,
    apply: (id: string, action: VisualAction) => void,
  ) {
    for (const [id, state] of this.pending) {
      const { rule, x, z, next } = state;
      if (!next) {
        const t = rule.trigger;
        if (t.when === 'jump' && !jumped) continue;
        if (t.when === 'near' && Math.hypot(player.x - x, player.z - z) > t.meters) continue;
        if (t.when === 'delay' && tick < Math.ceil(t.seconds * 60)) continue;
        this.fired.add(id);
      } else if (tick < state.due) continue;
      const action = next ? rule.then![next - 1].action : rule.action;
      const following = rule.then?.[next];
      if (following) {
        state.next++;
        state.due = tick + Math.ceil(following.seconds * 60);
      } else this.pending.delete(id);
      this.executed++;
      apply(id, action);
    }
  }
}
