# Job 452 · review of the first version (`e9f355a0`)

Three readers, and for each a second one who tried to refute what the first had found, mostly by running it. What was refuted isn't here. Scenarios with numbers were run.

## 1. [high] give() of a one-handed thing always fails when the receiver is updated before the giver

`src/kits/characters/hands.ts:496`

Run: one takes a mug, run with update order [two, one], then one.give(two) at 0.7, 0.8 or 0.9 m. give() returns true, then both get 'missed' every time. The receiver's hand ends 60 to 510 mm away. The same call with the order [one, two] gives gave/received at 0.0 mm. The lantern and a plain thing fail the same way; only the two-handed crate works. Cause: the animation has just rewritten the giver's arm, so when the receiver updates first, goal('receive') reads thing.localToWorld with the giver's arm in its unsolved idle pose. So in the header's own example loop `for (const h of [ana, ben]) h.update(dt)`, ana.give(ben) works and ben.give(ana) never does. The tests and the demo hide it: the giver is always updated first there (the demo swaps actor and other on 'gave').

**Mend.** Do not read the thing's live matrix for 'receive' before the giver has been solved this frame. Either aim at the giver's goal (meeting point and arm.turn, blended by the giver's `there`), or remember the thing's world matrix at the end of the giver's update and use that. Add a test with the update order reversed.

**Second reader.** Aim the receiver at the giver's computed goal (meeting point, arm.turn, blended by `there`), or solve the handover when the later of the two updates. Remembering the thing's world matrix from the last frame is weaker: at walking speed one frame is about 23 mm, far over TOUCH (6 mm). Add a test with the order reversed.

## 2. [high] A crate put down is released in mid-air and reported as 'put' when the place is out of reach

`src/kits/characters/hands.ts:606`

Run 1: ped_stocky holds a crate, put({on: table, at: (0,0.9,0.45)}) returns true, and 0.2 s later the person is moved 2 m back. Events: put with off 0.0 mm. The crate is left hanging at (0.01,1.23,-1.32), a child of the table. Run 2: the person just walks backwards at 1 m/s. The crate is released at (0,1.09,0.09), again 'put' with off 0.0. Run 3: with a `motions` entry for 'put', a place 20 m away is accepted and the crate is released at the chest. A mug in the same case correctly gives 'missed'. Cause: for two hands arm.off is the distance from grip to the crate's handle, after within() has pulled the crate back to where the arms reach. It is never compared with the place.

**Mend.** For a two-handed put, and for the giver of a two-handed give, make readiness depend on the distance from the thing to both.at (the goal) as well as grip to handle. If it stays above TOUCH until the time limit, end in 'missed'. Report that distance in `off`.

**Second reader.** For a two-handed PUT only, also require distance(thing, both.at) <= TOUCH, and report it in `off`. Do not apply this to the giver of a two-handed give as the finding suggests: at 1.12 m (the demo's crate distance) the crate is 44 mm from the meeting point by design and the handover works, so that check would break it.

## 3. [high] Removing a held thing from the scene makes update() throw every frame, or leaves the hand full for good

`src/kits/characters/hands.ts:554`

Take a crate or a lantern, then call thing.removeFromParent() or scene.remove (eaten, sold, level unloaded), then hands.update(dt). Crate: TypeError 'Cannot read properties of null (reading updateWorldMatrix)' in Hands.fixed. Hanging lantern: the same TypeError in Wardrobe.update (dress.ts:221). This repeats every frame and stops the game loop. A plain mug does not throw, but held('R') still returns it, the hand is never free again, and the next drop(), fallen = true or dispose() puts the removed mug back into the scene with a 'dropped' event.

**Mend.** At the start of update(), and in Wardrobe.update, check that each worn or held thing still hangs on the bone it was given (thing.parent === grip, chest or spot bone). If not, forget it: clear `worn`, `has`, `hanging`, `both` and settling, relax the hand, and do not re-attach it. Optionally tell the game with an event.

**Second reader.** At the start of Hands.update and in Wardrobe.update, forget worn or held things whose parent is no longer the bone they were hung on (without re-attaching them), and clear both/settling/hanging.

## 4. [high] A person whose scale is not 1 can never take, put or give: the arm solver ignores scale

`src/kits/characters/hands.ts:656`

bend() and stoop() call solveTwoBone (src/assets/humanoid/pose.ts), which passes the bones' LOCAL lengths (mid.position.length(), end.position.length()) with targets in the WORLD. reachOf, armOf, wristFor and stoop do include world scale, so take() says true and then always ends in 'missed'. Measured with curbside/player, a mug at 1 m x scale, 0.42 m ahead: scale 0.98 misses by 9.3 mm, 1.02 by 10 mm, 0.95 by 22 mm, 1.05 by 20 mm (crate 26 mm); TOUCH is 6 mm. Only 0.99 to 1.01 works. Random places at scale 0.6 and 1.3: 332 of 343 accepted takes (four kinds of thing) ended in 'missed'. The same happens with an unscaled model under a group scaled 1.1. In a stoop at scale 1.1 the feet slide 80 mm. Crowds that vary body height slightly hit this at once.

**Mend.** Use world bone lengths in the solver: multiply both lengths by the upper bone's world scale, in solveTwoBone itself (no change at scale 1, and it also helps its other callers) or in a scaled variant for hands.ts, at lines 656 and 682. Add a test with model.scale 0.9 and 1.1, and one with a scaled parent.

**Second reader.** In src/assets/humanoid/pose.ts solveTwoBone, multiply both lengths by the upper bone's world scale (nothing changes at scale 1). Add tests at 0.9 and 1.1 and with a scaled parent.

## 5. [high] Things on the floor can't be picked up; the page's default person can't take the crate at all

`src/kits/characters/hands.ts:373`

The stoop ends at stoop = 1 (hips 0.62 of a leg down) and that is not deep enough. Lowest origin reachable from any tested spot: curbside people about 0.06 m (mug), visitors/dock-worker 0.28 m and crane-operator 0.24 m (mug or crate, wrist upright); hanging things 0.02 and 0.18 m. With the page's own numbers, the crate on the floor (origin 0.12 m, grips at 0.10 m) is refused by the dock worker and the crane operator from standFor() and from every distance between 0.05 and 0.75 m. A mug lying on the floor after a drop or a fall (origin 0.049 m) is refused by all four people tested. So 'Fall' followed by 'Take' with the mug ends at 'Out of reach', and standFor() names a place from which take() still returns false.

**Mend.** Go on past the present depth until the hand is there: lower hips and more lean for bodies with short arms, and let the wrist tilt for low things instead of insisting on an upright grip. Test every shipped person with each page thing on the floor, from standFor().

**Second reader.** Allow a deeper stoop for short arms and let the wrist tilt for low things. Test every shipped person with the mug and crate on the floor, from standFor().

## 6. [high] put() and give() throw when a two-hand thing was not taken with this Hands' own take()

`src/kits/characters/hands.ts:448`

`hands.wardrobe.holdBoth(crate)` (new public method) followed by `hands.put({ on, at })` throws "Cannot read properties of null (reading 'at')", because goal() uses `this.both!`. The same happens with `new Hands(wardrobe)` on a wardrobe that already holds a crate, which the constructor's doc invites ('or its wardrobe if it has one already'). Before that, the crate just hangs in the chest's frame: seen at y = 2.21 m, with no hand on it. Likewise `wardrobe.hold(mug, 'R')` with fit.level never becomes level (up.y was 0.27 after 1 s). There is no other way to let somebody start the game with something in hand.

**Mend.** In the constructor and in update(), adopt what the wardrobe holds: for 'both' create this.both (half = false, there = 0), for a level thing set arm.level = 1. Or add a public Hands.hold(thing, side?) that does it, and say that holdBoth is not for direct use.

**Second reader.** Adopt what the wardrobe already holds, in the constructor and in update(): create this.both for two-hand things and set arm.level = 1 for level ones. Or add a public hold(thing, side?) and say that holdBoth is not for direct use.

## 7. [high] A motion made for put or give has no effect on the arm while the thing is level or carried in two hands

`src/kits/characters/hands.ts:615`

With `motions` returning { contact: 1, seconds: 1.5 } for 'put' and the mug (level: true) in hand, the grip at 0.6 s is at the same place relative to the shoulder (0.041, -0.259, 0.306) whether the mixer plays Idle, Punch or Throw: arm.level forces the arm to upright() at full strength until 0.3 s before contact, then to the goal. The crate is held at carried() in the same way. For a plain thing the motion does show. The file's head says the solver 'only brings the hand to where the thing really is'. So the motions being built on this would show in the back and legs but not in the arms for a mug or a crate. After a 'take' by motion, the same pull to upright() begins right at contact.

**Mend.** While a move has a motion, take the animated grip as the home (fade level and carried out after the move begins and in again after motion.seconds), and keep only the thing's upright turn if wanted.

**Second reader.** While a move has a motion, fade out the upright()/carried() home and use the animated grip, keeping the thing's upright turn if wanted. Fade it in again after the motion.

## 8. [high] Hands cannot pick up small things from the floor, and the page's own mug is out of reach for all four people after a fall

`src/kits/characters/hands.ts:373`

The header says 'For a thing that lies low they stoop' and take() says standFor() tells you where to stand. Measured with the page's own models: coffee-mug.glb rests with its grip 0.049 m above the floor (room.falls puts it there). From the spot standFor() gives, take(mug) returns false for dock worker, crane operator, he and she. For the two carved people (dock, crane) a plain object at any height from 0 to 0.15 m fails from standFor() and from every spot I tried in front of them. For he and she it fails below about 0.06 to 0.08 m. Lantern (grip 0.278) and tool box (0.255) work. On the page: Take mug, Fall, Take gives 'Out of reach' every time, and 'Show all' ends in that state. Only choosing another person puts the mug back. tests/hands.test.ts stops at 0.12 m with the 'player' model only. The smoke script never takes a thing again after the fall.

**Mend.** Let the stoop go deep enough for a grip at about 0.04 m (deeper hips, more lean, or one knee down), and let standFor() use the height of the thing. Add a test for a grip at 0.05 m from standFor() with every model on the page, and take the mug up again after the fall in dressingRoomSmoke.

**Second reader.** Deepen the stoop (or add a knee-down stage) until a grip at about 0.04 m is reached by every model on the page, and let standFor() use the thing's height. Test 0.05 m and 0.2 m with a plain fit for the carved people too.

## 9. [high] put() throws and give() is accepted in a broken state when a two-handed thing was given with Wardrobe.holdBoth()

`src/kits/characters/hands.ts:448`

holdBoth() is public, and its comment says 'bringing the hands to it is the arms' work (Hands)'. Run: ana.wardrobe.holdBoth(crate); ana.update(dt) for 1 s; ana.put({ on: scene, at }). The hands never go to the crate (grip 1.45 m from its handle), because Hands.both is only set by Hands' own take and receive. put() then throws 'TypeError: Cannot read properties of null (reading 'at')' in goal(). give(ben) returns true in the same state. The same happens if a new Hands is made on a Wardrobe that already holds a thing in both hands. holdBoth() also leaves the old position as it was, now read in the chest's frame: a crate at world (0, 1, 0.4) jumped to (-0.05, 2.21, 0.40). hold() sets the position to zero.

**Mend.** In Hands.update() and start(), take over what the wardrobe holds in both hands when this.both is null or is another thing. Or make holdBoth() internal, which is easier now than after release. If it stays public, give the thing a defined place on the chest and test wardrobe.holdBoth() followed by update, put and give.

**Second reader.** Adopt what the wardrobe holds in both hands in update() and start() when this.both is null or is another thing, or make holdBoth() internal. Set a defined position on the chest.

## 10. [high] HandMotion.seconds is required and documented as the end of the motion, but nothing reads it

`src/kits/characters/hands.ts:29`

The comment says 'When the hand is at the thing, and when the motion is over, s from its start.' Only motion.contact is used (lines 385 and 497). With motions: () => ({ contact: 0.5, seconds: 3 }), take() on a mug in reach ended with busy === false at 1.20 s (contact plus the fixed 0.7 s way back). So the solver lets go of the arm and the next take, put or give is accepted 1.8 s before the clip is over. The agent who builds motions on this will fill in the value and rely on it. The only motion test passes seconds: 1.5 and checks nothing about it.

**Mend.** Use it: stay busy until `seconds`, and blend the arm back between contact and seconds. Or take the field out before release. Add a test that busy ends at `seconds`.

**Second reader.** Keep the hands busy until motion.seconds and blend back between contact and seconds, or remove the field.

## 11. [high] Three repository tests fail: asset credits, API list and feature comparison

`ASSETS_CREDITS.md:64`

At e9f355a0, run here: (1) tests/assetCredits.test.ts lists all seven files things/backpack, coffee-mug, glasses, hard-hat, knit-cap, lantern and tool-box.glb as missing. (2) tests/apiSurface.test.ts 'is listed in scripts/api/api.json (run npm run api)' fails: Hands, HandEvent, HandMotion, HandMove, HandsOptions, PutPlace and ThingPoint are not in the list. (3) tests/featureCompare.test.ts fails: no photograph and cue for 'dressing-room' in examples/features/compare/data.ts. The crane operator passes only because of the glob `visitors/*.glb`: the texts at lines 64 and 453 name the dock worker, the dog and the cannon, not him. The seven things name scripts/lathe/things.py as their generator, and that file is not on this branch.

**Mend.** Add a `things/*.glb` entry with its source and terms, name the crane operator in both visitors texts, bring scripts/lathe/things.py along or say where it is, run `npm run api`, and add the dressing-room shot to compare/data.ts.

**Second reader.** Add the things/*.glb credit and name the crane operator (a woman, by the proof picture), run npm run api, add the shot to compare/data.ts, and bring things.py from feat/lathe-worn-1.

## 12. [medium] A crate put in the hands with the public Wardrobe.holdBoth is not carried, and put() throws

`src/kits/characters/hands.ts:448`

Run 1: hands.wardrobe.holdBoth(crate), run 1 s: held('L') is the crate, but it floats at y = 2.05 m because its old local position is now under the chest, and the arms hang down. Then hands.put({on, at}) throws 'Cannot read properties of null (reading at)' in goal(). Run 2: take a crate, then make `new Hands(samePerson.wardrobe, ...)`, which the constructor allows ('or its wardrobe if it has one already'): put() throws the same way. Cause: the private field `both` is only set by sideOf() during the same object's own take or receive. By reading the code, give() runs into the same null.

**Mend.** In the constructor and in update(), when the wardrobe holds something as 'both' and this.both does not match it, create this.both with sideOf(thing) and there = 0. Alternatively keep that state in the Wardrobe.

**Second reader.** In update(), and before put()/give(), if the wardrobe holds something as 'both' and this.both does not match, create it with sideOf(thing), there = 0. This also covers the constructor case.

## 13. [medium] give() never succeeds when the two people's moves differ by more than 1.2 s

`src/kits/characters/hands.ts:493`

At 0.9 m with the giver updated first: with a 'give' motion of contact 2 s and a receiver without a motion, give() returns true and ends in 'missed' every time; contact 1.8 s works. A 'receive' motion with contact 2 s and a giver without one also always misses. A giver with pace 0.35 or 0.3 and a receiver with the default pace always misses; 0.4 works. Cause: each side cancels at its own seconds + TRIES (about 0.74 + 1.2 s), and a cancel ends both moves, although the other one is still on the way as planned.

**Mend.** Give both moves of a handover one shared time: after both start(), set the limit of each to max(giver.seconds, receiver.seconds) + TRIES. Better, delay the quicker side so that both contacts fall together.

**Second reader.** After both start(), give both moves one shared limit, max(seconds) + TRIES; better, also line up the two contact moments.

## 14. [medium] Things put on a non-uniformly scaled parent are distorted, and grow with every take and put

`src/kits/characters/hands.ts:555`

A table as a box scaled (2, 0.05, 1), and put({on: table, at, yaw: 0.78}) with a mug of scale 1. The mug becomes skewed: its world scale is (1.27, 1, 1.21) and its X and Z axes are no longer at right angles. Take it and put it back again: the scale in the hand is 1.27, then 1.61, then 2.05 on X, so it grows about 27 % each round and stays so. A uniformly scaled and turned parent (2.5) is correct. Cause: Object3D.attach and decompose() drop the shear, and the wrong scale is kept each time.

**Mend.** Remember the thing's own world scale when it is taken and restore it at hold and letGo. For put, either refuse or warn about a parent with non-uniform world scale, or document that `on` must be a node without such a scale.

**Second reader.** Remember the thing's world scale at take and restore it when it comes back into a hand, which stops the growth. Say on PutPlace.on that the node must not have a non-uniform world scale, since the skew while it lies there cannot be removed by setting scale.

## 15. [medium] With a motion, take() and put() skip the reach check and return true at any distance

`src/kits/characters/hands.ts:382`

motions: () => ({contact: 1, seconds: 1.5}). hands.take(mug) with the mug 50 m away returns true, and the move can only end in 'missed' more than 2 s later. The documentation promises false when it is out of reach. The usual pattern `if (!take(x)) walkTo(standFor(x))` therefore stops working as soon as motions are added. The reverse also happens: `motions` is called ('told that a move begins') before the check, so for a mug 5 m away it was asked for 'take' although take() then returned false. A game that starts its clip there plays a reach with no move and no 'missed' event.

**Mend.** Check the reach first, without the motion, and call `motions` only once the move is sure to start. For motions that step or stoop further, let HandMotion state an extra reach instead of switching the check off.

**Second reader.** Work out the reach before calling `motions`, and refuse when it is beyond a margin that a motion may declare (for example HandMotion.reach, default 0).

## 16. [medium] If the target of put() is removed during the move, the thing leaves the world with it and 'put' is reported

`src/kits/characters/hands.ts:515`

put({on: table2, at}); 0.2 s later table2.removeFromParent(); run on. Events: 'put' with 0.0 mm, but the mug is now a child of the detached table and no longer in the scene. Nobody holds it either. step() only compares the roots of the thing and the person, never of place.on. That breaks the header's promise that a thing is always with one person or in the world.

**Mend.** In step() (and in put() itself) also treat root(place.on) !== root(person) as `gone`, and cancel, so the person keeps the thing.

**Second reader.** In step(), for 'put', treat root(place.on) !== root(person) as gone and cancel. Check the same in put() and return false.

## 17. [medium] PutPlace.at is kept by reference, so reusing the vector changes where the thing goes

`src/kits/characters/hands.ts:61`

const v = new Vector3(0,1,0.45); hands.put({on: table, at: v}); v.set(0.15,1.2,0.4). The mug is put down at (0.15,1.2,0.4) with the event 'put' and no error. Shared scratch vectors are usual in Three.js code, so two people told to put things down in one loop with the same vector both use the last value. If the new value is out of reach, the move misses. Reach was only checked for the first value, and the documentation does not say that the vector stays live.

**Mend.** Copy `at`, `yaw` and `on` in put(). If a moving place is wanted, offer it on purpose, for example `at` in the axes of `on`, which would also follow a moving table.

**Second reader.** Copy the place in put(): { on, at: at.clone(), yaw }. If following is wanted, offer it explicitly.

## 18. [medium] give() returns true for distances at which the receiver cannot reach the default second grip

`src/kits/characters/hands.ts:227`

player gives to player_f at 0.9 m (the distance the demo uses), giver updated first, and the thing has no `second` in its fit (userData.fit {} or {level: true}). give() returns true, then both get 'missed' after about 2 s, with the receiver's hand 21 to 23 mm away. At 0.8 m it works, and with second: [0,0,0.08] it works at 0.9 m. The check measures shoulder to meeting point, but the receiver goes to the default second grip 85 mm lower with its own hand turn. So the promise 'False when the other stands too far away' does not hold for a thing with the default fit.

**Mend.** Check the receiver with its real goal (second grip and wristFor against armOf), as take() and put() do, and return false when it is short. Or move the meeting point so that both reach.

**Second reader.** Check the receiver against its real goal (second grip and wristFor against armOf) at the meeting point, and return false when short, or move the meeting point.

## 19. [medium] Calling take() from the event callback during dispose() locks the thing for everybody

`src/kits/characters/hands.ts:301`

on: e => { if (e.what === 'dropped') hands.take(e.thing) } (pick it up again after a fall). Hold a mug and call hands.dispose(): the callback's take() returns true because `gone` is not yet set, then `gone` becomes true and update() returns at once from then on. The module's `moving` map keeps the mug as about to be taken. Another person's take(mug) returned false right away and still 10 s later. Nothing can free it, since the disposed object's move never ends.

**Mend.** Set gone = true as the first thing in dispose(), so that `free` is false in callbacks, then cancel, drop and put back. Make `moving` ignore an entry whose Hands is gone.

**Second reader.** Set gone = true before cancel() and drop(). Both still work, since neither checks `gone`.

## 20. [medium] A move started from the 'missed' callback of a handover is cancelled at once

`src/kits/characters/hands.ts:255`

one.give(two), and 0.1 s later one.cancel(). In one's 'missed' callback the game calls one.put({...}), which returns true. cancel() then goes on to move.other?.cancel(); two's move still names `one` as its other, so it calls one.cancel(), which ends the new put. Events: missed, missed, missed, and the mug is still held although put() had returned true. If the handover ends from two's side (two.fallen = true), the same callback works, so it depends on who ends it.

**Mend.** Unlink first: take both moves off and clean both sides before telling anybody, then send the two 'missed' events. Or cancel the other one only if its move is the partner of this very move.

**Second reader.** Take both moves off first (only if the partner's move has the same thing and names this one as other), then tell both.

## 21. [medium] HandMotion.seconds is required but never read

`src/kits/characters/hands.ts:29`

Only motion.contact is used (line 385). With { contact: 1, seconds: 3 } `busy` turns false at 1.68 s (contact + 0.7 s), so a game that waits for !busy starts the next move or walks off 1.3 s before the motion is over. The arm also leaves the motion for its own way back.

**Mend.** Stay busy, and not free, until motion.seconds, and time the way back by it. Otherwise remove the field before it becomes public.

**Second reader.** Keep busy true and the hands not free until motion.seconds, and time the way back by it. Otherwise remove the field before release.

## 22. [medium] With a motion, take() and put() say true at any distance; the callback also fires for moves that are then refused

`src/kits/characters/hands.ts:382`

`if (miss > 0 && !motion) return false`: with motions returning { contact: 1, seconds: 1.5 }, take(thing 30 m away) returns true, the game plays the whole motion, and then 'missed' comes. The doc of take() promises false when it is out of reach. Also, options.motions is called at line 363, before the reach is known: if it starts a clip and returns null, take() can still return false, and no event says that the move never began.

**Mend.** Check first and call motions only once the move is accepted. With a motion allow some margin (for example what a full stoop or a step adds), but still refuse what is clearly out of reach.

**Second reader.** Check the reach first and call motions only once the move is accepted. With a motion allow a margin, but still refuse what is clearly out of reach.

## 23. [medium] The hand jumps up to 13 to 16 cm in one frame when a reach is broken off

`src/kits/characters/hands.ts:614`

During a move arm.there already holds the eased value (line 497). After cancel() the same number goes through ease() again, so 0.16 becomes 0.03, and 0.84 becomes 0.97. Take a mug, and at 0.20 s call cancel() or remove the mug from the scene: the hand moves 12.9 cm in that frame (2.6 cm in the frame before); a broken-off put jumps 15.8 cm at 0.28 s. For a broken-off give, the 7 cm lift at line 623 also switches on suddenly, because this.move is null by then: the held level mug leaps 7 cm straight up. This happens whenever the other person falls, walks away or is removed in the middle of a move. The comment in cancel() says the arms go back from where they are.

**Mend.** Keep the uneased time in arm.there and ease it in one place, in reach(). Fix the lift when the move starts and let it run out with the arm instead of reading this.move.

**Second reader.** Store the uneased time in arm.there and ease it only in reach(). Fix the lift when the move starts and let it fade with the arm.

## 24. [medium] After taking or dropping on the move, hand and thing are dragged back to a fixed point in the world, through the body

`src/kits/characters/hands.ts:620`

On the way back arm.at and both.at stay where the thing was in the world for 0.7 s. If the person moves off on 'took' (the moment a game hears of it), a crate comes to 0.12 m from the body's axis when walking at 1.4 m/s (30 frames with its middle within 0.3 m of the axis, so inside the torso), to 0.03 m when turning at 6 rad/s, and to 0.33 m BEHIND the body when running at 4 m/s. A mug: 0.09, -0.04 and -0.38 m. After drop() at 4 m/s the hand is pulled to 0.42 m behind the body. Hand and handle stay together (gap 0 mm), so offBy shows nothing.

**Mend.** When the thing has changed hands, store arm.at, arm.turn, both.at and both.turn in the person's own frame and turn them back into the world each frame.

**Second reader.** Once the thing has changed hands, keep arm.at/turn and both.at/turn in the person's own frame and turn them into the world each frame.

## 25. [medium] give() says true and then always misses for people 0.86 to 0.95 m apart

`src/kits/characters/hands.ts:227`

player gives a mug with the default fit to player_f: at 0.82 and 0.84 m it works; at 0.86, 0.88, 0.90, 0.92 and 0.94 m give() returns true, the giver is there (0 mm), the receiver stays 9 to 38 mm short, and 2 s later both hear 'missed'; from 0.96 m on it returns false. With ped_stocky as the giver it already misses at 0.8 m. Crates at 1.2 m: also true, then missed. The check measures both people to the meeting point, without the receiver's own goal (8.5 cm lower by default, or fit.second; 8.5 cm nearer for two hands) and with a guessed 0.8 of the grip's length. The page hides it with a `second` of its own for the mug.

**Mend.** Test each arm as take() does: work out goal() for both people with the thing at the meeting point, and compare wristFor() with armOf().

**Second reader.** Work out goal() for both people with the thing at the meeting point and compare wristFor() with armOf(), as start() does for take and put.

## 26. [medium] A late step that touches a bone after Hands makes the reach pose stick for good when the animation stands still

`src/kits/characters/hands.ts:712`

putBack() restores a bone only when it is bit for bit as Hands left it. createHandGuard().apply(dt) (keepHandsOut) writes and normalizes the upper arm every frame, even when it pushes nothing. AnimationMixer writes a bone only when its value changes, so with a clip that holds still (timeScale 0, a clamped pose, a track with equal keys) the solved arm becomes the new 'was'. Measured: still pose, take, then put, guard before or after Hands.update: 4 s later busy is false and upperArmR is still 32.7 degrees off. Without the guard it is 0.

**Mend.** Offer a public restore() to call before the animation, as createReachLayer has, and name the order of the steps in the doc of update(). Also compare with a small angle instead of exact equality, and let createHandGuard leave the bone alone when it has nothing to push.

**Second reader.** Compare with a small angle instead of exact equality, and offer a public restore() to call before the animation, as createReachLayer has. Let createHandGuard leave the bone alone when it has nothing to push. Document the order of the steps.

## 27. [medium] PutPlace.yaw is ignored for hanging things and breaks the wrist for one-hand things

`src/kits/characters/hands.ts:460`

The person looks along +Z. A lantern (hangs) put with yaw 1.57 or 3.14 ends with yaw 0.00: line 460 handles `hangs` first, and the wardrobe turns hanging things to the person's heading every frame. A mug put with yaw 3.14 is turned right, but handR bends 179 degrees to do it (79 degrees at yaw 1.57). The yaw is a world angle, so `yaw: 0`, as the page passes it, twists the hand right round for anybody who stands on the other side of the table.

**Mend.** Limit the wrist to about 60 degrees from the easy turn and turn the thing itself over the last part of the way (relative to the grip). For hanging things, blend the turn to yaw in the same way. Otherwise document that yaw is only for things carried in two hands.

**Second reader.** For hanging things blend the turn to yaw over the last part of the way. For one-hand things limit the wrist and turn the thing relative to the grip. Otherwise document that yaw is only for two-hand things.

## 28. [medium] With a motion, take() and put() return true however far away the thing is

`src/kits/characters/hands.ts:382`

The comment on take(): 'False, and nothing happens, when ... it is out of reach.' The check is `if (miss > 0 && !motion) return false`. With motions: () => ({ contact: 0.5, seconds: 1 }) and a mug 30 m away, take(mug) returned true, and the only event was 'missed' after the 1.2 s of tries. All that time the person is busy and nobody else can take the mug. put() goes through the same line. Also, `motions` ('Told that a move begins') is called before the reach check, so a game that starts a clip there is told of moves that then return false.

**Mend.** Keep a reach check with motions too (for example against the full stoop, or a distance the motion states), call `motions` only once the move is certain, and write down in take(), put() and motions what holds. Test a thing far away with a motion.

**Second reader.** Keep a reach limit with a motion too, and call motions() only after the move is certain, or document both behaviors.

## 29. [medium] Pressing Fall during 'Hand over' leaves the other person spinning on the spot

`examples/features/dressing-room/main.ts:134`

start('fall') replaces the running generator. Person.turn() sets this.turning and only sets it back to 0 when it runs to its end, while Person.update() adds turning * dt every frame. Press Hand over, then Fall (key F or the button) while `yield* other.turn(...)` runs, at line 111 or line 116. fall() clears only the actor's speed and turning. Reproduced with the page's Person class: the other one turned 8.85 rad during the 2.8 s fall and 16 rad in the 5 s after it, and goes on until a move turns them again or somebody else is chosen.

**Mend.** When a fall cuts in, stop both people: a Person.stop() that sets speed and turning to 0, called for actor and other in start(). Or reset them in a finally block in turn() and go() and call steps.return() before replacing the generator.

**Second reader.** Reset speed and turning in a finally block in turn() and go() and call steps?.return() in start(), or stop both people there.

## 30. [medium] PutPlace.yaw does nothing for things that hang

`src/kits/characters/hands.ts:466`

The comment: 'Which way its front points, about the vertical, rad.' In goal(), `if (fit.hangs)` comes before the yaw branch, and the wardrobe turns a hanging thing to the way the person looks. Run: take a thing with { hangs: true }, then put({ on, at, yaw: 1.2 }). The event is 'put' and the thing stands at yaw 0.000. The same call without hangs gives 1.200. The page passes yaw: 0 for the lantern and the tool box with people who look along +Z, so it doesn't show there. No test uses yaw at all.

**Mend.** Turn a hanging thing about the vertical to place.yaw on its way down (the hand can stay as it is), or say in the comment that yaw is not for hanging things. Test yaw for plain, hanging and two-handed things.

**Second reader.** Turn the hanging thing to place.yaw on its way down, or state the exception in the comment.

## 31. [medium] HoldFit.level has no effect on a thing put into the hand with Wardrobe.hold()

`src/kits/characters/hands.ts:549`

HoldFit.level says 'Stays upright in front of the body, as a full mug does: see Hands'. Only Hands.hold(), after a take or receive, sets arm.level. A game that starts with somebody already holding a mug has only one way to do that: hands.wardrobe.hold(mug, 'R') with fit { level: true }. After 1 s of hands.update() the mug's up axis had y = 0.27, so it is tipped about 75 degrees. Hands has no method to start with something in the hand.

**Mend.** In update(), take arm.level from what the wardrobe holds in that hand, or give Hands a method that puts a thing into a hand at once and sets level and both. Add a test.

**Second reader.** Derive arm.level in update() from the fit of what the wardrobe holds, or add a public Hands method that places a thing in the hand at once.

## 32. [medium] dispose() tells the game before it is closed: a game that tries again on 'missed' locks the thing for good

`src/kits/characters/hands.ts:298`

dispose() calls cancel() and drop() first and sets `gone` last. With on: (e) => { if (e.what === 'missed') ana.take(mug); }, call ana.take(mug), one frame, then ana.dispose(). The listener's take() is accepted inside dispose(), the mug goes into the module's `moving` map, and then ana is gone and never updates again. Afterwards another person's take(mug) returned false, and will for ever. Nothing in the API frees it.

**Mend.** Set this.gone = true at the start of dispose() (keeping putBack() working), so that take, put and give are refused from inside the listener. Test it.

**Second reader.** Set this.gone = true as the first thing in dispose(), before cancel() and drop().

## 33. [low] wardrobe.hold() during a take makes the other thing vanish

`src/kits/characters/hands.ts:510`

hands.take(mug, 'R'); 0.2 s later hands.wardrobe.hold(key, 'R') (equip from the inventory); run on. 'took' is reported for the mug, and the key has parent null and no owner: it is in no hand and not in the world, and no event names it. step() only looks at who has the mug, not at whether the hand is still free, and Wardrobe.hold then does takeOff(before) without a place to put it.

**Mend.** In step() for take and receive, cancel when one of the move's hands holds something else. Or let Hands.hold() drop what is there to `ground` with a 'dropped' event.

**Second reader.** In step() for take and receive, cancel when wardrobe.held(arm.side) is already something.

## 34. [low] One long frame ends a move as 'missed' without trying it

`src/kits/characters/hands.ts:493`

take(mug), run 0.1 s, then a single update(1.9) (tab in the background, shader compile, loading): 'missed', although the mug is in reach and nobody moved. With update(1.0) it is taken. The time limit is checked before the hand has been moved to the goal even once, so any dt above about 1.2 s plus the rest of the reach fails.

**Mend.** Limit dt for the move, for example move.time += Math.min(dt, 0.1), or count TRIES only from the first frame in which the hand was at its goal.

**Second reader.** In step(), cap the time added per frame (for example min(dt, 0.1)), or test the limit only after the hand has been at its goal.

## 35. [low] The 'dropped' speed is huge after a teleport

`src/kits/characters/hands.ts:290`

Hold a mug, model.position.x += 100 (respawn, door), update(1/60), then fallen = true or drop(): event.speed = (5999.98, 0.004, 0.013) m/s. The event is meant for the game to let the thing fall, so handing it to physics shoots the mug out of the level.

**Mend.** Set arm.was to NaN when the person's root jumps further than is plausible in one frame, or limit the speed (for example to 15 m/s). Or offer a public method to call after a teleport.

**Second reader.** Reset arm.was to NaN when the grip moved an implausible distance in one step, or clamp the speed.

## 36. [low] Wardrobe.takeOff(thing, into) moves a thing that somebody else holds and leaves it owned by them

`src/kits/characters/dress.ts:194`

p holds a mug; q.wardrobe.takeOff(mug, table) returns false ('whether it was there'), but the mug is now a child of the table while p.held('R') is still the mug. With a crate p goes on carrying it while its parent is the scene: it followed p 2 m. This `if (into)` was there before the change, but it breaks the new rule that nobody has what somebody else has. Hands.letGo can reach it too when a 'missed' callback has just given the thing to someone else during drop().

**Mend.** Return false at the start of takeOff when this.worn does not have the thing, before into.attach(). In Hands.drop, check again after cancel() that the thing is still held.

**Second reader.** In takeOff, return false before into.attach() when this.worn does not have the thing.

## 37. [low] Without `ground`, disposing after the model has left the scene takes the held thing with it

`src/kits/characters/hands.ts:331`

new Hands(model) without `ground`; take a mug; model.removeFromParent(); hands.dispose(). Event 'dropped', but the mug is now a child of the removed model and not in the scene, although dispose() says 'what they hold stays there'. `ground` falls back to person.parent, which is null by then, and after that to the person.

**Mend.** Remember the last parent seen in the constructor and in update(), and use it when person.parent is null. Or make `ground` required, or state that dispose() has to come before removing the model.

**Second reader.** Remember the last non-null person.parent (in the constructor and in update) as the fallback, or document that dispose() comes before removing the model.

## 38. [low] A thing with matrixAutoUpdate = false is taken but does not go into the hand

`src/kits/characters/hands.ts:555`

mug.updateMatrix(); mug.matrixAutoUpdate = false (usual for static props); take(mug) tells 'took' with 0.0 mm, but 2.5 s later the mug is at (-0.63,0.61,1.11) while the grip is at (-0.28,0.79,0.09), about 1.1 m apart. fixed(), settle() and Wardrobe.hold write position and quaternion but never the matrix, so the old matrix from the table is used under the grip.

**Mend.** Turn matrixAutoUpdate on while the thing is held and restore the old value at letGo (attach() then updates the matrix), or call thing.updateMatrix() after every write.

**Second reader.** Turn matrixAutoUpdate on while the thing is held and restore it in takeOff, or call updateMatrix() after every write. Wardrobe.wear and Wardrobe.hold need it too.

## 39. [low] HandMotion.seconds is required but never read

`src/kits/characters/hands.ts:29`

Found by reading the code: only motion.contact is used (lines 385 and 497). A motion {contact: 1, seconds: 4} ends the move at contact, and the hand is led back in the fixed 0.7 s, after which `busy` is false and the next take() or put() is accepted while the clip still has over 2 s to go. The field is documented as 'when the motion is over', so whoever builds motions on this will rely on it.

**Mend.** Use it: for a move with a motion, stay busy and blend back until `seconds`. Or remove the field before the API is published.

**Second reader.** Keep the move's hands busy and blend back until `seconds`, or remove the field before publishing.

## 40. [low] PutPlace.yaw is ignored for things that hang

`src/kits/characters/hands.ts:459`

Hold a lantern (fit.hangs), put({on: table, at, yaw: 1.5}): 'put' is reported and the lantern stands with yaw 0.000, the way the person looks. The documentation of `yaw` ('which way its front points') names no exception.

**Mend.** During the put, turn a hanging thing toward place.yaw with the arm's `there` after the wardrobe has hung it. Or document that yaw does not apply to things that hang.

**Second reader.** Turn a hanging thing toward place.yaw by the arm's `there` after the wardrobe has hung it, or document the exception on PutPlace.yaw.

## 41. [low] HandMotion.contact under 0.3 s makes the hand leap

`src/kits/characters/hands.ts:497`

The blend is always 0.3 s long and ends at contact, so a shorter contact starts in the middle of it. Largest hand step in one frame at 60 Hz, mug 0.42 m ahead: contact 0.3 gives 12 cm, 0.2 gives 23 cm, 0.1 gives 44 cm, 0 gives 48 cm. A quick snatch motion would show a jump.

**Mend.** Blend over min(0.3, contact), and hold contact to a minimum such as 0.15 s, or state the minimum in the doc.

**Second reader.** Blend over min(0.3, contact), and give contact a minimum or document one.

## 42. [low] Wardrobe.of() and held() go on naming an owner after a thing was re-parented by hand, and then nobody can take it

`src/kits/characters/dress.ts:106`

New in this change: ownership lives in a WeakMap that only takeOff() clears. Person A holds a mug; the game calls scene.add(mug), the usual three.js way and common in code that already uses Wardrobe. hands.held('R') is still the mug, Wardrobe.of(mug) is still A, and B.hands.take(mug) returns false for ever, without a reason.

**Mend.** In Wardrobe.of() and held(), check that the thing still hangs on that person (its parent is the grip, chest or spot bone) and forget it otherwise. Or state in the docs that a thing leaves a person only by takeOff().

**Second reader.** In of() and held(), check that the thing still hangs on its grip, chest or spot bone, and forget it otherwise. Or state in the doc that takeOff() or drop() is the only way out.

## 43. [low] A dt of 2 s or more ends a take as 'missed' without trying

`src/kits/characters/hands.ts:493`

step() adds dt and compares with seconds + TRIES before it brings the hand there. A mug in easy reach: update(1) gives 'took'; update(2), 2.1 or 2.5, as after a switched tab or a long stall in a game that does not limit dt, gives 'missed'.

**Mend.** Cancel only if the previous step already had time >= seconds + TRIES, or limit dt inside update().

**Second reader.** Cancel only if move.time was already past seconds + TRIES before this step, or limit dt inside update().

## 44. [low] The speed told with 'dropped' is one raw frame difference, so a teleport throws the thing away

`src/kits/characters/hands.ts:290`

Hold a mug, move the model 50 m (respawn, change of place, moved world origin), update once, drop(): the event says 3000 m/s. The page passes this speed straight on to the fall. One noisy frame, such as the 13 cm jump above, would give about 8 m/s.

**Mend.** Smooth the speed over about 0.1 s and limit it (for example to 15 m/s), or start afresh when the person's root has jumped.

**Second reader.** Limit the speed, or start it afresh when the person's root has jumped. Averaging over about 0.1 s alone would make the teleport case last longer, so it needs the limit too.

## 45. [low] People with empty hands cost almost as much as people who carry, and every frame makes garbage

`src/kits/characters/hands.ts:275`

30 people, Node on this server, update() only, per frame: empty hands and no move 0.42 ms and about 60 KB of garbage; level mugs 0.59 ms and 119 KB; crates 1.45 ms and 227 KB (about 13 MB/s at 60 Hz). Their mixers take 0.05 to 0.1 ms. Without anything to do, update() still forces the matrices of about 100 objects per person and walks the chain again for every getWorldPosition(). A phone is several times slower. bend(), facing(), heading callers, within() and solveTwoBone() create new vectors and quaternions on every call, while the engine's guard and stances allocate nothing per frame.

**Mend.** Return early after putBack() when there is no move, nothing level or in both hands, no way back and no stoop (only the fingers and hanging things then need an update), and use fixed scratch objects in bend(), facing(), upright(), carried() and within().

**Second reader.** Return early after putBack() when there is no move, nothing level or in both hands, no way back and no stoop (still update fingers, hanging things and arm.was for the speed). Use fixed scratch objects in bend(), facing(), upright(), carried() and within().

## 46. [low] A person taken out of the scene without dispose() in the middle of a take keeps the thing locked, though the header says the move ends

`src/kits/characters/hands.ts:18`

The header: 'A move that can't be finished, because somebody fell, was removed or went too far away, ends, and the thing stays where it was.' Run: ana.take(mug), 0.1 s, model.removeFromParent(), and the game stops updating her, as games do. A second person's take(mug) returns false from then on, because moving.has(thing) is true and only her own step() clears it. The test for somebody leaving covers a give, where the other person's step() ends the move.

**Mend.** In take(), treat an entry in `moving` as free when that Hands is gone, its person has another root than the thing, or it has no such move. Or say in the header and at take() that dispose() must be called when somebody is removed.

**Second reader.** Say in the header that dispose() is needed when somebody is removed, or treat a `moving` entry as free when its owner is no longer in the thing's scene.

## 47. [low] With the default ground, dispose() after the model was removed drops things onto the removed person

`src/kits/characters/hands.ts:298`

The comment: 'They are taken out of the world: what they hold stays there.' The default ground is person.parent ?? person, read at the time of the drop. Run: new Hands(model) without `ground`, take a mug, model.removeFromParent(), hands.dispose(). The mug's parent is then the removed model, and it is out of the scene. Removing first and disposing second is a usual order. The tests always pass `ground`.

**Mend.** Remember the last parent the person had (for example in update()) and use it as the default ground, or make the comment say: call dispose() before you remove the model, or give `ground`. Test the default ground.

**Second reader.** Remember the person's last parent in update() and use it as the default, or document the order.

## 48. [low] Calls made from the `on` listener, or one after the other, return false without a word, and no event says when the person is free

`src/kits/characters/hands.ts:50`

`on` is 'told of everything that changes hands, in the same step', so the natural way to chain is on: (e) => { if (e.what === 'took') ana.give(ben); }. Run: give() returned false there, because the hand is still on its way back (busy is true for about 0.7 s, longer after a stoop). The example in the header (lines 7 to 9) shows take, put and give in a row; typed as it stands, the second and third return false. Nothing in the comments on `on`, put() or give() says so, and put()'s list of reasons ('there is none, or the place is out of reach') leaves out 'busy'.

**Mend.** Name 'busy' among the reasons for false in take(), put() and give(), say at `on` that the hands are still busy then, and put the 'a moment later' of the catalog snippet into the header example. An added event for 'free again' would close the gap without renaming anything.

**Second reader.** Name 'busy' among the reasons for false in take(), put() and give(), and say at `on` that the hands are still on their way back.

## 49. [low] pace: 0 starts a move that never ends

`src/kits/characters/hands.ts:385`

`pace` is described as 'How quick they are: 1 is somebody calm' with no lower bound. With pace: 0, move.seconds is Infinity: take(mug) returned true, and after 5 s there was no event and busy was still true. The time limit (seconds + TRIES) is Infinity too, so 'missed' never comes and the mug stays locked for everybody. A game that maps tiredness or slow motion to pace gets there easily.

**Mend.** Throw a RangeError in the constructor for a pace that is not a finite number above 0, or clamp it, and state the range in the comment.

**Second reader.** Throw a RangeError for a pace that is not finite and above 0, or clamp it, and state the range.

## 50. [low] give() and take() succeed behind the back

`src/kits/characters/hands.ts:230`

Only distance is checked. Two people 0.6 m apart, back to back: one.give(two) returned true and ended with 'gave' and 'received'. take() of a thing at (-0.2, 1.1, -0.35), behind the person, returned true and ended with 'took'. The arms have to reach back through their own bodies. The comments name only reach and free hands, and give() has no standFor() of its own: the page uses its own distances (0.9 m, 1.12 m for two hands) and turns both people by hand.

**Mend.** Refuse goals well behind the shoulders, or say in give() and take() that the game has to turn people first, and give the distances for a handover in the comment.

**Second reader.** Document that people must face the thing or each other and the distance for a handover, or refuse goals well behind the shoulders.

## 51. [low] The page ships an older crane operator than the newest one on the branches

`examples/public/assets/visitors/crane-operator.glb:1`

The file is blob ee6e1143 (from 91d6606a, Jan 1 15:52). origin/feat/lathe-people-1 has a newer build, 48fba610 (be10dac3, Jan 1 18:41, 'add hand_tone.py cheek-match step to make.py and refresh person GLBs'), which matches the color of the hands to the face. The dock worker on the base already got that kind of mend ('with his hands in his own skin color'). Nothing that was on the base is replaced by an older version, and the seven things are the newest builds I found.

**Mend.** Check the newer crane operator and take it if it is the wanted one, or say why the older one stays.

**Second reader.** Copy the newer file from docs/proof/j412/crane-operator on origin/feat/lathe-people-1, if it is the approved one.

## 52. [low] Downloads that the page never shows: knit cap normal map and the crane operator's far stages

`examples/public/assets/things/knit-cap.glb:1`

knit-cap.glb is 450 KB, of which 293 KB is one 1024 x 1024 WebP normal map. The same map is 37 KB for the hard hat and 33 KB for the backpack. crane-operator.glb is 2.46 MB, of which about 446 KB belongs only to its far stages (the nodes body-phone, arms-phone and so on, and 'Stage 3' with a 192 KB PNG). They hang only on MSFT_lod, which the page's plain GLTFLoader doesn't read, so even ?tier=phone draws the full model (about 31,000 triangles). All four people are loaded before the first picture although two are shown, so a phone downloads roughly 6.5 MB first.

**Mend.** Pack the cap's normal map at 512 or lower quality, store the 'Stage 3' card as WebP, use the phone stage on the phone tier (or ship this page a file without the stages), and load the second pair of people when they are chosen.

**Second reader.** Repack the cap's normal map smaller, and ship the page a crane operator without the far stages or use them on the phone tier.
