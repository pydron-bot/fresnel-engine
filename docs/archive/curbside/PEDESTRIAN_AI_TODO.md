# Pedestrian AI: todo from how GTA V's NPCs think

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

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

- [x] **P1. Event broadcast with ranges.** (`v7.42.0`, `src/ai/pedestrianAI.ts` `ShockEventBus`) — 15 event kinds with `heardRange` / `seenRange`, backed by `SpatialHash2D`.
- [x] **P2. Sight cone and awareness.** (`v7.42.0`, `checkSightCone()`) — front half-circle, `5 m` side radius, nothing behind unless heard; drives DMS `threat.seen` via `notifyVehicleThreatToDms()`.
- [x] **P3. Per-person reaction delay.** (`v7.42.0`, `ShockEventBus` ripple queue) — seeded random delay per event kind so crowds ripple naturally.
- [x] **P4. Decision rules as data.** (`v7.42.0`, `DEFAULT_DECISION_RULES`, `evaluateDecisionRules()`, `PedTaskChainRunner`) — data-driven task chains (`stare -> hurryOff`, `cower -> flee -> callCops`, `stare -> filmPhone`).
- [x] **P5. Bravery types.** (`v7.42.0`, `DEFAULT_BRAVERY_PROFILES`) — `calm`, `tough`, `weak`, `gang`, `worker`, `guard` with fight/flee odds by held weapon, group courage, crash chase, and carjack refusal.
- [x] **P6. Anger meter and arguments.** (`v7.42.0`, `AngerMeter`) — `inFace` / `following` / `bump` / `honk` / `insult` escalation (`mouthOff -> squareUp -> swing`), `wonArgument`, and `15%` `callCops` insult bark hook.
- [x] **P7. Attention scores.** (`v7.42.0`, `selectAttentionTarget()`, `shouldStopForFlashyCarPhoto()`, `shouldFilmCrash()`) — weighted look-at selection driving DMS `headLook` plus photo/film rolls.
- [x] **P8. Scenario points with schedules.** (`v7.42.0`, `ScenarioPointManager`, `isScenarioActiveAt()`) — hour windows, rain veto, and staggered `8 per 3 s` weather switch-over.
- [x] **P9. Director.** (`v7.42.0`, `CityEventDirector`) — ambient scene timers running at half speed while the player stands still.
- [x] **P10. Despawn rules.** (`v7.42.0`, `shouldDespawnFleeingPed()`, `shouldDespawnAbandonedDriver()`) — fleeing peds (`10 s` / `≥ 20 m` unseen) and abandoned drivers (`50%` > `10 m`).
- [x] **P11. Driver personality.** (`v7.42.0`, `createDriverPersonality()`, optional `TrafficAgent.personality`) — skill/aggression `[0..10]`, speed/honk scales, and two radio genres.

### Curbside (data and tuning once the engine pieces exist)

- [x] **C1. Fill the tables for Curbside:** (`v7.42.0`, `examples/curbside-city/crowdProfile.ts`) — `CURBSIDE_BRAVERY_BY_DISTRICT`, `CURBSIDE_SHOCK_EVENT_OVERRIDES`, and `CURBSIDE_SCENARIO_SCHEDULES` for all five districts.
- [x] **C2. Weapon-in-hand unease.** (`v7.42.0`, `emitWeaponUnease()`) — `'held'` triggers `weaponDrawn` unease; `'slung'` and `'holstered'` do not.
- [x] **C3. Armed civilians refusing carjackings.** (`v7.42.0`, `resolveCarjackReaction()`) — returns `'comply' | 'refuse' | 'shootBack'` from bravery + armed state.
- [x] **C4. Reaction to DMS events.** (`v7.42.0`, `applyAttentionToDms()`, `notifyVehicleThreatToDms()`) — bridges attention targets to `headLook`, vehicles to R6 `threat` using `checkSightCone()`, and `'ragdoll'` shock ripples.

## Open questions for Derek

1. Is this a Curbside change (and so a deviation from 1:1), or a general engine feature that Curbside opts into?
2. Which items are wanted for the game feel: the crowd ripple and bravery types (P1–P5) are the cheapest and most visible.
3. Are the video's numbers (47 event kinds, 90 personalities) worth matching, or do we want a much smaller set?
