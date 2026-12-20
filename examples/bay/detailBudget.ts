import { MobileDetailBudget } from '../../src/experimental/mobileBudget';

// Keep all trees and rain simulation. Reduce only leaf detail, visible streaks and
// the frequency of live reflection captures. The GPU governor owns resolution.
const profiles = [
  { rainDensity: 1, nearTrees: 32, probePressure: 0 },
  { rainDensity: 0.7, nearTrees: 25, probePressure: 2 },
  { rainDensity: 0.45, nearTrees: 18, probePressure: 4 },
] as const;

export function bayDetailBudget(params: URLSearchParams, phone: boolean, comparing: boolean) {
  return phone && !comparing && params.get('detailBudget') === '1' ? new MobileDetailBudget(profiles) : null;
}
