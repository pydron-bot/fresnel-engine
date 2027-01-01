# A guard in Fresnel Studio

## Slip past the watch

1. From Studio home choose **New project → Blank project · no files → Create → Edit in Studio**. Open **New → Night watch**. The west and east patrols walk behind two short screens.
2. Choose **Play**. On a phone hold ↑. On a keyboard hold W. Follow the painted centre line to the gold arch. The Play inspector shows where you are. Pass Z −15. **Finish** freezes the run and leaves the last guard decision visible. **Again** starts a fresh patrol. **Edit** takes you back to the scene. The same crossing finishes the published game.
3. Choose **Edit**. Choose **West watch** in the tree, then **Inspect** on a phone. Change **Hear steps** to 10. Play and walk a few steps. The guard hears you behind the screen. Select the east patrol in **Inspect guard** to compare decisions. Stand still behind cover until the west patrol forgets the sound and returns.
4. Stop and undo. Choose **Draw patrol** in the inspector. Drag or pinch to adjust the view. Tap ground to add stops, then **Done** in the bar below. A tap on solid cover adds nothing and says why. Gold dots mark the stops. Each segment in the view joins two authored stops. Play computes the actual corners around solid obstacles. Set offsets precisely under **Guard**, or remove stops with the minus buttons. Use **Add stop** for keyboard entry.
5. Open Project files and **Publish game → Single file**. The player gets a short notice when spotted or caught. The diagnostic inspector stays in Studio. For your own route, add **Guard** to a top-level object. A model can supply its appearance. Otherwise Studio adds a uniformed figure. To make a wall, add **Block** on a separate object and turn on **Solid cover**. A solid block inside a guard is ignored, because it would leave a wall where the guard began.

## Choose a night uniform

Select the guard itself. In **Inspect → Night uniform** choose a jacket or cap. In a component scene the same choice appears under **Guard**. An assigned custom model takes precedence. **Boxes** is the original, quickest choice. Changing outfits keeps the route, hearing and sight settings. In a plain scene, switch back to Boxes to edit the original outfit. The named jacket, belt, head, visor, cap, badge, boots and sleeves are hidden while the person is shown.

| Choice | Clothing | Triangles per person |
| --- | --- | ---: |
| Harbour | Deck cap, zipped jacket and amber sleeve bands | 3,432 |
| Station | Tied hair, navy jacket and mint bands | 3,452 |
| Gatehouse | Peaked cap, short sleeves and a badge | 3,202 |

[Boxes](../proof/j382/boxes.jpg) and [all three uniforms](../proof/j382/uniforms.jpg) in the same position in a downloaded game. For the cottage walk, compare [Studio Play](../proof/j382/phone-patrol.jpg) with the download on [phone](../proof/j382/phone-result.jpg) and [desktop](../proof/j382/desktop-result.jpg). Each person uses one skinned draw. Guards dressed alike share geometry, with independent bones and motion. At a stop, breathing and a glance replace the walking cycle. The body turns toward the new heading and the head leads slightly. This affects drawing only. The sight test follows the simulation immediately. The feet can slide in tight turns.

**File and startup check.** With three guards the self-contained page grew by 121,862 bytes, from 1,870,011 to 1,991,873. The loading bar prepared the three uniforms before showing Play. In an offline 390 × 844 Chromium run with fourfold CPU throttling, Play appeared after 2.64 s with people and 1.94 s with boxes. Two animation frames after tapping took another 2.49 s and 2.76 s respectively. These are observations from shared software rendering. They do not measure network delay, physical phone speed or a guaranteed time to first paint.

```sh
npm test -- tests/studioGuards.test.ts tests/studioUniforms.test.ts
ROADMAP_SHOTS=/tmp/night-watch node_modules/.bin/vite-node scripts/studio-uniforms.ts
ROADMAP_SHOTS=/tmp/guard-visit node scripts/studio-stranger.mjs --night
```

## Decisions and limits

The route starts at the guard's position, visits the offsets in order and returns home. X and Z offsets follow the world axes. Heading 0 faces +Z. Eyes turn with movement. Steps make noise every 0.65 m. Walls halve the hearing distance. Sight needs time to build up outside close range. **Watch** holds position on sight. **Chase** moves faster than the patrol. **Search** goes to the last sighting until memory expires. **Return** heads home on losing sight. A new sound can interrupt either. Within 0.95 m with clear sight, **Reset** returns the walker to spawn and **Signal** only raises the alarm. Both allow two seconds before another catch.

Up to 64 guards share the floor in a 40 m square. Keep all stops and homes inside ±19.5 m. Use the ordinary walking player. A vehicle or animated player controller in the same scene prevents Play and publication. Flat ground and static cover work here. A solid block uses the enclosing world box, so angled cover can block more than its visible outline. Guards walk through gates that a script moves. Use **Solid cover** for walls they must go around. A guard that cannot get to a stop goes as near as it can and then on to the next one. A script on the guard can branch on `if (game.seesPlayer) game.say("Spotted");`. Other objects read false. Patrol controls the guard's transform during play.

Run `npm test -- tests/studioGuards.test.ts` and `npm run test:studio-guards`. For a local CPU measurement run `node_modules/.bin/vite-node scripts/studio-guards-bench.ts`. The benchmark uses ten guards, six walls and a moving player. It discards 300 warm-up ticks and measures 3,600 more. Rendering, collision setup for the player and UI updates are outside this measurement.

## Cost and screenshots

On a shared Core i5-8500T running Node 24.22.2, three runs gave a median **117 ms** to build the floor and set up ten guards. For all ten together, the median of the three averages was **0.096 ms per tick** and the median 95th percentile was **0.149 ms**. The individual averages ranged from 0.090 to 0.217 ms. All three runs saw the player on 2,088 of 3,900 ticks including warm-up. Setup is synchronous. Measure it again on the target device before building a densely guarded level.

[Draw a route](studio-proof/guards/desktop-drawing.png) · [Inspect footsteps on a phone](studio-proof/guards/phone-alert.png) · [Finish and replay](studio-proof/guards/phone-finish.png) · [Play offline](studio-proof/guards/desktop-published.png)

## The design it was built from

**Authoring.** Add Guard to a top-level object in a component scene. Its transform is home and its initial facing. In the inspector, start drawing, then tap the ground in the viewport to lay out a circuit. Show a line back to home. Each new stop is one undoable change. Numeric controls and removing the last stop give keyboard and touch users the same result. Store up to 16 X/Z offsets from home in the component, so moving the guard moves the whole circuit. No stops means a sentry.

**Decisions.** Set sight distance, view angle, hearing, memory in seconds and speed. Choose chase or stand watch on notice, search the last known position or go straight home on loss, and send the player back or signal only on capture. A solid block screens sight and muffles footsteps. Hearing can draw a guard to an unseen spot. It does not reveal the player's subsequent movements. Capture requires close range and a clear sight line. After a catch, allow time to escape. With no target left, walk back to the patrol. The start position should be safe.

**Play and publish.** Use the same fixed-step implementation in both. Share one navigation floor and one sensing pass among guards and give each its own engine behavior tree. Use the existing [navigation tools](navigation.md) for routes, avoidance, sight, hearing and memory. Start with a flat component scene and static cover. Animated barriers, moving platforms and a guard's own body do not rebuild that floor. Play starts fresh every time. The authored transforms never move. A mission checkpoint keeps its existing scope.

**Inspector.** While playing, let the creator select any guard and see its decision, its actual target, the route ahead and the reason, including the difference between hearing and sight. Keep the controls free on a phone. Only the game feedback ships to players. A script on the guard can read one boolean, `game.seesPlayer`. No target, patrol, memory, other guard or additional commands cross the script boundary.

**Proof.** An editable night watch with two patrols, cover and an exit. Walk past them in the editor and in the standalone game. Test seeing, hearing, loss, pursuit, capture and return with fixed inputs. Include phone touch and desktop keyboard, undo, reload and a ten-guard cost measurement separating setup from ticks. Software rendering gives no physical device frame budget.
