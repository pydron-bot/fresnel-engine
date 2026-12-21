export interface DirectorChoice {
  text: string;
  next: number | null;
  start?: number;
}
export interface DirectorLine {
  speaker: string;
  line: string;
  choices: DirectorChoice[];
}

/** Null destinations start the route. A previous node may be revisited if a way out remains. */
export function validateStory(lines: DirectorLine[], goals: number) {
  if (!Array.isArray(lines) || lines.length > 80) throw Error('Use at most 80 dialogue lines.');
  const text = (v: string, n: number) => typeof v === 'string' && v.trim() && v.length <= n;
  for (const line of lines) {
    if (
      !text(line.speaker, 64) ||
      !text(line.line, 600) ||
      !Array.isArray(line.choices) ||
      !line.choices.length ||
      line.choices.length > 6
    )
      throw Error('Use a speaker, a line and 1–6 replies.');
    for (const c of line.choices) {
      if (
        !text(c.text, 120) ||
        !(c.next === null || (Number.isInteger(c.next) && c.next >= 0 && c.next < lines.length))
      )
        throw Error('Check the reply and destination.');
      if (
        c.start !== undefined &&
        (c.next !== null || !Number.isInteger(c.start) || c.start < 0 || c.start >= goals)
      )
        throw Error('Check the starting objective in Story.');
    }
  }
  const exits = new Set<number>();
  for (let pass = 0; pass < lines.length; pass++)
    lines.forEach((line, i) => {
      if (line.choices.some((c) => c.next === null || exits.has(c.next))) exits.add(i);
    });
  if (exits.size !== lines.length) throw Error('Every branch needs a path to an objective.');
}
export function unusedLines(lines: DirectorLine[]) {
  const seen = new Set<number>();
  if (lines.length) seen.add(0);
  for (const i of seen) for (const c of lines[i].choices) if (c.next !== null) seen.add(c.next);
  return lines.map((_, i) => i).filter((i) => !seen.has(i));
}
