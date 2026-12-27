export const MUSIC_USES = ['title', 'day', 'night', 'tension', 'none'] as const;
export type MusicUse = (typeof MUSIC_USES)[number];
const notes = (label: string, help: string, optional = false) => str({ label, help, optional });
export const musicChordShape = {
  notes: notes('Pad notes', 'Note names low to high, e.g. "D3 A3 C#4 E4 F#4". Octave 4 is middle C\'s.'),
  bass: notes('Bass', 'One note, e.g. "D2". Empty = the lowest pad note an octave down.', true),
  bells: notes('Bell notes', 'The notes bells may pick from, low to high, e.g. "F#5 A5 C#6". Empty = the pad notes two octaves up.', true),
} satisfies Shape;
export const musicDrumShape = {
  sound: choice(DRUMS, { label: 'Drum', default: 'kick', helps: DRUM_HELP }),
  steps: str({ label: 'Pattern', help: 'One character per step, 16 steps to a bar: x = hit, o = soft hit, . = rest; spaces and | are ignored, e.g. "x... ..x. x... ....". Each track loops on its own length, so tracks of different lengths drift against each other.' }),
  level: num({ label: 'Level', min: 0, max: 1, step: 0.05 }),
  pan: num({ label: 'Pan', min: -1, max: 1, step: 0.1, optional: true, help: '−1 left … 1 right. Empty = centre.' }),
} satisfies Shape;
/** The parts of a mood a section can switch on (music.ts checks these names). */
export const MUSIC_LAYERS = ['pad', 'choir', 'bass', 'bells', 'pulse', 'drums', 'bassline', 'arp', 'melody', 'calls', 'crash'] as const;
/** A written score's bar: its chord and the lines written over it. */
export const musicBarShape = {
  chord: str({ label: 'Chord', optional: true, help: 'The pad notes, low to high, e.g. "C3 G3 D4 Eb4". Empty = the chord before keeps sounding (to the end of the section).' }),
  bass: str({ label: 'Bass', optional: true, help: 'The bass note under this chord, e.g. "C2". Empty = the chord\'s lowest note, an octave down. Goes with a chord.' }),
  bells: str({ label: 'Bells', optional: true, help: 'One token per step (Bells · step): a note or . for a rest, e.g. "D5 . . G5 | . C6 . .". Empty = none this bar.' }),
  melody: str({ label: 'Melody', optional: true, help: 'One token per step (Melody · step): a note, - to hold it, . for a rest, e.g. "E5 - D5 C5 | D5 - - -". Empty = none this bar.' }),
} satisfies Shape;
export const musicScoreSectionShape = {
  name: str({ label: 'Name', help: 'What the form calls it, e.g. "intro", "A".' }),
  layers: str({ label: 'Layers', optional: true, help: `Which parts play in it, e.g. "pad bass bells". Empty = all. Any of: ${MUSIC_LAYERS.join(', ')}.` }),
  bars: list(musicBarShape, { label: 'Bars', max: 64 }),
} satisfies Shape;
export const musicShape = {
  name: str({ label: 'Name' }),
  use: choice(MUSIC_USES, {
    label: 'Plays', default: 'day',
    helps: {
      title: 'On the title screen.',
      day: 'During play in daylight, in stretches with quiet between (Rules → Sound sets how long).',
      night: 'During play at night, in stretches with quiet between.',
      tension: 'While a fight is on, and a little after. Comes in over day or night music, even during a quiet spell.',
      none: 'Never: a sketch, or switched off.',
    },
  }),
  chords: list(musicChordShape, { label: 'Chords', max: 12, optional: true, help: 'It drifts from chord to chord at random (or plays them in order: Chord order). The first is home: it comes back there often (Home pull).' }),
  order: choice(['drift', 'cycle'] as const, {
    label: 'Chord order', optional: true,
    helps: { drift: 'A random walk that keeps coming home to the first chord: floating, ambient.', cycle: 'In order, first to last, then round again: a progression, like a song. Home pull is ignored.' },
  }),
  homePull: num({ label: 'Home pull', min: 0, max: 1, step: 0.05, optional: true, help: 'How often the next chord is the first one. 0 = any chord equally.' }),
  chordMin: num({ label: 'Chord length · shortest', min: 2, max: 60, step: 0.5, unit: 's', optional: true, help: 'Empty = 12. Not used by a written score.' }),
  chordMax: num({ label: 'Chord length · longest', min: 2, max: 60, step: 0.5, unit: 's', optional: true, help: 'Empty = the shortest. Not used by a written score.' }),
  swell: num({ label: 'Swell', min: 0.05, max: 20, step: 0.05, unit: 's', help: 'How long a chord takes to fade in. Long swells blur one chord into the next.' }),
  release: num({ label: 'Release', min: 0.1, max: 20, step: 0.1, unit: 's', help: 'How long a chord takes to fade out after the next one starts.' }),
  pad: num({ label: 'Pad · level', min: 0, max: 1, step: 0.05, help: '0 = no pads.' }),
  padTone: choice(['warm', 'soft', 'hollow', 'glass', 'strings', 'choir-ah', 'choir-oo', 'organ', 'brass'] as const, {
    label: 'Pad · tone', default: 'warm',
    helps: {
      warm: 'Detuned saws: rich, analogue.', soft: 'Triangles: mellow.', hollow: 'Square-ish: reedy, distant.', glass: 'Pure sines: clean and cold.',
      strings: 'A bowed string section: many detuned voices with vibrato. Best with a slow swell.',
      'choir-ah': 'Wordless voices singing "aah": open and warm.', 'choir-oo': 'Wordless voices singing "ooh": dark and hushed.',
      organ: 'A drawbar organ: steady, pure, a little churchy or retro.',
      brass: 'Horns: dark at first, opening up as the chord swells. Heroic or grim; best with short swells.',
    },
  }),
  choir: num({ label: 'Choir · level', min: 0, max: 1, step: 0.05, optional: true, help: 'Wordless voices singing the top notes of each chord over the pad (say, a choir over strings). Empty or 0 = none.' }),
  choirVowel: choice(['ah', 'oo'] as const, { label: 'Choir · vowel', optional: true, helps: { ah: '"Aah": open and warm.', oo: '"Ooh": dark and hushed.' } }),
  vibrato: num({ label: 'Pad · vibrato', min: 0, max: 1, step: 0.05, optional: true, help: 'A gentle singer\'s or string player\'s waver in pitch. Strings and choir sound stiff without some. Empty = none.' }),
  detune: num({ label: 'Pad · detune spread', min: 0, max: 50, step: 1, unit: 'cents', optional: true, help: 'Pulls each pad voice out of tune by up to this much: a little thickens, a lot gives slow, uneasy beating. Empty = none.' }),
  glide: num({ label: 'Pad · slide in', min: 0, max: 1200, step: 10, unit: 'cents', optional: true, help: 'Each note starts this far above or below its pitch and slides into tune as it swells: alien, unsettled. 100 cents = a semitone. Empty = none.' }),
  warble: num({ label: 'Pad · warble', min: 0, max: 1, step: 0.05, optional: true, help: 'A slow, wide wobble in pitch, different on every note: strange and organic. Empty = none.' }),
  brightness: num({ label: 'Pad · brightness', min: 0.2, max: 3, step: 0.05, help: 'How open the pad filter is. 1 = as the title music.' }),
  bass: num({ label: 'Bass · level', min: 0, max: 1, step: 0.05 }),
  bells: num({ label: 'Bells · level', min: 0, max: 1, step: 0.05, help: '0 = no bells.' }),
  bellTone: choice(['glass', 'soft', 'metal', 'pluck', 'marimba', 'kalimba', 'keys', 'harp', 'piano'] as const, {
    label: 'Bells · tone', default: 'glass',
    helps: {
      glass: 'Glassy, slightly out of tune shimmer.', soft: 'Round, like a struck bowl.', metal: 'Clangy and dissonant: uneasy.', pluck: 'Short and dry, like a muted string.',
      marimba: 'Wooden bars: a warm, quick knock.', kalimba: 'A thumb piano: small, bright and twangy.', keys: 'An electric piano: mellow, with a bell-like edge. Lounge, late night.',
      harp: 'A plucked string (harp or guitar) that rings on.',
      piano: 'A soft, felted piano note that rings out: intimate, cinematic.',
    },
  }),
  bellGapMin: num({ label: 'Bells · gap shortest', min: 0.2, max: 60, step: 0.1, unit: 's', optional: true, help: 'Empty = 3. Not used by a written score.' }),
  bellGapMax: num({ label: 'Bells · gap longest', min: 0.2, max: 60, step: 0.1, unit: 's', optional: true, help: 'Empty = the shortest. Not used by a written score.' }),
  phrases: num({ label: 'Bells · phrases', min: 0, max: 1, step: 0.05, optional: true, help: 'How often bells come as a run of 2 or 3 notes rather than one.' }),
  pulse: num({ label: 'Pulse · level', min: 0, max: 1, step: 0.05, help: 'A low, steady throb on the bass note: heartbeat tension. 0 = none.' }),
  pulseRate: num({ label: 'Tempo', min: 20, max: 200, step: 1, unit: 'bpm', optional: true, help: 'Beats a minute for the pulse and the drums (a beat is 4 drum steps). Empty = 70.' }),
  barSteps: int({ label: 'Steps a bar', min: 4, max: 32, optional: true, help: 'Drum steps (16ths) in a bar, which sets the time signature: 16 = 4/4, 12 = 3/4 or 6/8, 20 = 5/4, 14 = 7/8. Chords on the beat change on bar lines. Empty = 16.' }),
  drums: num({ label: 'Drums · level', min: 0, max: 1.5, step: 0.05, optional: true, help: 'Percussion from the drum tracks below. Above 1 pushes them to the front. Empty or 0 = no drums.' }),
  drumTracks: list(musicDrumShape, { label: 'Drum tracks', max: 8, optional: true, help: 'Each track is one drum playing a looping step pattern at the tempo above.' }),
  swing: num({ label: 'Drums · swing', min: 0, max: 0.5, step: 0.05, optional: true, help: 'Delays every other step for a lilting, uneven feel. Empty = straight.' }),
  drumsIn: int({ label: 'Drums · come in after', min: 0, max: 12, optional: true, help: 'Chords to wait before the drums start, so the music can settle first. Empty = straight away.' }),
  sections: list({
    chords: int({ label: 'Chords', min: 1, max: 32, help: 'How many chords this section lasts.' }),
    layers: str({ label: 'Layers', help: `Which parts play, e.g. "pad bass drums". Any of: ${MUSIC_LAYERS.join(', ')}.` }),
  }, {
    label: 'Sections', max: 12, optional: true,
    help: 'Gives the piece a shape: each section plays only the layers it names, for so many chords, then the next, then round again (say, a quiet start, a build, a full part, a breakdown). Empty = every part all the time.',
  }),
  arp: num({ label: 'Arpeggio · level', min: 0, max: 1, step: 0.05, optional: true, help: 'A sequencer synth stepping through the chord\'s notes at the tempo: classic electronic sci-fi. Empty or 0 = none.' }),
  arpMode: choice(['up', 'down', 'updown', 'random', 'chord'] as const, {
    label: 'Arpeggio · order', optional: true,
    helps: { up: 'Low to high, then again.', down: 'High to low.', updown: 'Up then back down.', random: 'Any chord note each step.', chord: 'The whole chord at once on each step: a rhythmic stab.' },
  }),
  arpRate: choice(['4ths', '8ths', 'triplets', '16ths'] as const, { label: 'Arpeggio · speed', optional: true, help: 'Notes per beat. Empty = 16ths.' }),
  arpOctaves: int({ label: 'Arpeggio · octaves', min: 1, max: 3, optional: true, help: 'How many octaves it climbs through. Empty = 1.' }),
  arpShift: int({ label: 'Arpeggio · octave shift', min: -2, max: 3, optional: true, help: 'Plays the chord this many octaves up (or down). Empty = 1 up.' }),
  arpTone: choice(['pluck', 'square', 'glass', 'saw', 'string', 'marimba', 'piano', 'bowed'] as const, {
    label: 'Arpeggio · tone', optional: true,
    helps: {
      pluck: 'A short, resonant synth pluck.', square: 'Hollow and retro, like an old computer.', glass: 'Clean sine blips.', saw: 'Buzzy and bright: aggressive.',
      string: 'A plucked guitar or harp string: fingerpicking.', marimba: 'Wooden bars: knocking, mechanical patterns.',
      piano: 'A soft piano, notes left to ring as if the pedal were down: a film-score ostinato.',
      bowed: 'A bowed string section playing short, driving notes (cellos and violas, by register): the film-score action ostinato. Note length sets how clipped.',
    },
  }),
  arpGate: num({ label: 'Arpeggio · note length', min: 0.1, max: 1, step: 0.05, optional: true, help: 'How much of each step a note lasts: short = staccato, 1 = legato. Empty = 0.5.' }),
  arpBright: num({ label: 'Arpeggio · brightness', min: 0.2, max: 3, step: 0.05, optional: true, help: 'How open its filter is. Empty = 1.' }),
  bassline: str({ label: 'Bassline', optional: true, help: 'A sequenced bass on the chord\'s root, 16 steps a bar at the tempo: x = root, o = octave up, 5 = fifth, . = rest, e.g. "x..x ..o. x..5 ..x.". Usually with the drone Bass at 0.' }),
  basslineLevel: num({ label: 'Bassline · level', min: 0, max: 1, step: 0.05, optional: true, help: 'Empty = 0.7.' }),
  basslineTone: choice(['synth', 'strings'] as const, {
    label: 'Bassline · tone', optional: true,
    helps: { synth: 'A filtered synth bass: electronic.', strings: 'Cellos and double basses bowing short, hard notes: orchestral.' },
  }),
  lead: num({ label: 'Melody · level', min: 0, max: 1, step: 0.05, optional: true, help: 'A lead instrument playing the phrases below. Empty or 0 = no melody.' }),
  leadTone: choice(['flute', 'soft', 'glass', 'saw', 'piano', 'violin'] as const, {
    label: 'Melody · instrument', optional: true,
    helps: { flute: 'Breathy and airy, like a wooden flute.', soft: 'A round, mellow synth.', glass: 'Pure and bell-like, a music box.', saw: 'A singing, brassy synth lead.', piano: 'A soft piano: each note struck, then left to ring (holds and glide don\'t apply).', violin: 'Violins playing the line together: bowed, with vibrato on held notes.' },
  }),
  melody: list({ notes: str({ label: 'Notes', help: 'One token per step: a note (E5, C#4), - to hold it, . for a rest; | is ignored, e.g. "E5 - D5 C5 | D5 - - - | . . G4 - | A4 - - -".' }) }, {
    label: 'Melody · phrases', max: 12, optional: true, help: 'Played in order, one at the start of a chord, then round again. Write them in the same scale as the chords so they fit whichever chord is playing.',
  }),
  leadStep: choice(['4ths', '8ths', '16ths'] as const, { label: 'Melody · step', optional: true, help: 'How long one step of a phrase is. Empty = 8ths.' }),
  leadEvery: int({ label: 'Melody · every', min: 1, max: 8, optional: true, help: 'A phrase every this many chords. Empty = every other chord.' }),
  leadGlide: num({ label: 'Melody · glide', min: 0, max: 0.5, step: 0.01, unit: 's', optional: true, help: 'Notes slide into each other this long: smooth, vocal. Empty = none.' }),
  leadVibrato: num({ label: 'Melody · vibrato', min: 0, max: 1, step: 0.05, optional: true, help: 'Waver on held notes. Empty = 0.3.' }),
  crash: num({ label: 'Crash · level', min: 0, max: 1, step: 0.05, optional: true, help: 'A reverse cymbal rising over the bar before any section that lists "crash" in its layers, and a crash cymbal on its first beat: the big arrival. Empty or 0 = none.' }),
  calls: num({ label: 'Calls · level', min: 0, max: 1, step: 0.05, optional: true, help: 'Strange creature-like calls: sliding, warbling cries from far off. Empty or 0 = none.' }),
  callGapMin: num({ label: 'Calls · gap shortest', min: 0.5, max: 60, step: 0.5, unit: 's', optional: true, help: 'Empty = 4.' }),
  callGapMax: num({ label: 'Calls · gap longest', min: 0.5, max: 60, step: 0.5, unit: 's', optional: true, help: 'Empty = 12.' }),
  air: num({ label: 'Air · level', min: 0, max: 2, step: 0.05, help: 'A faint, sweeping hiss behind everything.' }),
  echo: num({ label: 'Echo', min: 0, max: 1, step: 0.05, help: 'How much the bells bounce left and right.' }),
  echoSync: bool({ label: 'Echo · on the beat', optional: true, help: 'Times the echo to the tempo (a dotted eighth, then a beat and a half) so repeats fall in the groove. Off = a loose, free-floating echo.' }),
  space: num({ label: 'Reverb', min: 0, max: 1, step: 0.05, help: 'How much of the room you hear.' }),
  room: num({ label: 'Reverb · room size', min: 0.4, max: 12, step: 0.1, unit: 's', optional: true, help: 'How long the reverb rings: 1 = a small, close room, 6.5 = a hall, 10+ = a cavern. Set when the music starts (in the editor: ■ Stop and ▶ Listen again). Empty = 6.5.' }),
  grit: num({ label: 'Colour · grit', min: 0, max: 1, step: 0.05, optional: true, help: 'Saturation over the whole piece: a little warms and thickens, a lot is crunchy and distorted. Empty = clean.' }),
  lofi: num({ label: 'Colour · worn', min: 0, max: 1, step: 0.05, optional: true, help: 'Rolls off the lows and highs: an old recording, or music on a far-off radio. Empty = full range.' }),
  score: list(musicScoreSectionShape, {
    label: 'Score · sections', max: 16, optional: true,
    help: 'A written score: the piece played as written, the same every time, instead of drifting at random. Each section is a run of bars at the tempo (a bar is Steps a bar long); each bar can change the chord and write out bells and melody. Drums, bassline, arpeggio and pulse play over it as set below. With a score, Chords, Chord order, chord lengths, Sections, the bell gaps and Melody · phrases are not used.',
  }),
  form: str({ label: 'Score · form', optional: true, help: 'The order the score\'s sections play in, by name, then round again, e.g. "intro A A B A outro". Empty = as written.' }),
  bellStep: choice(['4ths', '8ths', '16ths'] as const, { label: 'Score · bell step', optional: true, help: 'How long one step of a score\'s bell line is. Empty = 8ths.' }),
  scoreThen: choice(['repeat', 'drift'] as const, {
    label: 'Score · afterwards', optional: true,
    helps: {
      repeat: 'Plays the score again from the top.',
      drift: 'Plays the score once, then drifts on at random over its chords, as a free mood would (Chord length, Bells gaps): a soundscape that is different every time.',
    },
  }),
  scoreThenLayers: str({ label: 'Score · drift layers', optional: true, help: `Which parts play while it drifts afterwards, e.g. "pad bass bells". Empty = pad, choir, bass and bells. Any of: ${MUSIC_LAYERS.join(', ')}.` }),
  seed: int({ label: 'Score · seed', min: 0, max: 99999, optional: true, help: 'The small touches a written score still varies (detune, a bell\'s exact loudness and place) come out the same every time; a different seed gives a different take. Empty = 1.' }),
  level: num({ label: 'Overall level', min: 0, max: 4, step: 0.05, help: 'Balances this mood against the others. The Music volume in Rules → Sound sits on top.' }),
} satisfies Shape;
