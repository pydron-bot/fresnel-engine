# Pedestrian AI: todo from how GTA V's NPCs think

Ideas from a YouTube video on GTA V's pedestrian AI (<https://youtu.be/wpTxRBUQf1k>), noted 2026-12-19 from a pasted transcript.
Nothing here is started. **The numbers are the video's claims, not checked against anything; treat them as starting
points to tune, not facts.** GTA V is a reference for ideas only: don't copy its data tables or names (see the clean-room rule in
`docs/dms/CONVENTIONS.md`); build our own tables and tune them in play.

**Where it goes.** The mechanisms are generic, so they belong in the **engine** (`SidewalkCrowdSim` / `CityMood` in the
urban kit, `src/ai/`), with **Curbside as a consumer** that supplies data (`examples/curbside-city/crowdProfile.ts` already
has the 70 % calm / 20 % fighter / 10 % armed split and district densities). Per `docs/PORTING_1TO1_GUIDELINES.md`, anything
that changes how Curbside's people behave differs from the original game, so **talk each item through with Derek before
building it** (the rule for a new porting domain applies, and these are extensions, not ports).

## What the video says (summary)

- **Senses.** About 60 m of sight, front half-circle only; sideways only within ~5 m; nothing behind. Most reactions come
  from **broadcast events** instead: 47 kinds, each with its own range (gunshot heard at 100 m / seen at 45 m, car alarm 30 m,
  dead body 14 m). One kind is "weird person" (a character within 4 m gets stared at and commented on).
- **Delay.** Each event kind has a random reaction delay (gunshot: 0.2–0.5 s per person), so a crowd reacts as a ripple.
- **Decision rules.** A rule list per event kind; each rule depends on distance, on foot / bike / car, and who caused it.
  Nearly all pedestrians share one list (car crash within 7 m: run; further: hurry off; dead body: stare, then leave, the
  "go and look" response exists with chance 0; only cops and guards check bodies). A choice becomes a **task**, and tasks
  chain (react → run → phone out).
- **Personality for fight-or-flight.** 90+ personalities (e.g. "young average tough man") each pointing to a **bravery
  type**: odds of fighting or fleeing per what the player holds. Typical man: 30 % fight fists, 0 % with any weapon
  (always runs); old / weak types always run; construction workers and truckers square up to fists, never guns; gang
  members fight even a gun. Flags: braver in a group, chase you after a car crash.
- **Arguments.** Standing in someone's face, following ~10 s, bumping or honking starts one; most walk away muttering.
  Tough types (and many people with friends) get an **anger meter**: +¼ per provocation and per couple of seconds in their
  face; ¼ mouth off, ½ square up, ¾ swing; walk away early and they get a "won the argument" line. Insults: 15 % threaten to call the cops.
- **Driving by personality.** Skill and aggression scores out of 10 (gang 7–10, old drivers ≤ 5); two favourite radio genres per model.
- **Attention scoring.** Everything nearby gets a score that sets what people look at: walking 1×, running 5×, a fight 10×,
  a flashy car 20×, being hassled 100×. Within 8 m of a flashy car 40 % stop for a photo; people who stop to watch a crash
  have 25 % chance to film it.
- **Scenario points.** 111,000 spots where a character does something (smoke, lean, sit). Most have **time windows**
  (7–11, 15–18, after 22:00 for smoking / drinking / sleeping homeless), most don't start in rain, and the switch to the
  rain walk is staggered (8 people per 3 s) so a street never changes in one frame.
- **Director.** Per-event timers (about 1–14 min) spawn small staged moments (jaywalker, crime, reckless driver, a chase that
  isn't the player's); timers run at half speed while the player stands still.
- **Culling.** A pedestrian that hurried away from a scene is deleted 10 s later if ≥ 20 m from the player; a driver who
  bailed out has a 50 % chance to vanish beyond 10 m.
- **GTA VI (per Rockstar, as the video reports it).** Holding a weapon makes people uneasy and move away (a slung rifle is
  fine); NPCs carry weapons and may refuse a carjacking or shoot; per-pedestrian traits shaped by what they saw and how you
  treated them; greeting, taunting, calming people down; much larger animation set.

## Items

Check off as they land and note the version. Suggested order is by value for the least code.

### Engine

- [ ] **P1. Event broadcast with ranges.** A small `ShockEvent` bus: `{ kind, pos, heardRange, seenRange, source }`, with a
  table of kinds (gunshot, explosion, crash, siren, body, fire, weapon drawn, player sprinting at someone …). A person reacts
  only if they heard it, or saw it (inside their sight cone and range). Cheap with the existing spatial hash (`src/ai/spatialHash.ts`).
- [ ] **P2. Sight cone and awareness.** Front half-circle at long range, a short radius to the sides, nothing behind. Reuse
  for the DMS `seen` flag: when a thrown object or car is a threat to a person, send `dms.send('threat', …)` with `seen`
  from this test (R6 already treats the front hemisphere as seen; make the cone the single source of truth).
- [ ] **P3. Per-person reaction delay.** Random delay per event kind (0.2–0.5 s for a shot), so crowds ripple. Almost free; do it with P1.
- [ ] **P4. Decision rules as data.** One rule list per event kind (distance bands, on foot / vehicle, cause) returning a task;
  a task chain runner (react → flee → phone). Keep data separate from `SidewalkCrowdSim` so a game supplies its own list.
- [ ] **P5. Bravery types.** A few types (calm, tough, weak, gang, worker) with fight / flee odds by what the player holds
  (fists, melee, firearm), group-courage and chase-after-crash flags. Curbside's 70 / 20 / 10 temper split becomes the default mix.
- [ ] **P6. Anger meter and arguments.** Provocations (in the face, following, bump, horn) fill a meter in steps (mouth off,
  square up, swing); leaving early ends it with a line. Needs a small barks / audio hook.
- [ ] **P7. Attention scores.** What a person looks at: weighted by activity (walk / run / fight / flashy car / being hassled).
  Drives head-look through the existing DMS `headLook`; also gives photo / film chances (flashy car, crash).
- [ ] **P8. Scenario points with schedules.** Spots (smoke, lean, sit, sleep) with hour windows, a weather veto, and staggered
  switch-over when the weather changes. Pairs with the day / night densities Curbside already has.
- [ ] **P9. Director.** Per-kind timers that stage small events near the player (jaywalker, a crime, a reckless driver,
  a pursuit that isn't yours), slowing down while the player is still. Check against the police / wanted systems first.
- [ ] **P10. Despawn rules.** Delete people who fled a scene once far and unseen, and abandoned drivers beyond a distance.
  Check the existing crowd budget before adding more.
- [ ] **P11. Driver personality.** Skill and aggression scores per driver, feeding the traffic sim's lane-keeping, speed and
  honking (`src/ai/traffic.ts`, `laneShift.ts`).

### Curbside (data and tuning once the engine pieces exist)

- [ ] **C1. Fill the tables for Curbside:** event ranges, bravery types per district, scenario spots per district (the five
  districts in `crowdProfile.ts`), schedules by hour, rain walk.
- [ ] **C2. Weapon-in-hand unease.** Walking holding a weapon makes people uneasy and move away before you aim at them
  (the video's GTA VI point); a slung weapon doesn't. Needs a "holstered / slung / held" state on the player.
- [ ] **C3. Armed civilians refusing carjackings.** Some drivers refuse or shoot back; ties to the existing armed 10 %.
- [ ] **C4. Reaction to DMS events.** Nearby people look at a ragdolled person, react to a car coming at them (R6 `threat`
  with `kind: 'vehicle'`), and the crowd ripple uses P3.

## Open questions for Derek

1. Is this a Curbside change (and so a deviation from 1:1), or a general engine feature that Curbside opts into?
2. Which items are wanted for the game feel: the crowd ripple and bravery types (P1–P5) are the cheapest and most visible.
3. Are the video's numbers (47 event kinds, 90 personalities) worth matching, or do we want a much smaller set?
