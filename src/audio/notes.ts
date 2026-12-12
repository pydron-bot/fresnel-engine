/**
 * Zero-DOM Note Name ↔ MIDI Utilities (`src/audio/notes.ts`) — ported from Exo Genesis.
 * Supports sharp/flat ASCII and Unicode accidentals ("C#4", "Eb3", "A5", "Bb2").
 */
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Convert one note name (e.g. "C#4") to its MIDI note number (60 = C4), or `null` if invalid. */
export function noteMidi(name: string): number | null {
  const m = name.trim().match(/^([A-Ga-g])([#b♯♭]?)(-?\d)$/);
  if (!m) return null;
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + PC[m[1].toUpperCase()] + acc;
}

/** Parse space/comma-separated note list ("D3 A3 C#4") into MIDI numbers plus invalid tokens. */
export function parseNotes(s: string | undefined): { notes: number[]; bad: string[] } {
  const notes: number[] = [];
  const bad: string[] = [];
  for (const w of (s ?? '').split(/[\s,]+/).filter(Boolean)) {
    const n = noteMidi(w);
    if (n === null) bad.push(w);
    else notes.push(n);
  }
  return { notes, bad };
}

/** Convert MIDI note number to frequency in Hz (A4 = 69 = 440 Hz). */
export const midiHz = (m: number): number => 440 * 2 ** ((m - 69) / 12);
