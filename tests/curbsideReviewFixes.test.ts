import { describe, expect, it } from 'vitest';
import { ScoreKeeper } from '../examples/curbside-city/economy';
import { SideJobsEngine } from '../examples/curbside-city/missions';

describe('Curbside, after the review', () => {
  it('a new life starts from no score and no chain', () => {
    const keeper = new ScoreKeeper();
    keeper.score = 900;
    keeper.chainPoints = 50;
    keeper.chainMult = 4;
    keeper.peakMult = 4;
    keeper.resetLife();
    expect(keeper).toMatchObject({ score: 0, chainPoints: 0, chainMult: 1, peakMult: 1 });
  });

  it('ending a taxi run or service duty clears its target', () => {
    const jobs = new SideJobsEngine();
    jobs.startTaxiFare(10, 20, 100);
    jobs.endTaxi();
    expect(jobs.taxiActive).toBe(false);
    expect(jobs.stepTaxi(1, 10, 20, 0)).toEqual({});
    jobs.endService();
    expect(jobs.serviceRole).toBe('none');
    expect(jobs.serviceTarget).toBeNull();
  });
});
