# Curbside City — 1:1 UI & Story Port Plan

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

**Status:** Port plan written for `6.7.0`. Phases 1–2 are in the game as of 6.14.0 (title, pause, countdown, Options with Point/Classic steering), phases 3–4 as of 6.18.0 (saves, WASTED/BUSTED, perk card, cold open, payphone jobs). Phase 5 is open: the full HUD, shop and progress sheets (`WIRING_TASK13_UI_SCREENS.md`). See `STATUS.md`.  
**Source Audited (read-only):** `github.com/pydron-bot/curbside` (`src/`)  
**Target:** Fresnel Engine reusable UI kit (`src/ui/`) + Curbside port (`examples/curbside-city/`)

---

## 1. Original Curbside UI Inventory (`src/ui/`)

Original Curbside's `src/ui/` spans **100 files / 23,796 LOC** (**73 `.ts` files / 16,608 LOC** + **27 `.css` files / 7,188 LOC**).

### 1.1 Core UI Infrastructure & Input Primitives (12 `.ts` + 4 `.css`)
| File | LOC | Screen / Piece | Dependencies | Game State Read / Written |
|---|---:|---|---|---|
| `menu.ts` | 183 | `MenuNav` spatial keyboard/gamepad nav, `menuButton()`, `overlay()`, `Panel` interface | `core/input`, `ui/{icons,tap}`, `tokens.css`, `menu.css` | DOM rects & `NavCommand`; no direct game state |
| `frontDoor.ts` | 271 | Menu stack controller (`FrontDoor`): title ↔ play ↔ pause ↔ settings/howTo/character/versions + rotate 3-2-1 | `audio/gameAudio`, `core/input`, `ui/{countdown,howToPlay,characterPicker,pauseOverlay,rotateOverlay,settingsPanel,titleScreen,versionHistory}` | Reads `input.lastDevice`, `isPaused()`, `pauseReason()`; drives `startGame()`, `enterTitle()`, `restart()`, `setPaused()` |
| `domWrite.ts` | 33 | Change-only DOM setters (`textSetter`, `styleSetter`, `hiddenSetter`) | None | None (prevents per-frame layout/repaint) |
| `tap.ts` | 154 | Multi-touch-safe `onTap()` (fires while thumb holds virtual stick) | `ui/tapTracker` | None |
| `tapTracker.ts` | 195 | Pure tap/slop/scroll-cancel state machine (`TapTracker`) | None | Pure logic |
| `icons.ts` | 231 | Inline 24×24 SVG icon registry (`ICONS`, `icon()`) | None | Static SVGs (already 1:1 in `examples/curbside-city/controls/icons.ts`) |
| `safeArea.ts` | 47 | Notch/Dynamic Island CSS inset probe (`safeInsets()`) | None | Reads CSS env safe-area insets |
| `gestures.ts` | 34 | Blocks iOS Safari pinch/double-tap/callout (`blockBrowserGestures()`) | None | DOM touch/gesture listeners |
| `wakeLock.ts` | 90 | Screen Wake Lock wrapper (`ScreenAwake`) | None | `navigator.wakeLock` |
| `installPrompt.ts` | 51 | PWA `beforeinstallprompt` capture | None | Browser install prompt |
| `mouseAim.ts` | 70 | Ground-plane raycast for mouse aim | `three`, `core/{aim,input}` | Reads camera + cursor; writes `input` aim |
| `haptics.ts` | 157 | Event-driven gamepad rumble + iOS/Android haptics | `core/{events,input,settings}` | Reads `settings.haptics`, `bus` combat/crash events |
| `tokens.css` / `core.css` / `menu.css` / `style.css` | 1,297 | Design tokens, overlay/card/sheet styles, mobile landscape rules | — | CSS |

### 1.2 Front-Door Menus & Options Screens (8 `.ts` + 2 `.css`)
| File | LOC | Screen / Piece | Dependencies | Game State Read / Written |
|---|---:|---|---|---|
| `titleScreen.ts` | 359 | Wordmark, `PLAY`, gated modes (`CHAOS RUN`), gated `OBSERVE` / `MY MAPS`, `CHARACTER`, `SETTINGS`, `HOW TO PLAY`, `BEST`, iOS A2HS tip, attract captions | `core/{version,input,settings}`, `audio/gameAudio`, `ui/{icons,installPrompt,menu,scoreHud,tap}` | Reads `best`, `input.lastDevice`, `settings`; writes `localStorage['curbside.a2hsTip']` |
| `characterPicker.ts` | 107 | `Title → CHARACTER` sheet (`MALE` / `FEMALE` SVG preview cards) | `audio/gameAudio`, `core/settings`, `ui/{icons,menu}` | Reads/writes `settings.character` via `updateSettings()` |
| `pauseOverlay.ts` | 261 | `PAUSED` card (`RESUME`, `SETTINGS`, `HOW TO PLAY`, `MAP`, dynamic `PROGRESS`/`SHOP`/`TEST` chips, 2-tap `RESTART`/`QUIT`), `contextLost` & `rotate` states | `core/{build,version,input,settings}`, `ui/{icons,menu}` | Reads `PauseReason`, `input.lastDevice`, `settings` |
| `settingsPanel.ts` | 362 | 2-column `SETTINGS` / Options sheet: **SOUND** (Master/SFX/Music), **EXTRAS** (Neon filter, Test tools), **CONTROLS** (Point/Classic steering, Left-handed, Vibration), **DISPLAY** (View Top-down/Angled, Graphics Auto/High/Med/Low, Perf overlay, Police scanner), header links (`STORY → REPLAY OPENING`, `VERSION HISTORY`). **Target home for `HANDLING` slider group** (from `handlingSettings.ts`) | `audio/gameAudio`, `core/{build,version,settings}`, `ui/{icons,menu,tap}` | Reads/writes `settings` (`curbside.settings`) via `updateSettings()` |
| `howToPlay.ts` | 188 | Device-aware `HOW TO PLAY` sheet + `RADAR_LEGEND` | `audio/gameAudio`, `core/{input,settings}`, `ui/{icons,menu,radarLegend}` | Reads `input.lastDevice`, `settings` |
| `versionHistory.ts` | 95 | `Settings → Version history` sheet | `audio/gameAudio`, `core/{build,changelog,version}`, `ui/{icons,menu}` | Reads `VERSION`, `BUILD_ID`, changelog |
| `rotateOverlay.ts` | 49 | Portrait `"Rotate your phone"` blocker | `ui/icons` | Orientation listener |
| `countdown.ts` | 69 | Full-screen `3-2-1` resume countdown | `audio/gameAudio` | Timer + callback |
| `title.css` / `audio.css` | 627 | Title layout, attract fade, radio toast styles | — | CSS |

### 1.3 In-Game HUD, Radar, Wanted, Score & Feedback (17 `.ts` + 9 `.css`)
| File | LOC | Screen / Piece | Dependencies | Game State Read / Written |
|---|---:|---|---|---|
| `hud.ts` | 387 | Segmented HP + damage ghost, weapon + ammo, SVG arc speedometer + inner car-HP arc + `GET OUT!`, top-centre pause, device-aware prompts (`E GET IN`), hurt vignette, perf line, owns `ScoreHud`, `WastedScreen`, `RunStats` | `core/{events,input,settings}`, `entities/vehicle`, `game/{player,runStats}`, `systems/{score,weapons}`, `world/pickups`, `ui/{domWrite,icons,scoreHud,tap,wastedScreen}` | Reads `HudFrame`, `settings.perfOverlay`, `bus` events |
| `combatHud.ts` | 56 | Cyan body-armour strip + nitro bar | `ui/icons`, `feel.css` | Reads `player.armour`, `nitro.level` |
| `scoreHud.ts` | 243 | Score, `BEST`, combo multiplier + timer bar, scrolling event feed | `systems/score`, `ui/domWrite` | Reads `Score`; writes `localStorage['curbside.best']` |
| `wantedHud.ts` | 164 | 1–5★ stars (evading flash), siren edge glow, `BUSTING…` bar | `core/events`, `ui/domWrite`, `wanted.css` | Reads `WantedFrame` (from `heatPresenter.ts`) |
| `wastedScreen.ts` | 121 | Shared `WASTED` (red) / `BUSTED` (blue) overlay: score, best, NEW BEST, time alive, KOs, cars wrecked, `POINTS LOST`, `HOSPITAL`/`CASH FINE` bill, `+CRED` + level bar + `LEVEL UP` badge, respawn bar | `game/runStats`, `ui/scoreHud` | Reads `WastedSummary`, `bill()`, `cred()` |
| `scannerHud.ts` | 82 | Police scanner dispatch ticker | `core/events`, `scanner.css` | Scanner dispatch events |
| `radioToast.ts` | 111 | `"Now playing"` station/track card | `audio/{gameAudio,music/*}`, `core/events` | Radio / enterVehicle events |
| `stampHud.ts` | 50 | Named mayhem stamp slam-in banner | `core/events`, `systems/stamps` | `stamp` events |
| `fxOverlay.ts` | 41 | Web-Animations screen-edge flashes | `fx.css` | Combo milestones |
| `threats.ts` | 83 | Off-screen red edge chevrons for hostile peds | `three`, `game/population`, `ui/safeArea` | Camera + hostile `CrowdPed` positions |
| `radar.ts` + `cityMap.ts` + `islandMap.ts` + `radarLegend.ts` + `radarRoute.ts` + `graphRoute.ts` | 762 | Rotating/north-up 2D canvas minimap, offscreen base map, blips, `RoadGraph` shortest-path waypoint line | `game/population`, `world/{pickups,city,districts,lowKey,roadGraph}` | Reads `RadarSource` |
| 9 HUD CSS files | 2,276 | `hud`, `feel`, `wanted`, `scanner`, `stamp`, `fx`, `radar`, etc. | — | CSS |

### 1.4 Story, Progression, Dialogue & World UI (11 `.ts` + 6 `.css`)
| File | LOC | Screen / Piece | Dependencies | Game State Read / Written |
|---|---:|---|---|---|
| `progressHud.ts` | 249 | Rolling `\$` cash counter + `+\$` chip, top-centre activity card (label, timer, `+5s` bonus, goal), centre slam-in `Banner` (`3-2-1-GO`, `MISSION PASSED/FAILED`, held across WASTED/BUSTED), marker prompt pill | `audio/gameAudio`, `ui/{domWrite,scoreHud}` | Reads `Progress.cash`, mode HUD calls |
| `progressScreens.ts` | 438 | `ResultsCard` (Chaos Run breakdown + medal), `DialogueCard` (phone calls & debriefs with speaker badges: Vex/Tuna/Pike/Clamp/Doreen/Lionel/Lull/Manny/Todd), `ShopSheet` (`SAFEHOUSE` upgrades/ammo/armour), `StatsSheet` (`PROGRESS` completion ring) | `audio/gameAudio`, `core/input`, `systems/missions`, `game/progressSave`, `ui/{haptics,icons,menu,scoreHud}` | Reads/writes via `ShopHooks`, `ResultsActions`, `StatsModel`, `DialogueCard` |
| `perkCard.ts` | 87 | `LEVEL UP` 3-choice perk picker (opens 1.7 s into WASTED/BUSTED) | `audio/gameAudio`, `game/cred`, `ui/menu` | Reads `PerkChoice[]`; calls `onPick(perkId)` |
| `areaCard.ts` | 50 | District entry card under radar (`NEON MILE` + gang turf tone) | `progress.css` | District name & `AreaTone` |
| `talkPanel.ts` | 132 | NPC conversation panel (name, job, line, `TALK_CHOICES`) | `game/{talk,islanders,islandTalk}`, `core/input` | Reads `TalkTurn`; dispatches `TalkChoice` |
| `speechOverlay.ts` | 143 | World-projected floating speech bubbles over NPCs | `three`, `game/{barks,islanders,population}` | Camera + `Barks` active bubbles |
| `momentCard.ts` | 272 | WASTED/BUSTED best-moment snapshot card + JPEG share | `core/events`, `systems/{bestMoment,stamps}` | Canvas capture + `BestMoment` |
| `crossingMist.ts` / `welcomeSign.ts` | 183 | Bridge-crossing fog transition & roadside welcome board | CSS | Bridge distance / map style |
| `fullMap.ts` + `fullMapModel.ts` | 555 | Pause → `MAP` pannable/zoomable full world map + pure view model | `audio/gameAudio`, `core/input`, `game/mapView`, `world/*` | Player pos, blips, areas, pan/zoom |
| 6 Narrative CSS files | 2,024 | `progress`, `talk`, `speech`, `moment`, `crossingMist`, `welcomeSign`, `fullMap` | — | CSS |

### 1.5 Touch Controls, Attract, Observe, Editor & Dev Tools (25 `.ts` + 6 `.css`)
- **Touch Controls (3 `.ts`, 761 LOC + `touch.css` 557 LOC):** `touchControls.ts` (545), `carButtons.ts` (142), `pedalZones.ts` (74) — already closely matched by `examples/curbside-city/controls/` & `src/input/`.
- **Attract & Observe (4 `.ts`, 1,675 LOC + `observe.css` 212 LOC):** `attract.ts` (141), `attractShow.ts` (386), `titleCamera.ts` (85), `observeMode.ts` (1,063).
- **Custom Maps & Editor (3 `.ts`, 2,999 LOC + 3 CSS 834 LOC):** `myMaps.ts` (631), `myMapsModel.ts` (162), `graphEditor.ts` (2,206) — out of scope for core story port (optional later phase).
- **Dev/Test Tools & Probes (15 `.ts`, 2,980 LOC):** `testMenu.ts`, `teleportMap.ts`, `diagnostics.ts`, `bugReport.ts`, `lookPanel.ts`, `labelsOverlay.ts`, and 6 diagnostic probes — largely superseded by Fresnel's `DebugDiagnostics`, `PerfProbe`, and `GameBenchmark`.

---

## 2. Original Curbside Story Flow & State Machine

Key source files: `src/main.ts` (2,848 LOC), `src/game/player.ts` (315), `src/game/opening.ts` (194), `src/game/modes/openingMode.ts` (261), `src/game/progressDirector.ts` (741), `src/game/progressSave.ts` (365), `src/game/sharedSave.ts` (94), `src/game/cred.ts` (214), `src/game/credKeeper.ts` (156), `src/game/heat.ts` (616), `src/systems/arrest.ts` (102), `src/game/modes/missionMode.ts` (1,126), `src/systems/missions.ts` (702), plus 35 ambient street scenes in `src/game/scenes/` (~12.5k LOC; no top-level `src/scenes/`).

```
Boot ──► loadSave(curbside.save + curbside.shared)
         │
         ├──► Title Screen (live AttractCamera over city traffic)
         │     ├── Fresh save (!save.opening): PLAY, SETTINGS (CHARACTER / HOW TO PLAY / OBSERVE hidden)
         │     ├── Post-opening (save.opening): unlocks CHARACTER (MALE/FEMALE), HOW TO PLAY, OBSERVE
         │     └── Post-s2-noise (sideModesOpen): unlocks CHAOS RUN + races/frenzies/exports/taxi
         │
         ├──► PLAY ──► startGame() ──► respawnPlayer()
         │     ├── If openingDue(save): Cold Open (OpeningMode)
         │     │     1. Pick nearest non-south bus shelter (ROOM_AHEAD >= 23m), teleport player to stand
         │     │     2. Clear road traffic, spawn pulling-in bus + staged getaway chase (2s wait, 6s crash)
         │     │     3. Fallback at CHASE_GIVE_UP (10s): spawn 50%-damaged sedan at crash kerb
         │     │     4. Auto-launch s1-wrongstop (direct: true, no phone ring)
         │     │     5. Player enters getaway car → 2★ heat, save.opening = true, flush save
         │     └── If save.opening === true (loading save after cold open):
         │           Skip cold open; spawn on foot at SPAWN_POINT (9.5, 9.5) beside Safe House (26, 9.5)
         │
         ├──► Free Roam & Story Jobs (25 jobs in city.json: 12 Main 'Keep It Loud' + 13 Night Shift)
         │     • Payphone rings ('M' day / '☾' night at phone-docks; bell within 55m)
         │     • Answer (2.4m foot / 6.5m car) → DialogueCard (modal pauses sim via simScale=0)
         │     • MissionRun steps → Pass pays cash, appends job.id to save.missions, flushes save
         │     • Settings → STORY → REPLAY OPENING resets save.opening = false and restarts cold open
         │
         ├──► BUSTED (BustMeter reaches 1.0: 1.0s on foot / 0.5s stunned / 2.0s boxed in car < 1 m/s)
         │     1. player.exit() pulls player out of vehicle onto ground beside driver's door
         │     2. custody = 3.5s, stunned = 3.5s, clear arsenal, clear wanted, emit 'busted'
         │     3. WastedScreen (blue BUSTED) + CASH FINE (cap $1,500 × HUSTLER perk) + life CRED
         │     4. If leveled up → PerkCard opens at 1.7s (pausing sim until picked)
         │     5. After 3.5s → releasePlayer(): respawn ON FOOT at Police Station steps (-103.96, 118.5);
         │        score (minus fine) and world state are kept
         │
         └──► WASTED (player.hurt() drops HP to 0)
               1. player.exit(), dead = 3.0s, stunned = 3.0s, clear arsenal, emit 'playerDied'
               2. WastedScreen (red WASTED) + HOSPITAL bill (cap $200 × HUSTLER perk) + life CRED
               3. If leveled up → PerkCard opens at 1.7s (pausing sim until picked)
               4. After 3.0s → respawnPlayer(): reset score/heat/hostiles/destruction, respawn ON FOOT
                  at Hospital steps (174.67, -54.5) or 1:1 SPAWN_POINT (9.5, 9.5) [see note below]
```

> **1:1 WASTED Respawn Nuance:** In Original Curbside, WASTED displays a `HOSPITAL` bill, while `respawnPlayer()` puts the player on foot at `SPAWN_POINT` `(9.5, 9.5)` (16.5 m from the safehouse), whereas `places.hospital` `(174.67, -54.5)` is used for ambulance drop-offs. Fresnel's current `respawnRun('WASTED')` spawns *inside a car* at `places.hospital`. During Phase 3, switch WASTED to **on-foot respawn at `places.hospital` steps** (matching the player's mental model and Task 7 spec) while keeping the exact 3.0 s timer, `$200` hospital bill curve, and world reset!

---

## 3. What Already Exists in Fresnel's Port (`examples/curbside-city/`)

| Fresnel File | LOC | Current Capabilities | Mapping & Gaps vs. Original |
|---|---:|---|---|
| `index.html` | 363 | Dev topbar pills, collapsible `#hud`, linear `#speedo` + 4 bars, `#weapon-hud`, `#district-banner`, `#bust-wrap`, `#scanner-bar`, `#activity-card`, `#combo-chip`, `#dialogue-bar`, `#end-screen`, `#parity-modal`, `#cs-loader` | Missing `TitleScreen`, `FrontDoor` stack, `MenuNav`, arc speedometer, WASTED/BUSTED stats/bills/countdown, `RadioToast`/`StampHud`/`MomentCard`/`ThreatIndicators`/`SpeechOverlay` |
| `parityUi.ts` | 528 | Single 8-tab modal (`modes`, `maps`, `shop`, `exports`, `garage`, `progress`, `settings`, `talk`) | Mouse/touch-only (no `MenuNav`); launches jobs from list instead of payphone rings + `DialogueCard`; settings missing volume/scanner/view/character/versionHistory/`REPLAY OPENING` |
| `economy.ts` | 264 | 1:1 `ALL_PERKS` (8×4), `credForLife`, `levelFor`, `ScoreKeeper`, `SHOP_ITEMS` (13), `EXPORT_BASE`, `STAMPS` (12), `computeCompletionPct` | Missing `ChainBank` curve, `hospitalBill`/`bustFine` helpers, `curbside.save` + `curbside.shared` schema (`opening` flag, `LifetimeStats`) |
| `missions.ts` | 383 | Data-driven `MissionEngine` (12 step kinds), `MapJobDef`, `MapFrenzyDef` | Missing `OpeningMode`, payphone ringing/proximity answer, `DialogueCard` modal pause, `ResultsCard`, repeat-job rotation, `sideModesOpen` gating |
| `controls/*` | 1,533 | Ported Curbside touch pad, inline SVG `icons.ts` (exact 231 LOC), `touch.css` | Already near-1:1; wire into `MenuNav`/`onTap` |
| `loader.ts` | 67 | Boot progress bar (`#cs-loader`) | Keep as pre-title boot loader |
| `handlingSettings.ts` | *(planned)* | Handling slider model (currently in progress elsewhere / not yet on `main`) | **Must move into the ported Options / `SettingsPanel` screen as a dedicated `Settings → Handling` slider group** (not a standalone overlay) |
| `src/ui/*` (engine) | 2,036 | `MinimapRadar`, `WorldMapOverlay`, `TouchControls`, `DebugDiagnostics`, `EngineProfiler`, `BenchmarkRunner`, `FirstPersonViewModelRig` | Reusable engine widgets ready to compose with the new UI kit |

---

## 4. Engine-Generic UI Kit vs. Curbside-Only Split

### 4.1 Engine-Generic UI Kit (`src/ui/`, exported from `src/index.ts`)
- **`MenuNav` & `Panel` (`src/ui/menuNav.ts`)**: spatial keyboard/gamepad focus navigation, slider/choice `adjust(-1 | 1)`, `overlay()`, `menuButton()`.
- **`MenuStack` (`src/ui/menuStack.ts`)**: generic push/pop menu router, pause/resume coordinator, rotate overlay + 3-2-1 countdown (`RotateOverlay`, `Countdown`).
- **`TapTracker` & `onTap` (`src/ui/tap.ts`)**: multi-touch-safe tap recognizer that works while another finger holds a virtual stick.
- **`domWrite` (`src/ui/domWrite.ts`)**: change-only DOM text/style/hidden setters (0 wasted reflows).
- **`SettingsStore<T>` & `SettingsSheet` (`src/ui/settingsSheet.ts`)**: sanitized `localStorage` settings store + declarative 2-column options sheet builder supporting sliders (with drag-slop & audio preview), toggles, segmented choices, confirm-armed action links, and custom game sections (such as Curbside's **`Handling`** slider group).
- **`ModalController` & `Banner` (`src/ui/modal.ts`)**: sim-scale pause + audio ducking + held banners.
- **Mobile Helpers (`src/ui/mobile.ts`)**: `ScreenAwake` (Wake Lock), `installPrompt`.

### 4.2 Curbside-Only (`examples/curbside-city/ui/` & `examples/curbside-city/story/`)
- **Screens:** `TitleScreen`, `CharacterPicker` (Curbside male/female GLB previews), `PauseOverlay`, `HowToPlay` (Curbside controls & radar legend), `WelcomeSign`, `CrossingMist`.
- **HUD:** `CurbsideHud` (arc speedometer + inner car-HP arc + `GET OUT!`), `WantedHud`, `ScoreHud`, `ProgressHud`, `ScannerHud`, `RadioToast`, `StampHud`, `AreaCard`, `ThreatIndicators`, `SpeechOverlay`.
- **Story & Progression:** `OpeningMode` + `opening.ts`, `ProgressDirector`, `CurbsideSave` (`curbside.save` + `curbside.shared`), `MissionMode` + `DialogueCard`, `ShopSheet`, `StatsSheet`, `ResultsCard`, `WastedScreen`, `PerkCard`, `TalkPanel`, `TownNews`, `MomentCard`, `AttractShow` + `TitleCamera`, `ObserveMode`, plus the `HANDLING` section descriptor fed from `examples/curbside-city/handlingSettings.ts` into `SettingsSheet`.

---

## 5. Phased Port Order & 1:1 Headless Esbuild Test Fixtures

Each phase lands on its own branch, passes `npm run verify` + `npm run test:smoke` (`< 165 draws`, `< 310k tris` on phone) + `npm run bench:ci`, and pins pure logic against the original Curbside code (bundled headlessly with `esbuild` and compared 1:1 in Vitest fixtures, matching earlier Curbside parity phases):

| Phase | Scope & Deliverables | Est. LOC | 1:1 Headless Esbuild Test Fixtures (`tests/`) |
|---|---|---:|---|
| **Phase 1: Engine UI Kit & Options (`Settings → Handling`)** | Port `TapTracker`/`onTap`, `domWrite`, `MenuNav`, `MenuStack`, `RotateOverlay`/`Countdown`, `SettingsStore<T>`, and `SettingsSheet` into `src/ui/`. Wire Curbside's `SettingsPanel` including a **`Settings → Handling`** slider group sourced from `examples/curbside-city/handlingSettings.ts`. | ~700 | `tests/tapTracker.test.ts` (slop, scroll-cancel, multi-finger); `tests/menuNav.test.ts` (spatial focus, wrap, slider adjust); `tests/settingsStore.test.ts` (sanitize, handling slider bounds & reset, non-persisted `godMode`). |
| **Phase 2: Title, Attract Mode, Character Picker & Pause** | Port `TitleScreen`, `AttractShow` + `TitleCamera`, `CharacterPicker`, `PauseOverlay` (2-tap `RESTART`/`QUIT`), `HowToPlay`, and `FrontDoor`. Boot into Title over live attract traffic (`?play` / `?smoke` / `?bench` bypasses directly into play). | ~850 | `tests/attractShow1to1.test.ts` (`SHOW_TIMING` phases & fade cues vs original); `tests/frontDoorFlow1to1.test.ts` (`titleOffer()` fresh vs post-opening vs post-`s2-noise` gating, 2-tap confirm timeout, rotate/countdown). |
| **Phase 3: WASTED / BUSTED, CRED Level-Up & Save Parity** | Port `Player` death/arrest timers (`3.0s` / `3.5s`, forced `exit()`), `WastedScreen` (red WASTED / blue BUSTED, bills, stats, CRED bar), `CredKeeper` (`1.7s` `PerkCard` only on level-up), on-foot Hospital / Police Station respawns, and `curbside.save` + `curbside.shared` migration (preserving `fresnel-curbside-v5`). | ~650 | `tests/wastedBusted1to1.test.ts` (`BustMeter` on-foot vs boxed-in car, `SLIPPERY`, `HOSPITAL_BILL` / `BUST_FINE_CAP`, `PerkCard` level-up-only trigger, police station / hospital respawn state); `tests/progressSave1to1.test.ts` (schema migration, corrupt backup, `opening` flag). |
| **Phase 4: Cold Open & Story Payphone Flow** | Port `opening.ts` + `OpeningMode` (bus shelter pick, bus pull-in, staged chase + 10 s fallback sedan, `s1-wrongstop` auto-start, `save.opening = true`, `REPLAY OPENING`), `MissionMode` payphone ringing & proximity answer, `DialogueCard` (sim freeze + speaker badges), `ProgressDirector` modal stack, `sideModesOpen` unlock after `s2-noise`, and repeat jobs. | ~900 | `tests/openingMode1to1.test.ts` (`pickOpeningStop`, geometry, chase `dumped` & 10 s fallback, `gotIn` → 2★ + `save.opening = true`, post-opening save skips cold open & spawns at safe house); `tests/missionFlow1to1.test.ts` (`main` vs `night` arcs, `DialogueCard` freeze, rewards, `s2-noise` unlock). |
| **Phase 5: Full Curbside HUD, Shop/Progress Sheets, Talk & Polish** | Replace dev `#topbar`/`#hud`/`#speedo` with 1:1 `CurbsideHud` (arc speedometer + car-HP arc + `GET OUT!`), `ProgressHud`, `WantedHud`, `ScoreHud`, `RadioToast`, `StampHud`, `AreaCard`, `ScannerHud`, `ShopSheet`, `StatsSheet`, `ResultsCard`, `TalkPanel` + `TownNews`, `ThreatIndicators`, and `SpeechOverlay`. Retire `parityUi.ts` (keep `TEST` corner chip gated by `settings.testTools`). | ~950 | `tests/progressHud1to1.test.ts` (cash roll, timer formatting, `holdBanners` across WASTED/BUSTED); `tests/townNewsAndShop1to1.test.ts` (`TownNews` shelf-life/dedup, `ShopSheet` states & `s5-ribbon` unlock, `StatsSheet` 100% completion weights). |
