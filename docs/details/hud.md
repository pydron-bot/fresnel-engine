# Put a score on the screen · integration notes

[Current guide](../guides/hud.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 13.8 UI Kit and HUD Screens (`core` + `kit:urban`)

`src/ui/` provides an engine-generic, DOM-light UI kit (`core`):
- Navigation & overlays: `MenuStack`, `MenuNav`, `ConfirmArm`, `RotateOverlay`, `CountdownOverlay`, `TitleScreenShell`,
  `PauseOverlayShell`, `SettingsSheet`, `ToastBanner`, `SpeechBubbleOverlay`.
- Game HUD & flow screens (`src/ui/hudScreens.ts`): `WantedHudModel` / `WantedHudWidget`, `ScoreHudWidget`,
  `RadioToastWidget`, `AreaCardWidget`, `MomentCardWidget`, `CharacterPickerScreen`, `HowToPlaySheet`,
  `EndRunOverlay` (WASTED / BUSTED), `JobCompleteCard`, `PerkPickerOverlay`, `StampBanner`, `FullMapOverlay`.
- Urban map widgets (`kit:urban`): `radar.ts`, `worldMap.ts`, `mapProjection.ts`. Compiled snippet:
  [`tests/docs/uiAndStory.ts`](../../tests/docs/uiAndStory.ts).
