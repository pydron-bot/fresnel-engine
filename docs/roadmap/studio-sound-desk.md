# Studio sound desk

Open **Project files → Sound desk** to create a mix. To open an existing mix, choose **Mixes → Edit** beside its name. Rename it from the project file menu.

## Mix a song and an engine

1. Save a song in the Music editor in this project. Alternatively, use **Add a file** in Project files to import a Music editor JSON song.
2. Open **Sound desk**. Pick the song from **Project sound**. The Music engine starts playing it live.
3. Drop a short engine recording onto the desk, or tap **+ Audio**. Choose the recording's tab. Playback starts again with both sounds at the beginning. Multiple files can be added together.
4. Pull down **Volume** to make room for the music. Try **Pan**, **Solo** and **Mute**. Switch the meter between the selected channel and the master. The bar shows level. The numbers show true peak and momentary loudness. The blue bars show the live spectrum.
5. Drag a numbered point left or right for pitch, up or down for gain. **Fine tune** gives the numbers. Cuts and notches only move horizontally. Use **+** for up to eight bands. **Undo** reverses a whole drag. **Redo** puts it back.
6. Choose **Radio** from **Preset** to replace the selected channel's rack with the engine's radio chain. Try **+ Effect → Echo**. The arrows change the order. Turning a processor off bypasses it. **Before** bypasses all racks for listening. **After** brings the processing back. Faders, mute and solo stay in place.
7. Tap **Save**. The mix and the recordings it uses are committed together. The mix references each project song and recording so it picks up later edits on reopen. Project ZIP includes them. If another tab edited the mix, reopen before trying again.

## Export

- **Mix WAV** includes the whole mix as set by the faders, mute and solo.
- **Channel WAV** isolates the selected channel regardless of mute and solo. Select each tab in turn to download individual stems. All channels start at zero. A shorter source produces a shorter file.
- Both use the enabled effects, pan, volume and the engine's master limiter. Summing the separate WAVs may differ from the mastered mix. **Before** is for monitoring only.
- Files are stereo, 44.1 kHz, 16-bit PCM. The render includes a release allowance and up to 20 seconds for echo and reverb tails. Songs render in short scheduling windows on browsers that support offline suspension. The first export may take a while. Watch the channel number and percentage as each song renders. The song buffer is reused until the desk closes.

## Limits

Each mix supports 32 channels and up to 12 rack slots per channel including its equalizer. The phone quality setting processes at most two reverbs. Some dynamics, pitch and bit crushing need AudioWorklet. Use a secure origin or localhost. Recording formats depend on the browser decoder. Studio stores imported audio as stereo WAV, with up to five minutes and 64 MiB per import. Written songs play once. A procedural song with no written duration uses a 16-second excerpt. Long mixes use more memory.

This editor mixes from the start of each sound. It has no clip timeline, custom impulse uploader or snapshot automation editor. Saving a mix does not change a game's soundtrack automatically.

## Reproduce

Run these from the repository root with the locked dependencies and Chromium installed.

```sh
npm test -- tests/studioDesk.test.ts tests/soundDesk.test.ts
node scripts/studio-desk-smoke.mjs /tmp/studio-mix
npm run build:site
node scripts/studio-desk-smoke.mjs /tmp/studio-mix-preview --preview
```

The test opens a new project, imports Astral Drift from the Music editor, renders the song, adds a 950 Hz recording, drags the EQ, undoes and redoes the gesture, moves the compressor, saves and reopens the mix. It checks the WAV headers and samples, compares the solo and stem energy, and checks that the EQ and megaphone processing change the output.

| Phone | Effects |
|---|---|
| ![EQ and meter](studio-desk/390-desk.jpg) | ![Megaphone rack](studio-desk/390-order.jpg) |

![Desktop sound desk](studio-desk/1250-desk.jpg)
