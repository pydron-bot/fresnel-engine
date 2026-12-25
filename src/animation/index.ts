/** Skeletal animation: motions, state machines and blends, travel, IK, retargeting and the handover to physics. */
export { ANIM_STRIDE, AnimModel, AnimSkeleton, addPose, blendPose, type AnimBone, type AnimPose } from './pose';
export { AnimLibrary, clipOfPoses, type AnimMark, type AnimMotion, type AnimMotionOptions, type AnimTravel } from './motion';
export type { AnimBlend, AnimBlend2, AnimGraph, AnimLayer, AnimNode, AnimParams, AnimRate, AnimState, AnimTest, AnimTransition } from './graph';
export { Animator, type AnimatorSave, type AnimatorView, type AnimEvent, type AnimShared } from './animator';
export { ANIM_HUMANOID, AnimCharacter, type AnimBody, type AnimCharacterOptions, type AnimCharacterSave, type AnimDriver, type AnimFrame, type AnimSide, type AnimSpot, type AnimTarget } from './character';
export { AnimPhysics, type AnimPhysicsOptions } from './physicsHandover';
export { humanoidBoneMap, retargetClip, type AnimBoneMap, type RetargetOptions } from './retarget';
