import {
  EFFECT_TIER_BUDGETS,
  type EffectCostEstimate,
  type EffectTier,
} from '../../../src/experimental/effects/format';

// Rules belong to the placement. Sharing a recipe never shares its trigger or clock.
export type EffectRule = { when: 'near'; radius: number } | { when: 'hit'; seconds: number };

export function readRule(value?: EffectRule): EffectRule | undefined {
  if (value === undefined) return;
  if (value?.when === 'near' && Number.isFinite(value.radius) && value.radius >= 0.5 && value.radius <= 100)
    return { when: 'near', radius: value.radius };
  if (value?.when === 'hit' && Number.isFinite(value.seconds) && value.seconds >= 0.5 && value.seconds <= 30)
    return { when: 'hit', seconds: value.seconds };
  throw Error('Choose a valid effect rule.');
}

export class Trigger {
  private remaining = 0;
  private touching = false;
  private pending = false;
  constructor(readonly rule?: EffectRule) {}
  hit() {
    if (this.rule?.when === 'hit') this.pending = true;
  }
  /** A held contact is one impact. Taps and subsequent impacts restart the burst. */
  step(dt: number, distanceSquared: number, contact: boolean) {
    const rule = this.rule;
    if (!rule) return 'play';
    if (rule.when === 'near') return distanceSquared <= rule.radius * rule.radius ? 'play' : 'stop';
    const restart = this.pending || (contact && !this.touching);
    this.touching = contact;
    this.pending = false;
    this.remaining = restart ? rule.seconds : Math.max(0, this.remaining - dt);
    return restart ? 'restart' : this.remaining > 0 ? 'play' : 'stop';
  }
  reset() {
    this.remaining = 0;
    this.pending = this.touching = false;
  }
}

/** Already sorted by camera distance. Skip a recipe as a whole if it won't fit. */
export function fitEffects<T extends { cost: EffectCostEstimate }>(items: T[], tier: EffectTier) {
  const budget = EFFECT_TIER_BUDGETS[tier];
  let count = 0,
    draws = 0,
    ms = 0;
  return items.filter(({ cost }) => {
    if (
      count + cost.peakParticles > budget.maxParticles ||
      draws + cost.drawCalls > budget.maxDraws ||
      ms + cost.estimatedMs > budget.targetMs
    )
      return false;
    count += cost.peakParticles;
    draws += cost.drawCalls;
    ms += cost.estimatedMs;
    return true;
  });
}
