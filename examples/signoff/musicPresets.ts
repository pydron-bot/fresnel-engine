/**
 * Sign Off: Channel 0 broadcast fight cues (studio, storm & flood), synthesized live via the engine's
 * `ProceduralMusicEngine` / `MusicDirector` — zero MP3/WAV files!
 */
import type { MusicDef } from "../../src/index";

export const CHANNEL0_MUSIC_PRESETS: Record<"studio" | "storm" | "flood", MusicDef> = {
  studio: {
    id: "channel0-studio",
    name: "Channel 0 · Weather at Eleven (1987 Broadcast)",
    use: "day",
    order: "cycle",
    chords: [
      { notes: "C3 G3 B3 D4 E4", bass: "C2", bells: "E5 G5 B5 D6" },
      { notes: "A2 E3 G3 B3 C4", bass: "A1", bells: "E5 G5 A5 C6" },
      { notes: "F2 C3 E3 G3 A3", bass: "F2", bells: "C5 E5 G5 A5" },
      { notes: "G2 D3 F3 A3 B3", bass: "G2", bells: "D5 F5 G5 B5" },
    ],
    chordMin: 4, chordMax: 4, swell: 0.15, release: 0.8,
    pad: 0.45, padTone: "brass", brightness: 1.5, bass: 0.3,
    bells: 0.35, bellTone: "keys", bellGapMin: 0.8, bellGapMax: 1.6, phrases: 0.5,
    pulse: 0.0, pulseRate: 116, barSteps: 16,
    drums: 0.85,
    drumTracks: [
      { sound: "kick", steps: "x..o ..x. x... ..o.", level: 0.85 },
      { sound: "snare", steps: ".... x... .... x..o", level: 0.72 },
      { sound: "hat", steps: "x.o. x.o. x.o. x.ox", level: 0.55, pan: 0.25 },
      { sound: "rim", steps: "..o. ..x. ..o. ....", level: 0.45, pan: -0.3 },
    ],
    arp: 0.42, arpMode: "updown", arpRate: "16ths", arpOctaves: 1, arpShift: 1, arpTone: "pluck", arpGate: 0.45, arpBright: 1.4,
    bassline: "x.o. x.5. x.o. 5.x.", basslineLevel: 0.75, basslineTone: "synth",
    air: 0.15, echo: 0.28, echoSync: true, space: 0.35, room: 2.2, grit: 0.18, lofi: 0.22, level: 1.0,
  },
  storm: {
    id: "channel0-storm",
    name: "Channel 0 · Severe Storm Warning (132 BPM)",
    use: "tension",
    order: "cycle",
    chords: [
      { notes: "A2 E3 A3 C4 E4", bass: "A1", bells: "A5 C6 E6" },
      { notes: "F2 C3 F3 A3 C4", bass: "F1", bells: "F5 A5 C6" },
      { notes: "G2 D3 G3 B3 D4", bass: "G1", bells: "G5 B5 D6" },
      { notes: "E2 B2 E3 G#3 B3", bass: "E1", bells: "E5 G#5 B5" },
    ],
    chordMin: 3.5, chordMax: 3.5, swell: 0.12, release: 0.7,
    pad: 0.55, padTone: "strings", brightness: 1.75, bass: 0.35,
    bells: 0.4, bellTone: "metal", bellGapMin: 0.6, bellGapMax: 1.4,
    pulse: 0.45, pulseRate: 132, barSteps: 16,
    drums: 1.05,
    drumTracks: [
      { sound: "kick", steps: "x.x. ..x. x.x. ..o.", level: 0.95 },
      { sound: "snare", steps: ".... x... .... x...", level: 0.85 },
      { sound: "taiko", steps: "x... .... ..x. ....", level: 0.65 },
      { sound: "hat", steps: "xoxx xoxx xoxx xoxx", level: 0.55, pan: 0.3 },
      { sound: "clank", steps: ".... ..o. .... ..x.", level: 0.4, pan: -0.4 },
    ],
    arp: 0.58, arpMode: "up", arpRate: "16ths", arpOctaves: 2, arpShift: 1, arpTone: "saw", arpGate: 0.4, arpBright: 1.8,
    bassline: "x.x. o.x. x.5. x.o.", basslineLevel: 0.85, basslineTone: "synth",
    air: 0.35, echo: 0.32, echoSync: true, space: 0.45, room: 3.5, grit: 0.34, lofi: 0.28, level: 1.0,
  },
  flood: {
    id: "channel0-flood",
    name: "Channel 0 · 3:33 AM Off-Air Flood (84 BPM)",
    use: "night",
    order: "cycle",
    chords: [
      { notes: "D3 A3 C4 E4 F4", bass: "D2", bells: "D5 F5 A5 C6" },
      { notes: "Bb2 F3 A3 C4 D4", bass: "Bb1", bells: "D5 F5 A5" },
      { notes: "G2 D3 F3 A3 Bb3", bass: "G1", bells: "D5 G5 Bb5" },
      { notes: "A2 E3 G3 C#4 E4", bass: "A1", bells: "E5 G5 C#6" },
    ],
    chordMin: 6, chordMax: 6, swell: 0.4, release: 2.2,
    pad: 0.65, padTone: "hollow", detune: 18, warble: 0.35, brightness: 0.95, bass: 0.6,
    bells: 0.5, bellTone: "glass", bellGapMin: 1.2, bellGapMax: 2.6, phrases: 0.45,
    pulse: 0.55, pulseRate: 84, barSteps: 16,
    drums: 0.78,
    drumTracks: [
      { sound: "thud", steps: "x... .... ..x. ....", level: 0.9 },
      { sound: "rim", steps: ".... x... .... o.x.", level: 0.55, pan: -0.25 },
      { sound: "shaker", steps: "o.o. o.o. o.o. o.o.", level: 0.4, pan: 0.25 },
    ],
    arp: 0.32, arpMode: "down", arpRate: "8ths", arpOctaves: 1, arpShift: 1, arpTone: "piano", arpGate: 0.7, arpBright: 0.9,
    air: 0.55, echo: 0.55, echoSync: true, space: 0.75, room: 6.0, grit: 0.28, lofi: 0.52, level: 1.0,
  },
};
