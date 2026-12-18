# DMS reference: research and taxonomy

Source papers, what each contributed, and the RAGE / Euphoria behavior taxonomy. [← index](../DMS.md)

## Papers

| Source | Technique | Used for |
|---|---|---|
| Faloutsos, van de Panne, Terzopoulos, *Composable Controllers* (SIGGRAPH 2001) | specialist controllers + supervisor with pre/post-conditions and expected performance | supervisor architecture |
| Yin, Loken, van de Panne, *SIMBICON* (SIGGRAPH 2007) | world-frame torso / swing-hip PD, internal stance-hip cancellation, COM-feedback foot placement, Feedback Error Learning | balance, stepping, hybrid tracking |
| Liu & Popović (SIGGRAPH 2002) | momentum invariants, contact-phase detection | momentum-aware sensors, windmill |
| NaturalMotion DMS white paper (2005), patent `EP 1 392 556 B1` | passive dynamics, force-limited velocity-constraint actuators | force-limited motors, passive lower-limb swing |
| Ye & Liu (Eurographics 2010) | low-dimensional latent dynamics with external-force pose deformation | learned-policy / manifold inspiration |
| Müller et al. (2020) XPBD | unconditionally stable constraint solver | the solver |
| Rockstar RAGE + Euphoria (GTA IV → VI, RDR2) | layered reflex behaviors on an articulated ragdoll | product target |

The ACM paper `10.1145/3450508.3464604` could not be resolved automatically; fold it in if you have the PDF.

## Behavior taxonomy (the ~83 RAGE primitives factor into six families)

| Family | Reference primitives | DMS equivalent |
|---|---|---|
| 1 Solver, limits, forces | `setStiffness`, `setCharacterStrength`, `configureLimits`, `applyImpulse`, `bodyRelax`, `stopAllBehaviours` … | solver, tunables, per-region stiffness |
| 2 Balance, lean, stumble | `bodyBalance`, `teeter`, `staggerFall`, `lean*`, `hipsLean*`, `forceLean*` | balance + lean requests, teeter |
| 3 Falling, airborne, rolling | `catchFall`, `smartFall`, `fallOverWall`, `braceForImpact`, `armsWindmill*`, `bodyRollUp`, `rollDownStairs` | fall reactions |
| 4 Gunshot, trauma, status | `shot*`, `configureBullets*`, `bodyWrithe`, `electrocute`, `onFire` | shot reactions, status behaviors |
| 5 Grasping, attachment, water | `grab`, `dangle`, `yanked`, `carried`, `buoyancy` | pins, carried, underwater |
| 6 Pose tracking, partial body | `incomingTransforms`, `activePose`, `headLook`, `pointArm`, `pointGun*`, `upperBodyFlinch` | hybrid tracking, aiming |

Design rule: a typed behavior message bus (`dms.send('shot', {...})`, `dms.stopAll()`) so behaviors compose on disjoint
or blended body masks and each is independently testable and tunable.
