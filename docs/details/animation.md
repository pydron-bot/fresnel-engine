# Animation · integration notes

[Current guide](../roadmap/animation.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 6.4 Animated people

`Animator`, `AnimCharacter` and `AnimPhysics` (`fresnel-engine/experimental`) play a state machine with blends, carry a
character over the ground to an exact spot, keep hands and feet where they belong, take over motions of other skeletons
and hand the body to DMS and back, all without a jump. Start with [Animation](../roadmap/animation.md).
`AnimationStateMachine` below is enough for one model with a few clips, `CharacterBatch` draws crowds.
