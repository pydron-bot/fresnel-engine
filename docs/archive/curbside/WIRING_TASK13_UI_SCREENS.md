# Wiring Guide — Task 13: UI Kit Phase 2 (HUD & Game Screens)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

Standalone Phase 2 UI kit modules (`src/ui/mapProjection.ts`, `src/ui/hudScreens.ts`, exported from `src/index.ts`) and extended `examples/curbside-ui/` preview added on branch `ext/ui-screens`.

## 1. Engine Exports (`src/index.ts`, all `core`)
- **`src/ui/mapProjection.ts`**: `mapScaleLimits`, `mapOpenView`, `mapClampView`, `mapZoomView`, `mapPanView`, `mapZoomStep`, `mapToScreen`, `mapToWorld`, `projectRadarBlip`, `RADAR_LEGEND`.
- **`src/ui/hudScreens.ts`**: `WantedHudModel`, `WantedHudWidget`, `ScoreHudWidget`, `RadioToastWidget`, `AreaCardWidget`, `CharacterPickerScreen`, `HowToPlaySheet`, `EndRunOverlay`, `JobCompleteCard`, `PerkPickerOverlay`, `StampBanner`, `FullMapOverlay`, `MomentCardWidget`.

## 2. Wiring into `examples/curbside-city/main.ts`
- **Wanted HUD**: Feed `wantedDirector.heat`, `searching`, and `curbsideBustMeter.progress` into `wantedHud.update(dt, frame)`; forward heat transitions to `wantedHud.model.onEvent(...)`.
- **Score / Area / Radio / Stamps**: Call `scoreHud.update(...)` on score changes, `areaCard.show(district, turf)` on district boundary crossing, `radioToast.show(station, track)` on station switch / car entry, `stampBanner.show(name, bonus)` on mayhem stamp events.
- **WASTED / BUSTED + Perks + Moment Card**: On `lifeCycle.triggerWasted()` / `triggerBusted()`, call `endRun.show(summary)` + `momentCard.show(...)`. If `pendingLevels(save.cred) > 0`, open `perkPicker.open(...)` at 1.7 s (calling `pickPerk(save.cred, id)` and flushing `storeCurbsideSave`).
- **Pause → Full Map / How To Play / Character**: Push `fullMap`, `howTo`, and `charPicker` onto the shared `MenuStack` from Task 10.
- **Standalone Preview**: `/examples/curbside-ui/index.html` exercises every screen and HUD widget live without touching `examples/curbside-city/main.ts`.
