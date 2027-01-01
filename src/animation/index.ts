/** Skeletal animation: motions, state machines and blends, travel, IK and retargeting. For people see `kits/characters/animatedPerson.ts`. */
export { ANIM_STRIDE, AnimModel, AnimSkeleton, addPose, blendPose, type AnimBone, type AnimPose } from './pose';
export { AnimLibrary, clipOfPoses, type AnimMark, type AnimMotion, type AnimMotionOptions, type AnimTravel } from './motion';
export type { AnimBlend, AnimBlend2, AnimGraph, AnimLayer, AnimNode, AnimParams, AnimRate, AnimState, AnimTest, AnimTransition } from './graph';
export { Animator, type AnimatorSave, type AnimatorView, type AnimEvent, type AnimShared } from './animator';
export { AnimCharacter, type AnimBody, type AnimCharacterOptions, type AnimCharacterSave, type AnimDriver, type AnimFrame, type AnimSide, type AnimSource, type AnimSpot, type AnimTarget } from './character';
export { retargetClip, type AnimBoneMap, type RetargetOptions } from './retarget';
export {
  MotionDatabase,
  MotionMatcher,
  buildDesiredTrajectory,
  type MotionDatabaseOptions,
  type MotionMatcherOptions,
  type MotionMatcherStats,
  type MotionMatchQuery,
  type TrajectoryPoint,
} from './motionMatcher';
