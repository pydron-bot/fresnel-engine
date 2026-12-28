/**
 * Settings of DMS for a measured body: `dms.tunables.load(MEASURED_BODY_TUNE)`. Found by `scripts/mhr/tune.ts` with the average
 * body and judged by `scripts/mhr/judge.ts` on 200 pushes and falls it had never seen, there and on other builds. DMS's own
 * settings were made for its old weights; with a measured body a tall person loses their footing with them.
 */
export const MEASURED_BODY_TUNE: Readonly<Record<string, number>> = {
  'balance.leanPitch': -0.0302, 'balance.stepTriggerDist': 0.1779, 'balance.recoverDist': 0.1729, 'balance.cvSagittal': 0.3189, 'balance.cvCoronal': 0.153, 'balance.liftDuration': 0.0949,
  'balance.maxPlantDuration': 0.7156, 'balance.fallPelvisHeight': 0.3708, 'balance.maxStumbleSteps': 6.8341, 'balance.quietSettleTime': 1.2821, 'balance.recoverHoldTime': 0.3743,
  'getUp.handoverSpeed': 0.6966, 'getUp.pushUpTime': 0.2931, 'getUp.liftStiffness': 273.928, 'getUp.pushUpHeight': 0.4431, 'getUp.rollMaxTime': 0.9096,
  'catchFall.legTone': 0.5188, 'catchFall.torsoTone': 0.7687, 'catchFall.armTone': 0.6364, 'smartFall.braceLead': 0.2039,
};
