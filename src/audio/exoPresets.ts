/**
 * Authentic Exo Genesis Procedural Music Presets + Channel 0 Broadcast Fight Cues (`src/audio/exoPresets.ts`).
 * 100% synthesized live via `ProceduralMusicEngine` — zero MP3/WAV files!
 */
import type { MusicDef } from "./musicTypes";

export const EXO_MUSIC_PRESETS: Record<string, MusicDef> = {
  "title-landfall": {
  "name": "Title · Landfall",
  "use": "title",
  "seed": 7,
  "score": [
    {
      "name": "intro",
      "layers": "arp",
      "bars": [
        {
          "chord": "G3 B3 E4",
          "bass": "C2"
        },
        {},
        {
          "chord": "E3 B3 C4",
          "bass": "A1"
        },
        {}
      ]
    },
    {
      "name": "A",
      "layers": "pad arp bass bells",
      "bars": [
        {
          "chord": "G3 B3 E4",
          "bass": "C2",
          "bells": "E5 . . . . . . ."
        },
        {
          "bells": ". . . . B4 . . ."
        },
        {
          "chord": "E3 G3 C4",
          "bass": "A1",
          "bells": "C5 . . . . . . ."
        },
        {
          "bells": ". . . . G4 . . ."
        }
      ]
    },
    {
      "name": "B",
      "layers": "pad arp bass choir melody bells",
      "bars": [
        {
          "chord": "G3 B3 E4",
          "bass": "C2",
          "melody": "E5 - - - - - D5 -",
          "bells": "B5 . . . . . . ."
        },
        {
          "melody": "C5 - - - B4 - - -",
          "bells": ". . . . G5 . . ."
        },
        {
          "chord": "E3 B3 C4",
          "bass": "A1",
          "melody": "G5 - - - E5 - - -",
          "bells": "C6 . . . . . . ."
        },
        {
          "melody": "D5 - - - E5 - - -",
          "bells": ". . . . A5 . . ."
        },
        {
          "chord": "G3 B3 E4",
          "bass": "C2",
          "melody": "E5 - - - - - G4 -",
          "bells": "E6 . . . . . . ."
        },
        {
          "melody": "A4 - - - B4 - C5 -",
          "bells": ". . . . B5 . . ."
        },
        {
          "chord": "E3 G3 C4",
          "bass": "A1",
          "melody": "E5 - - - G5 - - -",
          "bells": "C6 . . . . . . ."
        },
        {
          "melody": "B4 - - - - - - -",
          "bells": ". . . . G5 . . ."
        }
      ]
    },
    {
      "name": "C",
      "layers": "pad arp bass choir melody pulse drums crash",
      "bars": [
        {
          "chord": "G3 B3 E4",
          "bass": "C2",
          "melody": "E5 - - - - - D5 -"
        },
        {
          "melody": "C5 - - - B4 - - -"
        },
        {
          "chord": "E3 B3 C4",
          "bass": "A1",
          "melody": "G5 - - - E5 - - -"
        },
        {
          "melody": "D5 - - - E5 - - -"
        },
        {
          "chord": "G3 B3 E4",
          "bass": "C2",
          "melody": "E5 - - - - - G4 -"
        },
        {
          "melody": "A4 - - - B4 - C5 -"
        },
        {
          "chord": "E3 G3 C4",
          "bass": "A1",
          "melody": "E5 - - - G5 - - -"
        },
        {
          "melody": "B4 - - - - - - -"
        }
      ]
    },
    {
      "name": "outro",
      "layers": "pad arp bass bells",
      "bars": [
        {
          "chord": "G3 B3 E4",
          "bass": "C2",
          "bells": "E5 . . . . . . ."
        },
        {},
        {
          "chord": "E3 G3 C4",
          "bass": "A1",
          "bells": "C5 . . . . . . ."
        },
        {}
      ]
    }
  ],
  "form": "intro A B C outro",
  "scoreThen": "drift",
  "pulseRate": 70,
  "barSteps": 16,
  "bellStep": "8ths",
  "leadStep": "8ths",
  "swell": 3.5,
  "release": 5,
  "pad": 0.72,
  "padTone": "warm",
  "detune": 5,
  "vibrato": 0.15,
  "brightness": 0.68,
  "choir": 0.35,
  "choirVowel": "oo",
  "bass": 0.95,
  "bells": 0.42,
  "bellTone": "piano",
  "pulse": 0.22,
  "arp": 0.72,
  "arpMode": "updown",
  "arpRate": "8ths",
  "arpOctaves": 1,
  "arpShift": 0,
  "arpTone": "piano",
  "arpGate": 0.65,
  "arpBright": 0.85,
  "lead": 0.82,
  "leadTone": "piano",
  "leadVibrato": 0,
  "drums": 0.72,
  "drumsIn": 0,
  "swing": 0,
  "drumTracks": [
    {
      "sound": "thud",
      "steps": "x... .... .... ....",
      "level": 0.9,
      "pan": 0
    },
    {
      "sound": "kick",
      "steps": "x... .... x... ..o.",
      "level": 0.7,
      "pan": 0
    },
    {
      "sound": "shaker",
      "steps": "o.o. o.o. o.o. o.o.",
      "level": 0.16,
      "pan": 0.2
    }
  ],
  "crash": 0.65,
  "air": 0.35,
  "echo": 0.25,
  "echoSync": true,
  "space": 0.6,
  "room": 6,
  "level": 1.46,
  "id": "title-landfall"
} as MusicDef,
  "day-astral-drift": {
  "name": "Score · Astral Drift",
  "use": "day",
  "seed": 108,
  "score": [
    {
      "name": "intro",
      "layers": "pad bass bells",
      "bars": [
        {
          "chord": "D3 A3 E4 F#4",
          "bass": "D2",
          "bells": "F#5 . . . A5 . . ."
        },
        {
          "bells": ". . E5 . . . D5 ."
        },
        {
          "chord": "B2 F#3 C#4 D4",
          "bass": "B1",
          "bells": "D5 . . . F#5 . . ."
        },
        {
          "chord": "G2 D3 A3 B3",
          "bass": "G1",
          "bells": "B4 . . . D5 . A4 ."
        }
      ]
    },
    {
      "name": "A",
      "layers": "pad bass bells arp",
      "bars": [
        {
          "chord": "D3 A3 E4 F#4",
          "bass": "D2",
          "bells": "A5 . . F#5 . . E5 ."
        },
        {
          "chord": "A2 E3 B3 C#4",
          "bass": "A1",
          "bells": "E5 . . . C#5 . . ."
        },
        {
          "chord": "B2 F#3 C#4 D4",
          "bass": "B1",
          "bells": "F#5 . . D5 . . C#5 ."
        },
        {
          "chord": "G2 D3 A3 B3",
          "bass": "G1",
          "bells": "B4 . . . D5 . . ."
        },
        {
          "chord": "D3 A3 E4 F#4",
          "bass": "D2",
          "bells": "D6 . . A5 . . F#5 ."
        },
        {
          "chord": "F#2 C#3 A3 B3",
          "bass": "F#1",
          "bells": "E5 . . . C#5 . . ."
        },
        {
          "chord": "G2 D3 A3 B3",
          "bass": "G1",
          "bells": "D5 . . B4 . . A4 ."
        },
        {
          "chord": "A2 E3 B3 D4",
          "bass": "A1",
          "bells": "E5 . . . . . . ."
        }
      ]
    },
    {
      "name": "B",
      "layers": "pad bass bells arp melody",
      "bars": [
        {
          "chord": "D3 A3 E4 F#4",
          "bass": "D2",
          "bells": "A5 . . . . . F#5 .",
          "melody": "F#4 - - A4 B4 - A4 -"
        },
        {
          "chord": "A2 E3 B3 C#4",
          "bass": "A1",
          "bells": "E5 . . . . . . .",
          "melody": "E4 - - - - - . ."
        },
        {
          "chord": "B2 F#3 C#4 D4",
          "bass": "B1",
          "bells": "F#5 . . . . . D5 .",
          "melody": "D4 - - F#4 A4 - F#4 -"
        },
        {
          "chord": "G2 D3 A3 B3",
          "bass": "G1",
          "bells": "B4 . . . . . . .",
          "melody": "G4 - - - - - . ."
        },
        {
          "chord": "D3 A3 E4 F#4",
          "bass": "D2",
          "bells": "D6 . . . . . A5 .",
          "melody": "A4 - - B4 D5 - A4 -"
        },
        {
          "chord": "F#2 C#3 A3 B3",
          "bass": "F#1",
          "bells": "C#5 . . . . . . .",
          "melody": "C#5 - - B4 A4 - F#4 -"
        },
        {
          "chord": "G2 D3 A3 B3",
          "bass": "G1",
          "bells": "D5 . . . . . B4 .",
          "melody": "B4 - - A4 G4 - F#4 -"
        },
        {
          "chord": "A2 E3 B3 D4",
          "bass": "A1",
          "bells": "E5 . . . A5 . . .",
          "melody": "E4 - - - - - - -"
        }
      ]
    },
    {
      "name": "C",
      "layers": "pad choir bass bells arp melody crash",
      "bars": [
        {
          "chord": "G2 D3 A3 B3",
          "bass": "G1",
          "bells": "B5 . . . A5 . . .",
          "melody": "D5 - - E5 F#5 - D5 -"
        },
        {
          "chord": "A2 E3 B3 C#4",
          "bass": "A1",
          "bells": "E5 . . . . . C#5 .",
          "melody": "E5 - - - - - C#5 -"
        },
        {
          "chord": "B2 F#3 C#4 D4",
          "bass": "B1",
          "bells": "F#5 . . . D5 . . .",
          "melody": "F#5 - - E5 D5 - B4 -"
        },
        {
          "chord": "F#2 C#3 A3 B3",
          "bass": "F#1",
          "bells": "A5 . . . . . . .",
          "melody": "A4 - - - - - . ."
        },
        {
          "chord": "G2 D3 A3 B3",
          "bass": "G1",
          "bells": "D6 . . . B5 . . .",
          "melody": "B4 - - D5 E5 - F#5 -"
        },
        {
          "chord": "D3 A3 E4 F#4",
          "bass": "D2",
          "bells": "A5 . . . F#5 . . .",
          "melody": "A5 - - F#5 E5 - D5 -"
        },
        {
          "chord": "E2 B2 F#3 G3",
          "bass": "E1",
          "bells": "G5 . . . B5 . . .",
          "melody": "E5 - - D5 B4 - G4 -"
        },
        {
          "chord": "A2 E3 B3 C#4",
          "bass": "A1",
          "bells": "E5 . . . . . . .",
          "melody": "A4 - - - - - - -"
        }
      ]
    },
    {
      "name": "outro",
      "layers": "pad bass bells calls",
      "bars": [
        {
          "chord": "D3 A3 E4 F#4",
          "bass": "D2",
          "bells": "F#5 . . . A5 . . ."
        },
        {
          "bells": ". . . . D6 . . ."
        },
        {
          "chord": "G2 D3 A3 B3",
          "bass": "G1",
          "bells": "B5 . . . . . A5 ."
        },
        {
          "chord": "A2 E3 B3 D4",
          "bass": "A1",
          "bells": "E5 . . . . . . ."
        }
      ]
    }
  ],
  "form": "intro A B C A outro",
  "pulseRate": 64,
  "barSteps": 16,
  "bellStep": "8ths",
  "leadStep": "8ths",
  "pad": 0.72,
  "padTone": "glass",
  "swell": 2.8,
  "release": 4.5,
  "detune": 7,
  "vibrato": 0.15,
  "warble": 0.1,
  "brightness": 0.65,
  "choir": 0.4,
  "choirVowel": "oo",
  "bass": 0.75,
  "bells": 0.55,
  "bellTone": "harp",
  "pulse": 0,
  "arp": 0.35,
  "arpMode": "updown",
  "arpRate": "8ths",
  "arpOctaves": 2,
  "arpShift": 0,
  "arpTone": "glass",
  "arpGate": 0.6,
  "arpBright": 0.55,
  "lead": 0.5,
  "leadTone": "flute",
  "leadVibrato": 0.2,
  "leadGlide": 0.08,
  "crash": 0.25,
  "calls": 0.25,
  "callGapMin": 6,
  "callGapMax": 12,
  "air": 0.9,
  "echo": 0.5,
  "echoSync": true,
  "space": 0.85,
  "room": 8,
  "level": 0.95,
  "id": "day-astral-drift"
} as MusicDef,
  "day-bright-works": {
  "name": "Day · Bright Works",
  "use": "day",
  "order": "cycle",
  "homePull": 0,
  "chords": [
    {
      "notes": "D3 A3 D4 F#4",
      "bass": "D2",
      "bells": "F#5 A5 D6 E6"
    },
    {
      "notes": "G3 B3 D4 F#4",
      "bass": "G2",
      "bells": "D5 F#5 G5 B5"
    },
    {
      "notes": "B2 F#3 A3 D4",
      "bass": "B1",
      "bells": "D5 F#5 A5 B5"
    },
    {
      "notes": "A2 E3 A3 C#4",
      "bass": "A1",
      "bells": "E5 A5 C#6 E6"
    }
  ],
  "chordMin": 4.36,
  "chordMax": 4.36,
  "barSteps": 16,
  "swell": 1.8,
  "release": 2.5,
  "pad": 0.28,
  "padTone": "soft",
  "brightness": 0.75,
  "bass": 0,
  "bassline": "x..x ..o. x.5. ..o.",
  "basslineLevel": 0.68,
  "bells": 0.55,
  "bellTone": "kalimba",
  "bellGapMin": 2,
  "bellGapMax": 4.5,
  "phrases": 0.5,
  "pulse": 0,
  "pulseRate": 110,
  "drums": 0.78,
  "drumsIn": 0,
  "swing": 0.08,
  "drumTracks": [
    {
      "sound": "kick",
      "steps": "x... .... x..o ....",
      "level": 0.75,
      "pan": 0
    },
    {
      "sound": "hand",
      "steps": "..o. x..o ..x. o..x",
      "level": 0.6,
      "pan": -0.3
    },
    {
      "sound": "block",
      "steps": ".... x... ..o. ..x.",
      "level": 0.45,
      "pan": 0.35
    },
    {
      "sound": "rim",
      "steps": ".... o... .... x...",
      "level": 0.35,
      "pan": 0.2
    },
    {
      "sound": "shaker",
      "steps": "x.o. x.o. x.o. x.oo",
      "level": 0.32,
      "pan": -0.25
    }
  ],
  "arp": 0.8,
  "arpMode": "updown",
  "arpRate": "16ths",
  "arpOctaves": 1,
  "arpShift": 1,
  "arpTone": "marimba",
  "arpGate": 0.45,
  "arpBright": 0.9,
  "lead": 0.45,
  "leadTone": "flute",
  "leadStep": "8ths",
  "leadEvery": 1,
  "leadVibrato": 0.2,
  "leadGlide": 0.05,
  "melody": [
    {
      "notes": ". . F#5 - A5 D5 - . | E5 - F#5 - A5 - - ."
    },
    {
      "notes": ". . G5 - F#5 D5 - . | B4 - D5 - F#5 - - ."
    },
    {
      "notes": ". . D5 - F#5 A5 - . | B5 - A5 - F#5 - - ."
    },
    {
      "notes": ". . E5 - C#5 A4 - . | C#5 - E5 - A5 - - ."
    }
  ],
  "sections": [
    {
      "chords": 4,
      "layers": "arp drums"
    },
    {
      "chords": 4,
      "layers": "arp drums bassline bells"
    },
    {
      "chords": 4,
      "layers": "pad arp drums bassline bells melody"
    },
    {
      "chords": 4,
      "layers": "arp drums bassline"
    }
  ],
  "air": 0.15,
  "echo": 0.25,
  "echoSync": true,
  "space": 0.35,
  "room": 2.8,
  "grit": 0,
  "lofi": 0,
  "level": 1.77,
  "id": "day-bright-works"
} as MusicDef,
  "night-last-star": {
  "name": "Night · Last Star",
  "use": "night",
  "seed": 23,
  "score": [
    {
      "name": "intro",
      "layers": "pad bass",
      "bars": [
        {
          "chord": "E3 B3 F#4 G4",
          "bass": "E2"
        },
        {},
        {},
        {}
      ]
    },
    {
      "name": "A",
      "layers": "pad bass bells",
      "bars": [
        {
          "chord": "F2 C3 G3 B3",
          "bass": "F1",
          "bells": ". . . G5 . . . ."
        },
        {
          "bells": ". . . . . B5 . ."
        },
        {
          "bells": ". . E6 . . . . ."
        },
        {
          "bells": ". . . . . . . ."
        },
        {
          "chord": "C3 G3 D4 E4",
          "bass": "C2",
          "bells": ". . D5 . . . . ."
        },
        {
          "bells": ". . . . G5 . . ."
        },
        {
          "bells": ". . . . . . B5 ."
        },
        {
          "bells": ". . . . . . . ."
        }
      ]
    },
    {
      "name": "B",
      "layers": "pad bass bells choir",
      "bars": [
        {
          "chord": "A2 E3 B3 C4",
          "bass": "A1",
          "bells": "B5 . . . . E6 . ."
        },
        {
          "bells": ". . . . G6 . . ."
        },
        {
          "bells": ". . C6 . . . . ."
        },
        {
          "bells": ". . . . . . . ."
        },
        {
          "chord": "B2 F#3 G3 D4",
          "bass": "B1",
          "bells": ". . F#5 . . . B5 ."
        },
        {
          "bells": ". . . . D6 . . ."
        },
        {
          "bells": ". . . G5 . . . ."
        },
        {
          "bells": ". . . . . . . ."
        }
      ]
    },
    {
      "name": "C",
      "layers": "pad bass choir",
      "bars": [
        {
          "chord": "F2 C3 G3 B3",
          "bass": "F1"
        },
        {},
        {},
        {},
        {
          "chord": "E3 B3 F#4 G4",
          "bass": "E2"
        },
        {},
        {},
        {}
      ]
    },
    {
      "name": "outro",
      "layers": "pad bass bells",
      "bars": [
        {
          "chord": "E3 B3 F#4 G4",
          "bass": "E2",
          "bells": ". . . . F#5 . . ."
        },
        {
          "bells": ". . . . . . . ."
        },
        {
          "bells": ". . B5 . . . . ."
        },
        {}
      ]
    }
  ],
  "form": "intro A B C B outro",
  "pulseRate": 75,
  "barSteps": 16,
  "bellStep": "8ths",
  "swell": 5.5,
  "release": 8.5,
  "pad": 0.85,
  "padTone": "soft",
  "detune": 9,
  "vibrato": 0.14,
  "brightness": 0.6,
  "choir": 0.42,
  "choirVowel": "oo",
  "bass": 0.95,
  "bells": 0.5,
  "bellTone": "metal",
  "pulse": 0,
  "drums": 0,
  "arp": 0,
  "lead": 0,
  "air": 1,
  "echo": 0.55,
  "echoSync": false,
  "space": 0.9,
  "room": 11.5,
  "grit": 0.08,
  "lofi": 0.08,
  "level": 0.95,
  "id": "night-last-star"
} as MusicDef,
  "tension-vanguard": {
  "name": "Tension · Vanguard",
  "use": "tension",
  "order": "cycle",
  "homePull": 0,
  "chords": [
    {
      "notes": "D3 A3 D4 F4",
      "bass": "D2",
      "bells": "D5 F5 A5 D6"
    },
    {
      "notes": "D3 A3 D4 Eb4",
      "bass": "D2",
      "bells": "D5 Eb5 A5 D6"
    },
    {
      "notes": "D3 Bb3 D4 F4",
      "bass": "Bb1",
      "bells": "D5 F5 Bb5 D6"
    },
    {
      "notes": "C#3 A3 D4 E4",
      "bass": "A1",
      "bells": "C#5 E5 A5 D6"
    }
  ],
  "chordMin": 3.69,
  "chordMax": 3.69,
  "barSteps": 16,
  "swell": 1.6,
  "release": 2,
  "pad": 0.6,
  "padTone": "strings",
  "detune": 7,
  "vibrato": 0.3,
  "brightness": 0.55,
  "bass": 0.4,
  "bassline": "x.x. x.5. x.x. o.5.",
  "basslineLevel": 0.7,
  "basslineTone": "strings",
  "bells": 0,
  "bellTone": "metal",
  "bellGapMin": 2,
  "bellGapMax": 5,
  "phrases": 0.2,
  "pulse": 0.3,
  "pulseRate": 130,
  "drums": 1.15,
  "drumsIn": 0,
  "swing": 0,
  "drumTracks": [
    {
      "sound": "taiko",
      "steps": "x... .... ..o. ....",
      "level": 1,
      "pan": 0
    },
    {
      "sound": "kick",
      "steps": "x..x ..x. x..x ..o.",
      "level": 0.95,
      "pan": 0
    },
    {
      "sound": "tom",
      "steps": ".... o..o .... x.o.",
      "level": 0.75,
      "pan": -0.3
    },
    {
      "sound": "snare",
      "steps": ".... x... .... x..o",
      "level": 0.45,
      "pan": 0.15
    },
    {
      "sound": "clank",
      "steps": ".... ..o. .... ..x.",
      "level": 0.3,
      "pan": 0.45
    },
    {
      "sound": "shaker",
      "steps": "x.o. x.o. x.o. x.oo",
      "level": 0.22,
      "pan": -0.25
    }
  ],
  "arp": 0.45,
  "arpMode": "up",
  "arpRate": "16ths",
  "arpOctaves": 1,
  "arpShift": 0,
  "arpTone": "bowed",
  "arpGate": 0.35,
  "arpBright": 0.45,
  "lead": 0.48,
  "leadTone": "violin",
  "leadStep": "8ths",
  "leadEvery": 1,
  "leadVibrato": 0.25,
  "leadGlide": 0.04,
  "melody": [
    {
      "notes": "D4 - - - . . F4 - | E4 - - - D4 - - -"
    },
    {
      "notes": "Eb4 - - - . . D4 - | C4 - - - A3 - - -"
    },
    {
      "notes": "F4 - - - . . D4 - | Bb3 - - - D4 - - -"
    },
    {
      "notes": "E4 - - - . . C#4 - | A3 - - - - - - -"
    }
  ],
  "sections": [
    {
      "chords": 4,
      "layers": "arp bassline drums"
    },
    {
      "chords": 4,
      "layers": "pad arp bassline drums pulse"
    },
    {
      "chords": 4,
      "layers": "pad arp bassline drums pulse melody crash"
    },
    {
      "chords": 4,
      "layers": "pad arp bassline drums"
    }
  ],
  "air": 0.2,
  "echo": 0.15,
  "echoSync": true,
  "space": 0.4,
  "room": 4,
  "grit": 0.15,
  "lofi": 0,
  "level": 0.76,
  "crash": 0.65,
  "id": "tension-vanguard"
} as MusicDef,
  "tension-citadel": {
  "name": "Tension · Citadel",
  "use": "tension",
  "order": "cycle",
  "homePull": 0,
  "chords": [
    {
      "notes": "D3 A3 D4 F4",
      "bass": "D2",
      "bells": "D5 F5 A5"
    },
    {
      "notes": "Bb2 F3 Bb3 D4",
      "bass": "Bb1",
      "bells": "D5 F5 Bb5"
    },
    {
      "notes": "G2 D3 G3 Bb3",
      "bass": "G1",
      "bells": "D5 G5 Bb5"
    },
    {
      "notes": "A2 E3 A3 C#4",
      "bass": "A1",
      "bells": "E5 A5 C#6"
    }
  ],
  "chordMin": 3.53,
  "chordMax": 3.53,
  "barSteps": 16,
  "swell": 1.4,
  "release": 2,
  "pad": 0.72,
  "padTone": "brass",
  "detune": 8,
  "brightness": 0.65,
  "choir": 0.78,
  "choirVowel": "ah",
  "bass": 0.55,
  "bassline": "x.x. x.5. x.x. o.5.",
  "basslineLevel": 0.7,
  "basslineTone": "strings",
  "bells": 0,
  "bellTone": "metal",
  "bellGapMin": 2,
  "bellGapMax": 5,
  "phrases": 0.2,
  "pulse": 0.35,
  "pulseRate": 136,
  "drums": 1.15,
  "drumsIn": 0,
  "swing": 0,
  "drumTracks": [
    {
      "sound": "taiko",
      "steps": "x... ..o. x... o...",
      "level": 1,
      "pan": 0
    },
    {
      "sound": "kick",
      "steps": "x..x ..x. x..x ..o.",
      "level": 0.95,
      "pan": 0
    },
    {
      "sound": "tom",
      "steps": "..o. x..o ..o. x.o.",
      "level": 0.78,
      "pan": -0.35
    },
    {
      "sound": "snare",
      "steps": ".... x... .... x..o",
      "level": 0.5,
      "pan": 0.15
    },
    {
      "sound": "clank",
      "steps": "x... .... ..x. ....",
      "level": 0.38,
      "pan": 0.45
    }
  ],
  "arp": 0.42,
  "arpMode": "up",
  "arpRate": "16ths",
  "arpOctaves": 1,
  "arpShift": 0,
  "arpTone": "bowed",
  "arpGate": 0.35,
  "arpBright": 0.48,
  "lead": 0.52,
  "leadTone": "violin",
  "leadStep": "8ths",
  "leadEvery": 1,
  "leadVibrato": 0.25,
  "leadGlide": 0.05,
  "melody": [
    {
      "notes": "D4 - - - . . F4 - | E4 - - - D4 - - -"
    },
    {
      "notes": "Bb3 - - - . . D4 - | C4 - - - Bb3 - - -"
    },
    {
      "notes": "G4 - - - . . F4 - | D4 - - - Bb3 - - -"
    },
    {
      "notes": "A4 - - - . . G4 - | E4 - - - C#4 - - -"
    }
  ],
  "sections": [
    {
      "chords": 4,
      "layers": "drums bassline choir"
    },
    {
      "chords": 4,
      "layers": "pad drums bassline arp choir pulse"
    },
    {
      "chords": 4,
      "layers": "pad drums bassline arp choir pulse melody crash"
    },
    {
      "chords": 4,
      "layers": "pad drums bassline arp choir"
    }
  ],
  "air": 0.25,
  "echo": 0.18,
  "echoSync": true,
  "space": 0.55,
  "room": 5.5,
  "grit": 0.18,
  "lofi": 0,
  "level": 0.66,
  "crash": 0.78,
  "id": "tension-citadel"
} as MusicDef,
};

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
