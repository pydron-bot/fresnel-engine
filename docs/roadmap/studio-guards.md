# A guard in Fresnel Studio

## Design · before implementation

**Authoring.** Add Guard to a top-level object in a component scene. Its transform is home and its initial facing. In the inspector, start drawing, then tap the ground in the viewport to lay out a circuit. Show a line back to home. Each new stop is one undoable change. Numeric controls and removing the last stop give keyboard and touch users the same result. Store up to 16 X/Z offsets from home in the component, so moving the guard moves the whole circuit. No stops means a sentry.

**Decisions.** Set sight distance, view angle, hearing, memory in seconds and speed. Choose chase or stand watch on notice, search the last known position or go straight home on loss, and send the player back or signal only on capture. A solid block screens sight and muffles footsteps. Hearing can draw a guard to an unseen spot. It does not reveal the player's subsequent movements. Capture requires close range and a clear sight line. After a catch, allow time to escape. With no target left, walk back to the patrol. The start position should be safe.

**Play and publish.** Use the same fixed-step implementation in both. Share one navigation floor and one sensing pass among guards and give each its own engine behavior tree. Use the existing [navigation tools](navigation.md) for routes, avoidance, sight, hearing and memory. Start with a flat component scene and static cover. Animated barriers, moving platforms and a guard's own body do not rebuild that floor. Play starts fresh every time. The authored transforms never move. A mission checkpoint keeps its existing scope.

**Inspector.** While playing, let the creator select any guard and see its decision, its actual target, the route ahead and the reason, including the difference between hearing and sight. Keep the controls free on a phone. Only the game feedback ships to players. A script on the guard can read one boolean, `game.seesPlayer`. No target, patrol, memory, other guard or additional commands cross the script boundary.

**Proof.** An editable night watch with two patrols, cover and an exit. Walk past them in the editor and in the standalone game. Test seeing, hearing, loss, pursuit, capture and return with fixed inputs. Include phone touch and desktop keyboard, undo, reload and a ten-guard cost measurement separating setup from ticks. Software rendering gives no physical device frame budget.
