/**
 * Settings of DMS for a measured body: `dms.tunables.load(MEASURED_BODY_TUNE)`. Found by `scripts/mhr/tune.ts` with the average
 * body, judged by `scripts/mhr/judge.ts` on 200 pushes and falls it had never seen, there and on other builds. DMS's own
 * settings were made for its old weights; with a measured body a tall person loses their footing with them.
 */
export const MEASURED_BODY_TUNE: Readonly<Record<string, number>> = {
  'balance.cdSagittal': 0.9596, 'catchFall.armTone': 0.6017, 'balance.fallUprightDot': 0.5961, 'catchFall.torsoTone': 0.783, 'getUp.handoverSpeed': 0.1503, 'smartFall.settleTone': 0.5468,
  'balance.apaDuration': 0.2051, 'balance.stepTriggerDist': 0.1845, 'getUp.liftStiffness': 612.0381, 'getUp.pushUpHeight': 0.7295, 'balance.quietSettleTime': 0.4605, 'balance.recoverHoldTime': 0.0801,
};
